"use server";

import { z } from "zod";

import { requireMember } from "@/features/library/require-member";
import { parseUnseen } from "@/lib/achievements/parse";
import type { UnseenAchievement } from "@/lib/achievements/types";
import { socialFailure } from "@/lib/social/failures";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ok } from "@/lib/utils/result";
import { parseInput } from "@/lib/validation/parse";
import type { ActionResult } from "@/types/result";

/**
 * The reveal. These two actions only READ and SEE: whether something is unlocked
 * is decided by the database from real records, and nothing here can unlock,
 * change or claim anything. Each: who is asking (checked here), the input checked
 * again, a database function called with the person's own login.
 */

const seenSchema = z.object({ codes: z.array(z.string().regex(/^[a-z][a-z0-9_]{2,40}$/)).min(1).max(20) });

/** Unlocks the person has not seen yet, oldest first (at most five). */
export async function getUnseenAchievementsAction(): Promise<ActionResult<{ items: UnseenAchievement[] }>> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("get_unseen_achievements");
  if (error) return socialFailure(error, "Your achievements could not be checked. Try again in a moment.");
  return ok({ items: parseUnseen(data) });
}

/** "I have seen these." Only your own, and only once. */
export async function markAchievementsSeenAction(input: unknown): Promise<ActionResult<{ marked: number }>> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(seenSchema, input);
  if (!parsed.ok) return parsed;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("mark_achievements_seen", { p_codes: parsed.data.codes });
  if (error) return socialFailure(error, "That could not be saved. Try again in a moment.");
  return ok({ marked: typeof data === "number" ? data : 0 });
}
