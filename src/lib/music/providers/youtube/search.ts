/**
 * YouTube search, run on the server with SONORA's YouTube Data API v3 key.
 *
 * Rules this file follows (YouTube API Services Terms and developer policies):
 *  - Only the official Data API is used. No audio or video is downloaded or
 *    extracted; a result is a reference, and playback (later phases) happens in
 *    YouTube's own embedded player.
 *  - The key travels in a request header, never in an address, so it cannot end
 *    up in logs or error messages.
 *  - Public search answers are kept in memory for 10 minutes only (YouTube's
 *    limit for stored API data is 30 days), and the daily allowance is small,
 *    so repeated searches are served from that memory.
 *  - Whether a video may be embedded is read from YouTube (status.embeddable),
 *    never assumed.
 */
import { z } from "zod";

import type { FetchLike } from "@/lib/music/spotify/api";
import { createTtlCache, type TtlCache } from "@/lib/music/search/rate-limit";
import {
  emptyPage,
  type MusicResult,
  type PlaylistResult,
  type PlaybackHint,
  type ProviderSearchPage,
  type SearchType,
  type TrackResult,
  type YouTubeMeta,
} from "@/lib/music/search/types";

import { decodeHtmlEntities, isTopicChannel, parseIsoDuration } from "./text";

export const YOUTUBE_PAGE_SIZE = 10;
export const YOUTUBE_API = "https://www.googleapis.com/youtube/v3";
/** YouTube's category id for "Music". */
const MUSIC_CATEGORY_ID = "10";

export const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID = /^[A-Za-z0-9_-]{10,64}$/;

const thumbnails = z
  .record(z.string(), z.object({ url: z.string().optional() }).passthrough())
  .nullish();

export const snippetSchema = z.object({
  title: z.string().max(500).default(""),
  channelId: z.string().max(60).nullish(),
  channelTitle: z.string().max(300).nullish(),
  publishedAt: z.string().max(40).nullish(),
  thumbnails,
});

const searchResponseSchema = z.object({
  nextPageToken: z.string().max(100).nullish(),
  items: z
    .array(
      z.object({
        id: z.object({ videoId: z.string().nullish(), playlistId: z.string().nullish() }),
        snippet: snippetSchema.nullish(),
      }),
    )
    .max(50)
    .default([]),
});

const videoDetailsSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string(),
        contentDetails: z.object({ duration: z.string().nullish() }).nullish(),
        status: z.object({ embeddable: z.boolean().nullish() }).nullish(),
      }),
    )
    .default([]),
});

/** The thumbnail closest to 320 px wide, https only. */
export function pickThumbnail(value: z.infer<typeof thumbnails>): string | null {
  if (!value) return null;
  for (const key of ["medium", "high", "default", "standard"]) {
    const url = value[key]?.url;
    if (typeof url === "string") {
      try {
        if (new URL(url).protocol === "https:") return url;
      } catch {
        // try the next size
      }
    }
  }
  return null;
}

export interface VideoDetails {
  readonly durationMs: number | null;
  readonly embeddable: boolean | null;
}

function playbackFor(embeddable: boolean | null): PlaybackHint {
  if (embeddable === true) return "embed";
  if (embeddable === false) return "external_only";
  return "embed_unverified";
}

/** One video as a SONORA track result. `snippet` has its text already decoded. */
export function trackFromVideo(
  id: string,
  snippet: {
    title: string;
    channelId?: string | null;
    channelTitle: string | null;
    publishedAt?: string | null;
    thumbnails?: z.infer<typeof thumbnails>;
  },
  detail: VideoDetails | undefined,
): TrackResult {
  const embeddable = detail?.embeddable ?? null;
  const meta: YouTubeMeta = {
    provider: "youtube",
    channelId: snippet.channelId ?? null,
    channelTitle: snippet.channelTitle,
    publishedAt: snippet.publishedAt ?? null,
    topicChannel: isTopicChannel(snippet.channelTitle),
    embeddable,
  };
  return {
    kind: "track",
    provider: "youtube",
    providerId: id,
    title: snippet.title,
    subtitle: snippet.channelTitle,
    artworkUrl: pickThumbnail(snippet.thumbnails),
    externalUrl: `https://www.youtube.com/watch?v=${id}`,
    artists: snippet.channelTitle ? [snippet.channelTitle] : [],
    album: null,
    durationMs: detail?.durationMs ?? null,
    explicit: false,
    playback: playbackFor(embeddable),
    providerMeta: meta,
  };
}

/** Turns YouTube's search items (plus optional video details) into SONORA results. */
export function mapYouTubeItems(
  type: SearchType,
  json: unknown,
  details: ReadonlyMap<string, VideoDetails>,
): { items: MusicResult[]; nextCursor: string | null } | null {
  const parsed = searchResponseSchema.safeParse(json);
  if (!parsed.success) return null;

  const seen = new Set<string>();
  const items: MusicResult[] = [];
  for (const entry of parsed.data.items) {
    const snippet = entry.snippet;
    if (!snippet) continue;
    const title = decodeHtmlEntities(snippet.title).trim();
    const channelTitle = snippet.channelTitle ? decodeHtmlEntities(snippet.channelTitle).trim() : null;
    if (title === "") continue;

    if (type === "track") {
      const id = entry.id.videoId;
      if (!id || !VIDEO_ID.test(id) || seen.has(id)) continue;
      seen.add(id);
      items.push(trackFromVideo(id, { ...snippet, title, channelTitle }, details.get(id)));
    } else if (type === "playlist") {
      const id = entry.id.playlistId;
      if (!id || !PLAYLIST_ID.test(id) || seen.has(id)) continue;
      seen.add(id);
      const result: PlaylistResult = {
        kind: "playlist",
        provider: "youtube",
        providerId: id,
        title,
        subtitle: channelTitle ? `By ${channelTitle}` : null,
        artworkUrl: pickThumbnail(snippet.thumbnails),
        externalUrl: `https://www.youtube.com/playlist?list=${id}`,
        ownerName: channelTitle,
        providerMeta: {
          provider: "youtube",
          channelId: snippet.channelId ?? null,
          channelTitle,
          publishedAt: snippet.publishedAt ?? null,
          topicChannel: isTopicChannel(channelTitle),
          embeddable: null,
        },
      };
      items.push(result);
    }
  }
  return { items, nextCursor: parsed.data.nextPageToken ?? null };
}

/** One call for up to 50 videos (1 unit of quota): length and whether embedding is allowed. */
export async function fetchVideoDetails(
  apiKey: string,
  videoIds: readonly string[],
  fetchImpl: FetchLike = fetch,
): Promise<Map<string, VideoDetails>> {
  const details = new Map<string, VideoDetails>();
  const ids = videoIds.filter((id) => VIDEO_ID.test(id)).slice(0, 50);
  if (ids.length === 0) return details;

  const url = new URL(`${YOUTUBE_API}/videos`);
  url.searchParams.set("part", "contentDetails,status");
  url.searchParams.set("id", ids.join(","));
  url.searchParams.set("maxResults", "50");

  try {
    const response = await fetchImpl(url.toString(), { headers: { "x-goog-api-key": apiKey }, cache: "no-store" });
    if (!response.ok) return details;
    const parsed = videoDetailsSchema.safeParse(await response.json());
    if (!parsed.success) return details;
    for (const item of parsed.data.items) {
      details.set(item.id, {
        durationMs: parseIsoDuration(item.contentDetails?.duration),
        embeddable: item.status?.embeddable ?? null,
      });
    }
  } catch {
    // Without details the results still show; they are just marked "not verified".
  }
  return details;
}

const errorBodySchema = z.object({
  error: z
    .object({
      errors: z.array(z.object({ reason: z.string().optional() })).optional(),
      details: z.array(z.object({ reason: z.string().optional() }).passthrough()).optional(),
    })
    .optional(),
});

export const QUOTA_REASONS = new Set(["quotaExceeded", "dailyLimitExceeded", "rateLimitExceeded", "userRateLimitExceeded"]);
/** The key itself (or the project behind it) is the problem, not the member's search. */
export const KEY_REASONS = new Set([
  "keyInvalid",
  "keyExpired",
  "accessNotConfigured",
  "ipRefererBlocked",
  "API_KEY_INVALID",
  "API_KEY_SERVICE_BLOCKED",
  "API_KEY_HTTP_REFERRER_BLOCKED",
  "API_KEY_IP_ADDRESS_BLOCKED",
  "SERVICE_DISABLED",
]);

/** Google lists the cause in `errors[].reason` and, for newer errors, `details[].reason`. */
export async function errorReasons(response: Response): Promise<string[]> {
  try {
    const parsed = errorBodySchema.safeParse(await response.json());
    if (!parsed.success) return [];
    const { errors = [], details = [] } = parsed.data.error ?? {};
    return [...errors, ...details].flatMap((entry) => (entry.reason ? [entry.reason] : []));
  } catch {
    return [];
  }
}

const cache: TtlCache<ProviderSearchPage> = createTtlCache({ ttlMs: 10 * 60_000, maxEntries: 200 });

/** For tests: start with an empty cache. */
export function createYouTubeCache(): TtlCache<ProviderSearchPage> {
  return createTtlCache({ ttlMs: 10 * 60_000, maxEntries: 200 });
}

export async function searchYouTube(
  input: { apiKey: string; type: SearchType; q: string; cursor?: string },
  deps: { fetchImpl?: FetchLike; cache?: TtlCache<ProviderSearchPage>; nowMs?: number } = {},
): Promise<ProviderSearchPage> {
  const { apiKey, type, q } = input;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const store = deps.cache ?? cache;
  const nowMs = deps.nowMs ?? Date.now();

  if (type !== "track" && type !== "playlist") {
    return emptyPage(
      "youtube",
      type,
      "unsupported",
      "YouTube does not organise videos into artists or albums, so there is nothing to show here. Try Songs or Playlists.",
    );
  }

  const key = `${type}|${q.toLowerCase()}|${input.cursor ?? ""}`;
  const cached = store.get(key, nowMs);
  if (cached) return cached;

  const url = new URL(`${YOUTUBE_API}/search`);
  url.searchParams.set("part", "snippet");
  url.searchParams.set("type", type === "track" ? "video" : "playlist");
  if (type === "track") url.searchParams.set("videoCategoryId", MUSIC_CATEGORY_ID);
  url.searchParams.set("q", q);
  url.searchParams.set("maxResults", String(YOUTUBE_PAGE_SIZE));
  if (input.cursor) url.searchParams.set("pageToken", input.cursor);

  let response: Response;
  try {
    response = await fetchImpl(url.toString(), { headers: { "x-goog-api-key": apiKey }, cache: "no-store" });
  } catch {
    return emptyPage("youtube", type, "unavailable", "YouTube did not answer. Try again in a moment.");
  }

  if (!response.ok) {
    const reasons = await errorReasons(response);
    if (reasons.some((reason) => QUOTA_REASONS.has(reason))) {
      return emptyPage(
        "youtube",
        type,
        "rate_limited",
        "SONORA has used up YouTube's search allowance for today. It resets at midnight Pacific Time. Spotify and your own library still work.",
      );
    }
    if (reasons.some((reason) => KEY_REASONS.has(reason))) {
      return emptyPage(
        "youtube",
        type,
        "not_configured",
        "YouTube search is not set up correctly on this server (the key was not accepted, or the YouTube Data API is not switched on for it).",
      );
    }
    return emptyPage("youtube", type, "unavailable", "YouTube could not search just now. Try again in a moment.");
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch {
    return emptyPage("youtube", type, "unavailable", "YouTube sent an answer SONORA could not read. Try again.");
  }

  // Whether each video may be embedded and how long it is: one more call for the whole page.
  let details = new Map<string, VideoDetails>();
  if (type === "track") {
    const first = searchResponseSchema.safeParse(json);
    if (first.success) {
      const ids = first.data.items.flatMap((entry) => (entry.id.videoId ? [entry.id.videoId] : []));
      details = await fetchVideoDetails(apiKey, ids, fetchImpl);
    }
  }

  const mapped = mapYouTubeItems(type, json, details);
  if (!mapped) return emptyPage("youtube", type, "unavailable", "YouTube sent an answer SONORA could not read. Try again.");

  const page: ProviderSearchPage = {
    source: "youtube",
    type,
    status: "ok",
    items: mapped.items,
    nextCursor: mapped.nextCursor,
    message: null,
    retryAfterSec: null,
  };
  store.set(key, page, nowMs);
  return page;
}
