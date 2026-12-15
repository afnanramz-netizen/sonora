import "server-only";

import { getSupabasePublicConfig, isSupabaseConfigured } from "@/config/env.public";
import { isNotSetUp } from "@/lib/social/failures";
import { createSupabaseServerClient } from "@/lib/supabase/server";

import { parseFeedPage, parseListeningNow } from "./parse";
import type { FeedCursor, FeedFilter, FeedPage, ListeningNowEntry } from "./types";

export type FeedLoaded<T> = { status: "ok"; data: T } | { status: "rate_limited" } | { status: "unavailable"; notSetUp: boolean };

const tooFast = (error: { code?: string; message?: string }) => error.code === "54000" || (error.message ?? "").includes("rate_limited");

/**
 * One page of the signed-in person's feed. The database decides who and what they
 * may see (their own, their friends' and those of people they follow, minus
 * everything their privacy choices, blocks and the rooms' present state hide);
 * this only asks and checks the shape of the answer. "notSetUp" means the server
 * has not had the feed update yet.
 */
export async function loadFeed(filter: FeedFilter, cursor: FeedCursor | null, limit = 20): Promise<FeedLoaded<FeedPage>> {
  if (!isSupabaseConfigured()) return { status: "unavailable", notSetUp: true };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("get_feed", {
    p_filter: filter,
    p_limit: limit,
    p_cursor_score: cursor?.score ?? null,
    p_cursor_id: cursor?.id ?? null,
  });
  if (error) return tooFast(error) ? { status: "rate_limited" } : { status: "unavailable", notSetUp: isNotSetUp(error) };
  const page = parseFeedPage(data, getSupabasePublicConfig().url);
  return page ? { status: "ok", data: page } : { status: "unavailable", notSetUp: false };
}

/** Friends and people you follow who are listening right now in a public room. */
export async function loadListeningNow(): Promise<FeedLoaded<ListeningNowEntry[]>> {
  if (!isSupabaseConfigured()) return { status: "unavailable", notSetUp: true };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("get_listening_now");
  if (error) return tooFast(error) ? { status: "rate_limited" } : { status: "unavailable", notSetUp: isNotSetUp(error) };
  const list = parseListeningNow(data, getSupabasePublicConfig().url);
  return list ? { status: "ok", data: list } : { status: "unavailable", notSetUp: false };
}
