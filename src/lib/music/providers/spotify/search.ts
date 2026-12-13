/**
 * Spotify catalogue search, run on the server with the member's OWN Spotify
 * authorization (SONORA has no Spotify client secret and no app-wide token).
 *
 * Rules this file follows (Spotify Developer Terms and Design Guidelines):
 *  - Results are passed to the member and forgotten: nothing is stored or cached.
 *  - Artwork is the URL Spotify gave, unaltered; every result links back to Spotify.
 *  - Spotify's Personal tier allows at most 10 results per search page.
 *  - No audio is requested. A result is only a reference.
 */
import { z } from "zod";

import { pickImage, type FetchLike } from "@/lib/music/spotify/api";
import {
  emptyPage,
  type AlbumResult,
  type ArtistResult,
  type MusicResult,
  type PlaylistResult,
  type ProviderSearchPage,
  type SearchType,
  type SpotifyMeta,
  type TrackResult,
} from "@/lib/music/search/types";

export const SPOTIFY_PAGE_SIZE = 10;
/** Spotify refuses a search offset (plus page size) above this. */
const SPOTIFY_MAX_OFFSET = 1000;

const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;

const imageList = z
  .array(z.object({ url: z.string(), width: z.number().nullish() }))
  .max(20)
  .nullish()
  .transform((images) => images ?? []);

const artistRef = z.object({ id: z.string().nullish(), name: z.string().max(300) });

const trackSchema = z.object({
  id: z.string(),
  name: z.string().max(400),
  artists: z.array(artistRef).max(30).default([]),
  album: z
    .object({ id: z.string().nullish(), name: z.string().max(400), images: imageList })
    .nullish(),
  duration_ms: z.number().nonnegative().nullish(),
  explicit: z.boolean().nullish(),
});

const artistSchema = z.object({
  id: z.string(),
  name: z.string().max(300),
  images: imageList,
  genres: z.array(z.string().max(60)).max(30).nullish(),
});

const albumSchema = z.object({
  id: z.string(),
  name: z.string().max(400),
  artists: z.array(artistRef).max(30).default([]),
  images: imageList,
  release_date: z.string().max(20).nullish(),
  total_tracks: z.number().int().nonnegative().nullish(),
  album_type: z.string().max(30).nullish(),
});

const playlistSchema = z.object({
  id: z.string(),
  name: z.string().max(400),
  images: imageList,
  owner: z.object({ display_name: z.string().max(200).nullish() }).nullish(),
});

const containerSchema = z.object({
  items: z.array(z.unknown()).max(50),
  next: z.string().nullish(),
});

const WRAPPER_KEY = { track: "tracks", artist: "artists", album: "albums", playlist: "playlists" } as const;
const URL_SEGMENT = { track: "track", artist: "artist", album: "album", playlist: "playlist" } as const;

function link(type: SearchType, id: string): string {
  return `https://open.spotify.com/${URL_SEGMENT[type]}/${id}`;
}

function meta(type: SearchType, id: string, artistIds: readonly string[], albumId: string | null): SpotifyMeta {
  return { provider: "spotify", uri: `spotify:${URL_SEGMENT[type]}:${id}`, artistIds, albumId };
}

/** Each artist with the id that opens their page, when Spotify gave one (some credits have none). */
const artistRefs = (artists: readonly { id?: string | null; name: string }[]) =>
  artists.map((artist) => ({ id: artist.id && SPOTIFY_ID.test(artist.id) ? artist.id : null, name: artist.name }));

const ids = (artists: readonly { id?: string | null }[]) =>
  artists.map((artist) => artist.id).filter((id): id is string => typeof id === "string" && SPOTIFY_ID.test(id));

function mapItem(type: SearchType, raw: unknown): MusicResult | null {
  switch (type) {
    case "track": {
      const parsed = trackSchema.safeParse(raw);
      if (!parsed.success || !SPOTIFY_ID.test(parsed.data.id)) return null;
      const t = parsed.data;
      const names = t.artists.map((artist) => artist.name);
      const albumId = t.album?.id && SPOTIFY_ID.test(t.album.id) ? t.album.id : null;
      const result: TrackResult = {
        kind: "track",
        provider: "spotify",
        providerId: t.id,
        title: t.name,
        subtitle: names.length > 0 ? names.join(", ") : null,
        artworkUrl: t.album ? pickImage(t.album.images) : null,
        externalUrl: link("track", t.id),
        artists: names,
        album: t.album?.name ?? null,
        durationMs: t.duration_ms ?? null,
        explicit: t.explicit ?? false,
        playback: "spotify_individual",
        providerMeta: meta("track", t.id, ids(t.artists), albumId),
      };
      return result;
    }
    case "artist": {
      const parsed = artistSchema.safeParse(raw);
      if (!parsed.success || !SPOTIFY_ID.test(parsed.data.id)) return null;
      const a = parsed.data;
      const result: ArtistResult = {
        kind: "artist",
        provider: "spotify",
        providerId: a.id,
        title: a.name,
        subtitle: a.genres && a.genres.length > 0 ? a.genres.slice(0, 3).join(", ") : null,
        artworkUrl: pickImage(a.images),
        externalUrl: link("artist", a.id),
        genres: a.genres ?? [],
        providerMeta: meta("artist", a.id, [a.id], null),
      };
      return result;
    }
    case "album": {
      const parsed = albumSchema.safeParse(raw);
      if (!parsed.success || !SPOTIFY_ID.test(parsed.data.id)) return null;
      const a = parsed.data;
      const names = a.artists.map((artist) => artist.name);
      const result: AlbumResult = {
        kind: "album",
        provider: "spotify",
        providerId: a.id,
        title: a.name,
        subtitle: names.length > 0 ? names.join(", ") : null,
        artworkUrl: pickImage(a.images),
        externalUrl: link("album", a.id),
        artists: names,
        releaseDate: a.release_date ?? null,
        totalTracks: a.total_tracks ?? null,
        // Only said when Spotify said it, so nothing is guessed.
        ...(a.album_type === "album" || a.album_type === "single" || a.album_type === "compilation" ? { albumType: a.album_type } : {}),
        artistRefs: artistRefs(a.artists),
        providerMeta: meta("album", a.id, ids(a.artists), a.id),
      };
      return result;
    }
    case "playlist": {
      const parsed = playlistSchema.safeParse(raw);
      if (!parsed.success || !SPOTIFY_ID.test(parsed.data.id)) return null;
      const p = parsed.data;
      const owner = p.owner?.display_name ?? null;
      const result: PlaylistResult = {
        kind: "playlist",
        provider: "spotify",
        providerId: p.id,
        title: p.name,
        subtitle: owner ? `By ${owner}` : null,
        artworkUrl: pickImage(p.images),
        externalUrl: link("playlist", p.id),
        ownerName: owner,
        providerMeta: meta("playlist", p.id, [], null),
      };
      return result;
    }
  }
}

/** One album as Spotify returns it (a search hit, an artist's album or "get album"), or null. */
export function mapSpotifyAlbum(raw: unknown): AlbumResult | null {
  const mapped = mapItem("album", raw);
  return mapped && mapped.kind === "album" ? mapped : null;
}

/** One artist as Spotify returns it (a search hit or "get artist"), or null. */
export function mapSpotifyArtist(raw: unknown): ArtistResult | null {
  const mapped = mapItem("artist", raw);
  return mapped && mapped.kind === "artist" ? mapped : null;
}

/** One track as Spotify's "get track" returns it (same shape as a search hit), or null. */
export function mapSpotifyTrack(raw: unknown): TrackResult | null {
  const mapped = mapItem("track", raw);
  return mapped && mapped.kind === "track" ? mapped : null;
}

/** Spotify returns `null` entries for some playlists, so each item is checked on its own. */
export function mapSpotifySearch(
  type: SearchType,
  json: unknown,
  offset: number,
): { items: MusicResult[]; nextCursor: string | null } | null {
  const wrapper = z.record(z.string(), z.unknown()).safeParse(json);
  if (!wrapper.success) return null;
  const container = containerSchema.safeParse(wrapper.data[WRAPPER_KEY[type]]);
  if (!container.success) return null;

  const seen = new Set<string>();
  const items: MusicResult[] = [];
  for (const raw of container.data.items) {
    if (raw === null || raw === undefined) continue;
    const mapped = mapItem(type, raw);
    if (!mapped || seen.has(mapped.providerId)) continue;
    seen.add(mapped.providerId);
    items.push(mapped);
  }

  const nextOffset = offset + SPOTIFY_PAGE_SIZE;
  const hasMore = Boolean(container.data.next) && nextOffset + SPOTIFY_PAGE_SIZE <= SPOTIFY_MAX_OFFSET;
  return { items, nextCursor: hasMore ? String(nextOffset) : null };
}

function retryAfterSeconds(response: Response): number | null {
  const value = Number(response.headers.get("retry-after"));
  return Number.isFinite(value) && value > 0 ? Math.min(Math.ceil(value), 3600) : null;
}

/** One page of Spotify results, or the plain reason there is none. */
export async function searchSpotify(
  input: { accessToken: string; type: SearchType; q: string; cursor?: string },
  fetchImpl: FetchLike = fetch,
): Promise<ProviderSearchPage> {
  const { accessToken, type, q } = input;
  const offset = input.cursor ? Number(input.cursor) : 0;
  if (!Number.isInteger(offset) || offset < 0 || offset + SPOTIFY_PAGE_SIZE > SPOTIFY_MAX_OFFSET) {
    return emptyPage("spotify", type, "unavailable", "Spotify does not list results past this point.");
  }

  const url = new URL("https://api.spotify.com/v1/search");
  url.searchParams.set("q", q);
  url.searchParams.set("type", type);
  url.searchParams.set("limit", String(SPOTIFY_PAGE_SIZE));
  url.searchParams.set("offset", String(offset));

  let response: Response;
  try {
    response = await fetchImpl(url.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    });
  } catch {
    return emptyPage("spotify", type, "unavailable", "Spotify did not answer. Try again in a moment.");
  }

  if (response.status === 401) {
    return emptyPage("spotify", type, "reconnect", "Your Spotify connection has ended. Connect Spotify again to search it.");
  }
  if (response.status === 403) {
    return emptyPage(
      "spotify",
      type,
      "not_allowed",
      "Spotify did not allow this search. The Spotify account needs Premium and, while SONORA is in Spotify's personal tier, must be on the app's tester list.",
    );
  }
  if (response.status === 429) {
    return emptyPage(
      "spotify",
      type,
      "rate_limited",
      "Spotify asked SONORA to slow down. Try again in a moment.",
      retryAfterSeconds(response) ?? 30,
    );
  }
  if (!response.ok) {
    return emptyPage("spotify", type, "unavailable", "Spotify could not search just now. Try again in a moment.");
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch {
    return emptyPage("spotify", type, "unavailable", "Spotify sent an answer SONORA could not read. Try again.");
  }
  const mapped = mapSpotifySearch(type, json, offset);
  if (!mapped) return emptyPage("spotify", type, "unavailable", "Spotify sent an answer SONORA could not read. Try again.");

  return { source: "spotify", type, status: "ok", items: mapped.items, nextCursor: mapped.nextCursor, message: null, retryAfterSec: null };
}
