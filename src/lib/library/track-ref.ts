/**
 * A reference to one track at one provider: the ONLY thing SONORA stores about
 * a liked or recently played song. Titles, artists and covers are never kept
 * (Spotify's and YouTube's terms), so they are read live from the provider.
 *
 * Pure functions, safe in the browser and on the server. Every id is checked
 * against the exact shape its provider uses before it is used in a request, an
 * address or a query.
 */
import { z } from "zod";

import { SPOTIFY_TRACK_ID, YOUTUBE_VIDEO_ID } from "@/lib/music/sources/queue-input";

/** SONORA Music has no tracks yet, so only these two can be liked. */
export const LIBRARY_PROVIDERS = ["spotify", "youtube"] as const;
export type LibraryProvider = (typeof LIBRARY_PROVIDERS)[number];

export interface TrackRef {
  readonly provider: LibraryProvider;
  readonly providerId: string;
}

/** How many references one request may carry (also one page of the Library). */
export const MAX_REFS_PER_REQUEST = 50;
/** One Library page. Also keeps a Spotify list within Spotify's 20-items-per-set guideline. */
export const LIBRARY_PAGE_SIZE = 20;
/** Matches the database limit in migration 3. */
export const MAX_LIKED_TRACKS = 5000;
/** Matches the database, which keeps the newest 50 plays. */
export const MAX_RECENT_TRACKS = 50;

const ID_SHAPE: Readonly<Record<LibraryProvider, RegExp>> = {
  spotify: SPOTIFY_TRACK_ID,
  youtube: YOUTUBE_VIDEO_ID,
};

export function isLibraryProvider(value: unknown): value is LibraryProvider {
  return typeof value === "string" && (LIBRARY_PROVIDERS as readonly string[]).includes(value);
}

export function isValidTrackRef(ref: { provider: unknown; providerId: unknown }): ref is TrackRef {
  return isLibraryProvider(ref.provider) && typeof ref.providerId === "string" && ID_SHAPE[ref.provider].test(ref.providerId);
}

/** "spotify:4uLU6hMCjMI75M1A2tKUQC": one string per track, for maps and addresses. */
export function trackKey(ref: TrackRef): string {
  return `${ref.provider}:${ref.providerId}`;
}

export function parseTrackKey(key: string): TrackRef | null {
  const colon = key.indexOf(":");
  if (colon < 0) return null;
  const ref = { provider: key.slice(0, colon), providerId: key.slice(colon + 1) };
  return isValidTrackRef(ref) ? { provider: ref.provider, providerId: ref.providerId } : null;
}

/**
 * "spotify:ID,youtube:ID,..." from an address. Returns null when anything is
 * malformed or there are too many, and drops repeats while keeping the order.
 */
export function parseTrackKeys(raw: string, max: number = MAX_REFS_PER_REQUEST): TrackRef[] | null {
  if (raw.trim() === "") return [];
  const parts = raw.split(",");
  if (parts.length > max * 2) return null;
  const seen = new Set<string>();
  const refs: TrackRef[] = [];
  for (const part of parts) {
    const ref = parseTrackKey(part.trim());
    if (!ref) return null;
    const key = trackKey(ref);
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push(ref);
  }
  return refs.length > max ? null : refs;
}

/** For Server Actions: the same check, with a message. */
export const trackRefSchema = z
  .object({ provider: z.string(), providerId: z.string() })
  .strict()
  .refine(isValidTrackRef, { message: "That is not a valid track." })
  .transform((value): TrackRef => ({ provider: value.provider as LibraryProvider, providerId: value.providerId }));

export const setLikedSchema = z
  .object({ provider: z.string(), providerId: z.string(), liked: z.boolean() })
  .strict()
  .refine(isValidTrackRef, { message: "That is not a valid track." })
  .transform((value) => ({
    ref: { provider: value.provider as LibraryProvider, providerId: value.providerId } satisfies TrackRef,
    liked: value.liked,
  }));

/** Sort order of the liked list. */
export const LIKED_ORDERS = ["newest", "oldest"] as const;
export type LikedOrder = (typeof LIKED_ORDERS)[number];
