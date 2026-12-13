/**
 * Reads saved YouTube videos LIVE for the Library: one `videos.list` call for up
 * to 50 ids (1 unit of quota). Answers are remembered in memory for 10 minutes to
 * spare YouTube's small daily allowance; nothing is written anywhere (YouTube
 * requires API data to be refreshed or deleted within 30 days).
 *
 * A video that is missing from the answer was removed, made private or is not
 * available in the country, and is reported as "not_found".
 */
import type { FetchLike } from "@/lib/music/spotify/api";
import type { LookupOutcome } from "@/lib/music/library/types";
import { createTtlCache, type TtlCache } from "@/lib/music/search/rate-limit";
import type { TrackResult } from "@/lib/music/search/types";

import { KEY_REASONS, QUOTA_REASONS, VIDEO_ID, YOUTUBE_API, errorReasons } from "./search";
import { mapVideoList } from "./videos";

const cache: TtlCache<TrackResult> = createTtlCache({ ttlMs: 10 * 60_000, maxEntries: 500 });

export function createVideoCache(): TtlCache<TrackResult> {
  return createTtlCache({ ttlMs: 10 * 60_000, maxEntries: 500 });
}

export type YouTubeLookupFailure = "not_configured" | "rate_limited" | "unavailable";

export async function lookupYouTubeVideos(
  apiKey: string,
  ids: readonly string[],
  deps: { fetchImpl?: FetchLike; cache?: TtlCache<TrackResult>; nowMs?: number } = {},
): Promise<Map<string, LookupOutcome> | YouTubeLookupFailure> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const store = deps.cache ?? cache;
  const nowMs = deps.nowMs ?? Date.now();

  const outcomes = new Map<string, LookupOutcome>();
  const wanted = [...new Set(ids.filter((id) => VIDEO_ID.test(id)))].slice(0, 50);
  const missing: string[] = [];
  for (const id of wanted) {
    const hit = store.get(id, nowMs);
    if (hit) outcomes.set(id, { status: "ok", track: hit });
    else missing.push(id);
  }
  if (missing.length === 0) return outcomes;

  const url = new URL(`${YOUTUBE_API}/videos`);
  url.searchParams.set("part", "snippet,contentDetails,status");
  url.searchParams.set("id", missing.join(","));
  url.searchParams.set("maxResults", String(missing.length));

  let response: Response;
  try {
    response = await fetchImpl(url.toString(), { headers: { "x-goog-api-key": apiKey }, cache: "no-store" });
  } catch {
    return "unavailable";
  }
  if (!response.ok) {
    const reasons = await errorReasons(response);
    if (reasons.some((reason) => QUOTA_REASONS.has(reason))) return "rate_limited";
    if (reasons.some((reason) => KEY_REASONS.has(reason))) return "not_configured";
    return "unavailable";
  }

  const tracks = mapVideoList(await response.json().catch(() => null));
  if (!tracks) return "unavailable";

  for (const track of tracks) {
    store.set(track.providerId, track, nowMs);
    outcomes.set(track.providerId, { status: "ok", track });
  }
  for (const id of missing) if (!outcomes.has(id)) outcomes.set(id, { status: "not_found" });
  return outcomes;
}
