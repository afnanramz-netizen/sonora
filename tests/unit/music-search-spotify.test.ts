import { describe, expect, it, vi } from "vitest";

import { mapSpotifySearch, searchSpotify } from "@/lib/music/providers/spotify/search";
import type { FetchLike } from "@/lib/music/spotify/api";

const ID = (character: string) => character.repeat(22);

const trackItem = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: `Song ${id.slice(0, 2)}`,
  artists: [{ id: ID("A"), name: "The Artist" }, { id: null, name: "Guest" }],
  album: { id: ID("B"), name: "The Album", images: [{ url: "https://i.scdn.co/image/small", width: 64 }, { url: "https://i.scdn.co/image/mid", width: 300 }] },
  duration_ms: 200_000,
  explicit: true,
  ...extra,
});

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

describe("mapSpotifySearch", () => {
  it("maps tracks and keeps Spotify's own id, artwork and a link back", () => {
    const result = mapSpotifySearch("track", { tracks: { items: [trackItem(ID("T"))], next: "https://api.spotify.com/..." } }, 0);
    expect(result?.nextCursor).toBe("10");
    const item = result?.items[0];
    expect(item).toMatchObject({
      kind: "track",
      provider: "spotify",
      providerId: ID("T"),
      title: "Song TT",
      subtitle: "The Artist, Guest",
      album: "The Album",
      artworkUrl: "https://i.scdn.co/image/mid",
      externalUrl: `https://open.spotify.com/track/${ID("T")}`,
      durationMs: 200_000,
      explicit: true,
      playback: "spotify_individual",
    });
    expect(item?.providerMeta).toEqual({
      provider: "spotify",
      uri: `spotify:track:${ID("T")}`,
      artistIds: [ID("A")],
      albumId: ID("B"),
    });
  });

  it("skips null entries, malformed entries, bad ids and repeats, without losing the rest", () => {
    const result = mapSpotifySearch(
      "playlist",
      {
        playlists: {
          items: [
            null,
            { id: "short", name: "Bad id" },
            { id: ID("P"), name: "Mix", images: null, owner: { display_name: "Someone" } },
            { id: ID("P"), name: "Mix again" },
            { name: "no id" },
          ],
          next: null,
        },
      },
      0,
    );
    expect(result?.items).toHaveLength(1);
    expect(result?.items[0]).toMatchObject({ kind: "playlist", title: "Mix", subtitle: "By Someone", artworkUrl: null });
    expect(result?.nextCursor).toBeNull();
  });

  it("maps artists and albums", () => {
    const artists = mapSpotifySearch("artist", { artists: { items: [{ id: ID("R"), name: "Radio", images: [], genres: ["rock", "art rock"] }], next: null } }, 0);
    expect(artists?.items[0]).toMatchObject({ kind: "artist", title: "Radio", subtitle: "rock, art rock", genres: ["rock", "art rock"] });
    const albums = mapSpotifySearch(
      "album",
      { albums: { items: [{ id: ID("L"), name: "Long Play", artists: [{ id: ID("R"), name: "Radio" }], images: [], release_date: "2001-05-02", total_tracks: 12 }], next: null } },
      0,
    );
    expect(albums?.items[0]).toMatchObject({ kind: "album", subtitle: "Radio", releaseDate: "2001-05-02", totalTracks: 12 });
  });

  it("stops offering more pages at Spotify's limit and rejects an unexpected shape", () => {
    // Spotify allows offset + page size up to 1000, so a page at offset 990 is the last one.
    expect(mapSpotifySearch("track", { tracks: { items: [], next: "x" } }, 980)?.nextCursor).toBe("990");
    expect(mapSpotifySearch("track", { tracks: { items: [], next: "x" } }, 990)?.nextCursor).toBeNull();
    expect(mapSpotifySearch("track", { albums: {} }, 0)).toBeNull();
    expect(mapSpotifySearch("track", "nope", 0)).toBeNull();
  });
});

describe("searchSpotify", () => {
  it("sends the member's token in a header, asks for at most 10, and pages by offset", async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => json({ tracks: { items: [trackItem(ID("T"))], next: "n" } }));
    const page = await searchSpotify({ accessToken: "tok", type: "track", q: "daft punk & co", cursor: "20" }, fetchImpl);
    const [url, init] = fetchImpl.mock.calls[0]!;
    const address = new URL(url);
    expect(address.origin + address.pathname).toBe("https://api.spotify.com/v1/search");
    expect(address.searchParams.get("q")).toBe("daft punk & co");
    expect(address.searchParams.get("limit")).toBe("10");
    expect(address.searchParams.get("offset")).toBe("20");
    expect(address.searchParams.get("type")).toBe("track");
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer tok");
    expect(url).not.toContain("tok");
    expect(page).toMatchObject({ source: "spotify", status: "ok", nextCursor: "30" });
  });

  it.each([
    [401, "reconnect"],
    [403, "not_allowed"],
    [429, "rate_limited"],
    [500, "unavailable"],
  ] as const)("turns HTTP %i into the status %s", async (status, expected) => {
    const page = await searchSpotify({ accessToken: "t", type: "track", q: "hello" }, async () => json({}, status, { "retry-after": "7" }));
    expect(page.status).toBe(expected);
    expect(page.items).toEqual([]);
    expect(page.message).toBeTruthy();
    if (expected === "rate_limited") expect(page.retryAfterSec).toBe(7);
  });

  it("handles a network failure, an unreadable answer, and an offset past Spotify's limit", async () => {
    const down = await searchSpotify({ accessToken: "t", type: "track", q: "hello" }, async () => {
      throw new TypeError("network");
    });
    expect(down.status).toBe("unavailable");
    const garbled = await searchSpotify({ accessToken: "t", type: "track", q: "hello" }, async () => new Response("<html>", { status: 200 }));
    expect(garbled.status).toBe("unavailable");
    const fetchImpl = vi.fn<FetchLike>();
    const far = await searchSpotify({ accessToken: "t", type: "track", q: "hello", cursor: "995" }, fetchImpl);
    expect(far.status).toBe("unavailable");
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
