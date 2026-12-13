/**
 * Reads several saved Spotify items (tracks, albums, artists) LIVE, for the
 * Library. Spotify removed its "several items" calls, so each item is its own
 * request, a few at a time. The answers are passed to the member and forgotten:
 * Spotify's terms forbid keeping copies, so nothing is cached or stored here.
 *
 * If Spotify says the connection ended (401), refuses (403) or asks to slow down
 * (429), the remaining items are not requested at all.
 */
import type { FetchLike } from "@/lib/music/spotify/api";
import type { Outcome } from "@/lib/music/catalog/types";
import type { LookupOutcome } from "@/lib/music/library/types";
import type { TrackResult } from "@/lib/music/search/types";

import { mapSpotifyTrack } from "./search";

const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;
const CONCURRENCY = 4;

export type SpotifyItemPath = "tracks" | "albums" | "artists";

function retryAfterSeconds(response: Response): number | null {
  const value = Number(response.headers.get("retry-after"));
  return Number.isFinite(value) && value > 0 ? Math.min(Math.ceil(value), 3600) : null;
}

/**
 * `read` turns Spotify's answer into the item to show, or null when it is not
 * usable. The answer must be the item that was asked for.
 */
export async function lookupSpotifyItems<T extends { readonly providerId: string }>(
  accessToken: string,
  path: SpotifyItemPath,
  ids: readonly string[],
  read: (raw: unknown) => T | null,
  fetchImpl: FetchLike = fetch,
): Promise<Map<string, Outcome<T>>> {
  const outcomes = new Map<string, Outcome<T>>();
  const queue = ids.filter((id) => SPOTIFY_ID.test(id));
  // Set once a whole-account problem is seen; the rest then copy it.
  let blocked: Outcome<T> | null = null;

  async function one(id: string): Promise<void> {
    if (blocked) {
      outcomes.set(id, blocked);
      return;
    }
    let response: Response;
    try {
      response = await fetchImpl(`https://api.spotify.com/v1/${path}/${id}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
      });
    } catch {
      outcomes.set(id, { status: "unavailable" });
      return;
    }

    if (response.status === 401) blocked = { status: "reconnect" };
    else if (response.status === 403) blocked = { status: "not_allowed" };
    else if (response.status === 429) blocked = { status: "rate_limited", retryAfterSec: retryAfterSeconds(response) };
    if (blocked) {
      outcomes.set(id, blocked);
      return;
    }
    if (response.status === 404 || response.status === 400) {
      outcomes.set(id, { status: "not_found" });
      return;
    }
    if (!response.ok) {
      outcomes.set(id, { status: "unavailable" });
      return;
    }

    const item = read(await response.json().catch(() => null));
    // The answer must be the item that was asked for.
    outcomes.set(id, item && item.providerId === id ? { status: "ok", value: item } : { status: "unavailable" });
  }

  const workers = Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) await one(id);
  });
  await Promise.all(workers);
  return outcomes;
}

export async function lookupSpotifyTracks(
  accessToken: string,
  ids: readonly string[],
  fetchImpl: FetchLike = fetch,
): Promise<Map<string, LookupOutcome>> {
  const found = await lookupSpotifyItems<TrackResult>(accessToken, "tracks", ids, mapSpotifyTrack, fetchImpl);
  const outcomes = new Map<string, LookupOutcome>();
  for (const [id, outcome] of found) {
    outcomes.set(id, outcome.status === "ok" ? { status: "ok", track: outcome.value } : { status: outcome.status, retryAfterSec: outcome.retryAfterSec });
  }
  return outcomes;
}
