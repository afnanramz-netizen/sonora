"use server";

import { z } from "zod";

import { requireMember } from "@/features/library/require-member";
import { parseReactionState } from "@/lib/feed/parse";
import { loadFeed, loadListeningNow } from "@/lib/feed/queries";
import { FEED_FILTERS, type FeedPage, type ListeningNowEntry, type ReactionState } from "@/lib/feed/types";
import { isReactionEmoji } from "@/lib/messaging/reactions";
import { socialFailure } from "@/lib/social/failures";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, ok } from "@/lib/utils/result";
import { parseInput } from "@/lib/validation/parse";
import type { ActionResult } from "@/types/result";

/**
 * Everything the feed screens ask or change. Each action: (1) who is asking
 * (checked here, never trusted from the browser), (2) the input checked again,
 * (3) a database function called with the person's OWN login. The functions
 * (supabase/migrations/20261214280000_social_feed.sql) decide who may see or do
 * what; nobody can write an event, and a reaction can only be added to something
 * the person can see.
 */

const cursorSchema = z.object({ score: z.number().int().safe(), id: z.string().uuid() });
const pageSchema = z.object({ filter: z.enum(FEED_FILTERS), cursor: cursorSchema.nullable() });
const reactSchema = z.object({ eventId: z.string().uuid(), emoji: z.string().min(1).max(8).refine(isReactionEmoji, "That reaction is not available.") });
const hideSchema = z.object({ eventId: z.string().uuid() });

const SLOW = "You are doing that very fast. Wait a little and try again.";
const NOT_READY = "The feed is not available yet on this server.";

/** One page of the feed (the first when there is no cursor). */
export async function loadFeedPageAction(input: unknown): Promise<ActionResult<FeedPage>> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(pageSchema, input);
  if (!parsed.ok) return parsed;
  const loaded = await loadFeed(parsed.data.filter, parsed.data.cursor);
  if (loaded.status === "ok") return ok(loaded.data);
  return loaded.status === "rate_limited" ? fail("rate_limited", SLOW) : fail("unavailable", loaded.notSetUp ? NOT_READY : "The feed could not be loaded. Try again in a moment.");
}

/** Who is listening right now (friends and people you follow, in public rooms). */
export async function loadListeningNowAction(): Promise<ActionResult<{ items: ListeningNowEntry[] }>> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const loaded = await loadListeningNow();
  if (loaded.status === "ok") return ok({ items: loaded.data });
  return loaded.status === "rate_limited" ? fail("rate_limited", SLOW) : fail("unavailable", loaded.notSetUp ? NOT_READY : "This could not be loaded. Try again in a moment.");
}

/** Gives a reaction, or takes it back if you already gave it. */
export async function toggleReactionAction(input: unknown): Promise<ActionResult<ReactionState>> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(reactSchema, input);
  if (!parsed.ok) return parsed;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("toggle_activity_reaction", { p_event: parsed.data.eventId, p_emoji: parsed.data.emoji });
  if (error) return socialFailure(error, "Your reaction could not be saved. Try again in a moment.");
  const state = parseReactionState(data);
  return state ? ok(state) : fail("unavailable", "The server sent something unexpected. Try again in a moment.");
}

/** Removes one of YOUR items from the feed (for everyone). */
export async function hideActivityAction(input: unknown): Promise<ActionResult> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(hideSchema, input);
  if (!parsed.ok) return parsed;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("hide_my_activity", { p_event: parsed.data.eventId });
  if (error) return socialFailure(error, "That could not be removed. Try again in a moment.");
  return ok();
}
