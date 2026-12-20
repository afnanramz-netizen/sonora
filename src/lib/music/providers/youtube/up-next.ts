/**
 * "Up next": songs to suggest after the one playing.
 *
 * YouTube's own recommendations are not available to apps (the Data API's
 * "related videos" was removed in 2023), so these are real, related-enough
 * music videos found the cheap way: more from the same channel first (an artist
 * or label), then YouTube's most popular music in the country. That costs about
 * 3 units of the daily allowance per new song, where a search would cost 100.
 */
import type { FetchLike } from "@/lib/music/spotify/api";
import { createTtlCache, type TtlCache } from "@/lib/music/search/rate-limit";
import { emptyPage, type ProviderSearchPage, type TrackResult } from "@/lib/music/search/types";

import { fetchPopularMusic } from "./popular";
import { VIDEO_ID, YOUTUBE_API } from "./search";
import { mapVideoList } from "./videos";

export const UP_NEXT_COUNT = 10;
/** How many of the channel's latest videos are looked at before filtering. */
const CHANNEL_LOOK = 25;
/** Songs, not clips or hour-long mixes. */
const SHORTEST_MS = 60_000;
const LONGEST_MS = 12 * 60_000;

const cache: TtlCache<ProviderSearchPage> = createTtlCache({ ttlMs: 60 * 60_000, maxEntries: 200 });

export function createUpNextCache(): TtlCache<ProviderSearchPage> {
  return createTtlCache({ ttlMs: 60 * 60_000, maxEntries: 200 });
}

/** Keeps what can play in a room and looks like one song. */
export function usableSuggestions(items: readonly TrackResult[], exclude: string, limit = UP_NEXT_COUNT): TrackResult[] {
  const seen = new Set([exclude]);
  const kept: TrackResult[] = [];
  for (const item of items) {
    if (seen.has(item.providerId) || item.playback === "external_only") continue;
    if (item.durationMs !== null && (item.durationMs < SHORTEST_MS || item.durationMs > LONGEST_MS)) continue;
    seen.add(item.providerId);
    kept.push(item);
    if (kept.length === limit) break;
  }
  return kept;
}

export async function fetchUpNext(
  input: { apiKey: string; regionCode: string; videoId: string },
  deps: { fetchImpl?: FetchLike; cache?: TtlCache<ProviderSearchPage>; popularCache?: TtlCache<ProviderSearchPage>; nowMs?: number } = {},
): Promise<ProviderSearchPage> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const store = deps.cache ?? cache;
  const nowMs = deps.nowMs ?? Date.now();
  if (!VIDEO_ID.test(input.videoId)) return emptyPage("youtube", "track", "unavailable", "That is not a YouTube video.");

  const cached = store.get(input.videoId, nowMs);
  if (cached) return cached;

  const read = async (path: string, params: Record<string, string>): Promise<unknown> => {
    const url = new URL(`${YOUTUBE_API}/${path}`);
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    try {
      const response = await fetchImpl(url.toString(), { headers: { "x-goog-api-key": input.apiKey }, cache: "no-store" });
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    }
  };

  // Which channel the song is from. A channel's uploads list has the same id with "UU" in place of "UC".
  const own = (await read("videos", { part: "snippet", id: input.videoId })) as { items?: { snippet?: { channelId?: string } }[] } | null;
  const channelId = own?.items?.[0]?.snippet?.channelId ?? "";
  let fromChannel: TrackResult[] = [];
  if (/^UC[A-Za-z0-9_-]{22}$/.test(channelId)) {
    const uploads = (await read("playlistItems", { part: "contentDetails", playlistId: `UU${channelId.slice(2)}`, maxResults: String(CHANNEL_LOOK) })) as {
      items?: { contentDetails?: { videoId?: string } }[];
    } | null;
    const ids = (uploads?.items ?? []).map((item) => item.contentDetails?.videoId ?? "").filter((id) => VIDEO_ID.test(id));
    if (ids.length > 0) fromChannel = mapVideoList(await read("videos", { part: "snippet,contentDetails,status", id: ids.join(",") })) ?? [];
  }

  const popular = await fetchPopularMusic({ apiKey: input.apiKey, regionCode: input.regionCode }, { fetchImpl, cache: deps.popularCache, nowMs });
  const popularTracks = popular.items.filter((item): item is TrackResult => item.kind === "track");
  const items = usableSuggestions([...fromChannel, ...popularTracks], input.videoId);

  if (items.length === 0 && popular.status !== "ok") {
    // Nothing is remembered: the next try may work.
    return emptyPage("youtube", "track", popular.status, popular.message ?? "YouTube could not suggest songs just now.");
  }
  const page: ProviderSearchPage = {
    source: "youtube",
    type: "track",
    status: "ok",
    items,
    nextCursor: null,
    message: items.length === 0 ? "No suggestions for this song." : null,
    retryAfterSec: null,
  };
  if (items.length > 0) store.set(input.videoId, page, nowMs);
  return page;
}
