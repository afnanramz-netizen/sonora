/**
 * YouTube's own "most popular" chart for the Music category, read through the
 * official Data API (videos.list, chart=mostPopular). It is real, current data
 * from YouTube for one country; SONORA invents no popularity figures.
 *
 * It costs 1 unit of quota, and the answer is kept in memory for an hour.
 */
import type { FetchLike } from "@/lib/music/spotify/api";
import { createTtlCache, type TtlCache } from "@/lib/music/search/rate-limit";
import { emptyPage, type ProviderSearchPage } from "@/lib/music/search/types";

import { KEY_REASONS, QUOTA_REASONS, YOUTUBE_API, errorReasons } from "./search";
import { mapVideoList } from "./videos";

export const POPULAR_COUNT = 12;

const cache: TtlCache<ProviderSearchPage> = createTtlCache({ ttlMs: 60 * 60_000, maxEntries: 20 });

export function createPopularCache(): TtlCache<ProviderSearchPage> {
  return createTtlCache({ ttlMs: 60 * 60_000, maxEntries: 20 });
}

export async function fetchPopularMusic(
  input: { apiKey: string; regionCode: string },
  deps: { fetchImpl?: FetchLike; cache?: TtlCache<ProviderSearchPage>; nowMs?: number } = {},
): Promise<ProviderSearchPage> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const store = deps.cache ?? cache;
  const nowMs = deps.nowMs ?? Date.now();
  const region = /^[A-Z]{2}$/.test(input.regionCode) ? input.regionCode : "US";

  const cached = store.get(region, nowMs);
  if (cached) return cached;

  const url = new URL(`${YOUTUBE_API}/videos`);
  url.searchParams.set("part", "snippet,contentDetails,status");
  url.searchParams.set("chart", "mostPopular");
  url.searchParams.set("videoCategoryId", "10");
  url.searchParams.set("regionCode", region);
  url.searchParams.set("maxResults", String(POPULAR_COUNT));

  let response: Response;
  try {
    response = await fetchImpl(url.toString(), { headers: { "x-goog-api-key": input.apiKey }, cache: "no-store" });
  } catch {
    return emptyPage("youtube", "track", "unavailable", "YouTube did not answer. Try again in a moment.");
  }

  if (!response.ok) {
    const reasons = await errorReasons(response);
    if (reasons.some((reason) => QUOTA_REASONS.has(reason))) {
      return emptyPage("youtube", "track", "rate_limited", "SONORA has used up YouTube's allowance for today. It resets at midnight Pacific Time.");
    }
    if (reasons.some((reason) => KEY_REASONS.has(reason))) {
      return emptyPage("youtube", "track", "not_configured", "YouTube is not set up correctly on this server.");
    }
    return emptyPage("youtube", "track", "unavailable", "YouTube could not load its chart just now.");
  }

  const items = mapVideoList(await response.json().catch(() => null));
  if (!items) return emptyPage("youtube", "track", "unavailable", "YouTube sent an answer SONORA could not read.");

  const page: ProviderSearchPage = {
    source: "youtube",
    type: "track",
    status: "ok",
    items,
    nextCursor: null,
    message: null,
    retryAfterSec: null,
  };
  store.set(region, page, nowMs);
  return page;
}
