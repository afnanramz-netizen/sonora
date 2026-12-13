/**
 * Spotify artist and album pages, read on the server with the member's OWN
 * Spotify authorization (SONORA has no app-wide Spotify token).
 *
 * What Spotify's Web API still offers, and so what these pages can show:
 *   - an artist's name and picture (no biography, genres, follower count or
 *     popular songs: Spotify removed or never offered them, so none is shown);
 *   - an artist's albums, singles and EPs, 10 at a time;
 *   - an album's cover, name, artists, release date and song list with lengths.
 *
 * Rules this file follows (Spotify Developer Terms and Design Guidelines):
 *  - Answers are passed to the member and forgotten: nothing is stored or cached.
 *  - Artwork is the URL Spotify gave, unaltered; the pages link back to Spotify.
 *  - No audio is requested. A song here is only a reference.
 */
import { z } from "zod";

import type { AlbumDetail, ArtistAlbumsPage, FailureStatus, Outcome } from "@/lib/music/catalog/types";
import type { AlbumResult, ArtistResult, TrackResult } from "@/lib/music/search/types";
import type { FetchLike } from "@/lib/music/spotify/api";

import { lookupSpotifyItems } from "./lookup";
import { mapSpotifyAlbum, mapSpotifyArtist, mapSpotifyTrack } from "./search";

const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;

/** Spotify's Personal tier returns at most 10 albums per page of an artist. */
export const ARTIST_ALBUMS_PAGE_SIZE = 10;
/** An artist's list stops here; the page then points to Spotify for the rest. */
export const ARTIST_ALBUMS_MAX_OFFSET = 500;
const ALBUM_TRACKS_PAGE_SIZE = 50;
/** At most this many pages of songs are read for one album (250 songs). */
const ALBUM_TRACKS_MAX_PAGES = 5;

function retryAfterSeconds(response: Response): number | null {
  const value = Number(response.headers.get("retry-after"));
  return Number.isFinite(value) && value > 0 ? Math.min(Math.ceil(value), 3600) : null;
}

type Fetched = { readonly ok: true; readonly json: unknown } | { readonly ok: false; readonly outcome: { status: FailureStatus; retryAfterSec?: number | null } };

/** One authorised GET, with every expected failure turned into a status. */
async function getJson(url: string, accessToken: string, fetchImpl: FetchLike): Promise<Fetched> {
  let response: Response;
  try {
    response = await fetchImpl(url, { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
  } catch {
    return { ok: false, outcome: { status: "unavailable" } };
  }
  if (response.status === 401) return { ok: false, outcome: { status: "reconnect" } };
  if (response.status === 403) return { ok: false, outcome: { status: "not_allowed" } };
  if (response.status === 429) return { ok: false, outcome: { status: "rate_limited", retryAfterSec: retryAfterSeconds(response) ?? 30 } };
  // 400 is what Spotify answers for an id it does not know.
  if (response.status === 404 || response.status === 400) return { ok: false, outcome: { status: "not_found" } };
  if (!response.ok) return { ok: false, outcome: { status: "unavailable" } };
  try {
    return { ok: true, json: await response.json() };
  } catch {
    return { ok: false, outcome: { status: "unavailable" } };
  }
}

export async function getSpotifyArtist(accessToken: string, id: string, fetchImpl: FetchLike = fetch): Promise<Outcome<ArtistResult>> {
  if (!SPOTIFY_ID.test(id)) return { status: "not_found" };
  const fetched = await getJson(`https://api.spotify.com/v1/artists/${id}`, accessToken, fetchImpl);
  if (!fetched.ok) return fetched.outcome;
  const artist = mapSpotifyArtist(fetched.json);
  // The answer must be the artist that was asked for.
  return artist && artist.providerId === id ? { status: "ok", value: artist } : { status: "unavailable" };
}

const albumsContainer = z.object({
  items: z.array(z.unknown()).max(50),
  next: z.string().nullish(),
});

/** An artist's albums, singles and EPs (not "appears on" or compilations: those are other artists' records). */
export async function getSpotifyArtistAlbums(
  accessToken: string,
  id: string,
  cursor: string | undefined,
  fetchImpl: FetchLike = fetch,
): Promise<Outcome<ArtistAlbumsPage>> {
  if (!SPOTIFY_ID.test(id)) return { status: "not_found" };
  const offset = cursor === undefined ? 0 : Number(cursor);
  if (!Number.isInteger(offset) || offset < 0 || offset > ARTIST_ALBUMS_MAX_OFFSET) return { status: "unavailable" };

  const url = new URL(`https://api.spotify.com/v1/artists/${id}/albums`);
  url.searchParams.set("include_groups", "album,single");
  url.searchParams.set("limit", String(ARTIST_ALBUMS_PAGE_SIZE));
  url.searchParams.set("offset", String(offset));
  const fetched = await getJson(url.toString(), accessToken, fetchImpl);
  if (!fetched.ok) return fetched.outcome;

  const container = albumsContainer.safeParse(fetched.json);
  if (!container.success) return { status: "unavailable" };

  const seen = new Set<string>();
  const items: AlbumResult[] = [];
  for (const raw of container.data.items) {
    const album = mapSpotifyAlbum(raw);
    if (!album || seen.has(album.providerId)) continue;
    seen.add(album.providerId);
    items.push(album);
  }
  const nextOffset = offset + ARTIST_ALBUMS_PAGE_SIZE;
  const hasMore = Boolean(container.data.next) && nextOffset <= ARTIST_ALBUMS_MAX_OFFSET;
  return { status: "ok", value: { items, nextCursor: hasMore ? String(nextOffset) : null } };
}

const albumWithTracks = z.object({
  tracks: z
    .object({
      items: z.array(z.unknown()).max(50),
      next: z.string().nullish(),
    })
    .nullish(),
});

/** Spotify's songs of an album carry no cover or album name, so the album's are added before reading them. */
function readAlbumTracks(rawTracks: readonly unknown[], album: AlbumResult, seen: Set<string>): TrackResult[] {
  const tracks: TrackResult[] = [];
  for (const raw of rawTracks) {
    if (typeof raw !== "object" || raw === null) continue;
    const track = mapSpotifyTrack({
      ...raw,
      album: { id: album.providerId, name: album.title, images: album.artworkUrl ? [{ url: album.artworkUrl }] : [] },
    });
    if (!track || seen.has(track.providerId)) continue;
    seen.add(track.providerId);
    tracks.push(track);
  }
  return tracks;
}

/** One album with its song list (up to 250 songs; a longer album says so). */
export async function getSpotifyAlbum(accessToken: string, id: string, fetchImpl: FetchLike = fetch): Promise<Outcome<AlbumDetail>> {
  if (!SPOTIFY_ID.test(id)) return { status: "not_found" };
  const fetched = await getJson(`https://api.spotify.com/v1/albums/${id}`, accessToken, fetchImpl);
  if (!fetched.ok) return fetched.outcome;

  const album = mapSpotifyAlbum(fetched.json);
  if (!album || album.providerId !== id) return { status: "unavailable" };
  const first = albumWithTracks.safeParse(fetched.json);
  if (!first.success) return { status: "unavailable" };

  const seen = new Set<string>();
  const tracks = readAlbumTracks(first.data.tracks?.items ?? [], album, seen);
  let more = Boolean(first.data.tracks?.next);

  // The first page of songs came with the album; a longer album has more pages.
  for (let page = 1; more && page < ALBUM_TRACKS_MAX_PAGES; page++) {
    const url = new URL(`https://api.spotify.com/v1/albums/${id}/tracks`);
    url.searchParams.set("limit", String(ALBUM_TRACKS_PAGE_SIZE));
    url.searchParams.set("offset", String(page * ALBUM_TRACKS_PAGE_SIZE));
    const next = await getJson(url.toString(), accessToken, fetchImpl);
    // A later page failing keeps the songs already read, and says the list is not complete.
    if (!next.ok) break;
    const container = albumsContainer.safeParse(next.json);
    if (!container.success) break;
    tracks.push(...readAlbumTracks(container.data.items, album, seen));
    more = Boolean(container.data.next);
  }

  return { status: "ok", value: { album, tracks, tracksComplete: !more } };
}

/** Several saved albums, read live for the Library (one request each, a few at a time). */
export function lookupSpotifyAlbums(accessToken: string, ids: readonly string[], fetchImpl: FetchLike = fetch) {
  return lookupSpotifyItems<AlbumResult>(accessToken, "albums", ids, mapSpotifyAlbum, fetchImpl);
}

/** Several followed artists, read live for the Library (one request each, a few at a time). */
export function lookupSpotifyArtists(accessToken: string, ids: readonly string[], fetchImpl: FetchLike = fetch) {
  return lookupSpotifyItems<ArtistResult>(accessToken, "artists", ids, mapSpotifyArtist, fetchImpl);
}
