import { describe, expect, it, vi } from "vitest";

import { resolveCatalog } from "@/lib/music/catalog/resolve";
import {
  ARTIST_ALBUMS_MAX_OFFSET,
  getSpotifyAlbum,
  getSpotifyArtist,
  getSpotifyArtistAlbums,
  lookupSpotifyAlbums,
  lookupSpotifyArtists,
} from "@/lib/music/providers/spotify/catalog";
import { mapSpotifyAlbum } from "@/lib/music/providers/spotify/search";
import type { SpotifyAccess } from "@/lib/music/search/service";
import type { FetchLike } from "@/lib/music/spotify/api";

const ID = (c: string) => c.repeat(22);

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const cover = [{ url: "https://i.scdn.co/image/small", width: 64 }, { url: "https://i.scdn.co/image/mid", width: 300 }];

const albumJson = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: `Album ${id.slice(0, 2)}`,
  album_type: "album",
  artists: [{ id: ID("R"), name: "The Artist" }],
  images: cover,
  release_date: "2001-05-02",
  total_tracks: 3,
  ...extra,
});

const trackJson = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: `Song ${id.slice(0, 2)}`,
  artists: [{ id: ID("R"), name: "The Artist" }],
  duration_ms: 200_000,
  explicit: false,
  track_number: 1,
  ...extra,
});

const artistJson = (id: string) => ({ id, name: "The Artist", images: cover });

describe("getSpotifyArtist", () => {
  it("reads the artist with the member's token in a header", async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => json(artistJson(ID("a"))));
    const outcome = await getSpotifyArtist("member-token", ID("a"), fetchImpl);
    expect(outcome).toMatchObject({ status: "ok", value: { kind: "artist", providerId: ID("a"), title: "The Artist", artworkUrl: "https://i.scdn.co/image/mid" } });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe(`https://api.spotify.com/v1/artists/${ID("a")}`);
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer member-token");
  });

  it("never asks Spotify about an id of the wrong shape", async () => {
    const fetchImpl = vi.fn<FetchLike>();
    expect(await getSpotifyArtist("t", "../me", fetchImpl)).toEqual({ status: "not_found" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("does not show an answer for a different artist than the one asked for", async () => {
    expect(await getSpotifyArtist("t", ID("a"), async () => json(artistJson(ID("b"))))).toEqual({ status: "unavailable" });
  });

  it("invents no biography, genres or follower count", async () => {
    const outcome = await getSpotifyArtist("t", ID("a"), async () => json(artistJson(ID("a"))));
    expect(outcome.status).toBe("ok");
    if (outcome.status !== "ok") return;
    expect(outcome.value.genres).toEqual([]);
    expect(Object.keys(outcome.value)).not.toContain("biography");
    expect(Object.keys(outcome.value)).not.toContain("followers");
  });

  it.each([
    [401, "reconnect"],
    [403, "not_allowed"],
    [404, "not_found"],
    [400, "not_found"],
    [429, "rate_limited"],
    [500, "unavailable"],
  ] as const)("turns HTTP %i into %s", async (status, expected) => {
    const outcome = await getSpotifyArtist("t", ID("a"), async () => json({}, status, { "retry-after": "7" }));
    expect(outcome.status).toBe(expected);
    if (status === 429) expect(outcome).toMatchObject({ retryAfterSec: 7 });
  });

  it("says unavailable when the network fails or the answer is unreadable", async () => {
    expect((await getSpotifyArtist("t", ID("a"), async () => Promise.reject(new Error("offline")))).status).toBe("unavailable");
    expect((await getSpotifyArtist("t", ID("a"), async () => new Response("<html>", { status: 200 }))).status).toBe("unavailable");
  });
});

describe("getSpotifyArtistAlbums", () => {
  it("asks for albums and singles only, 10 at a time", async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => json({ items: [albumJson(ID("a")), albumJson(ID("b"), { album_type: "single" })], next: "https://api.spotify.com/next" }));
    const outcome = await getSpotifyArtistAlbums("t", ID("r"), undefined, fetchImpl);
    const url = new URL(fetchImpl.mock.calls[0]![0]);
    expect(url.pathname).toBe(`/v1/artists/${ID("r")}/albums`);
    expect(url.searchParams.get("include_groups")).toBe("album,single");
    expect(url.searchParams.get("limit")).toBe("10");
    expect(url.searchParams.get("offset")).toBe("0");
    expect(outcome).toMatchObject({ status: "ok", value: { nextCursor: "10" } });
    if (outcome.status !== "ok") return;
    expect(outcome.value.items.map((item) => item.albumType)).toEqual(["album", "single"]);
  });

  it("stops offering more when Spotify has no next page, or the list is too long", async () => {
    const last = await getSpotifyArtistAlbums("t", ID("r"), "20", async () => json({ items: [albumJson(ID("a"))], next: null }));
    expect(last).toMatchObject({ status: "ok", value: { nextCursor: null } });
    const capped = await getSpotifyArtistAlbums("t", ID("r"), String(ARTIST_ALBUMS_MAX_OFFSET), async () => json({ items: [albumJson(ID("a"))], next: "https://x" }));
    expect(capped).toMatchObject({ status: "ok", value: { nextCursor: null } });
  });

  it("skips repeats and unreadable entries", async () => {
    const outcome = await getSpotifyArtistAlbums("t", ID("r"), undefined, async () =>
      json({ items: [albumJson(ID("a")), albumJson(ID("a")), { id: "short", name: "bad" }, null], next: null }),
    );
    expect(outcome.status === "ok" && outcome.value.items.map((item) => item.providerId)).toEqual([ID("a")]);
  });

  it("refuses a malformed page position or artist id without asking Spotify", async () => {
    const fetchImpl = vi.fn<FetchLike>();
    for (const cursor of ["-1", "abc", "1.5", String(ARTIST_ALBUMS_MAX_OFFSET + 1)]) {
      expect((await getSpotifyArtistAlbums("t", ID("r"), cursor, fetchImpl)).status).toBe("unavailable");
    }
    expect(await getSpotifyArtistAlbums("t", "bad", undefined, fetchImpl)).toEqual({ status: "not_found" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("reports a refusal from Spotify as a status", async () => {
    expect((await getSpotifyArtistAlbums("t", ID("r"), undefined, async () => json({}, 401))).status).toBe("reconnect");
  });
});

describe("getSpotifyAlbum", () => {
  it("reads the album and gives each song the album's cover and name", async () => {
    const fetchImpl = vi.fn<FetchLike>(async () =>
      json(albumJson(ID("a"), { tracks: { items: [trackJson(ID("x")), trackJson(ID("y"), { explicit: true })], next: null } })),
    );
    const outcome = await getSpotifyAlbum("t", ID("a"), fetchImpl);
    expect(outcome.status).toBe("ok");
    if (outcome.status !== "ok") return;
    expect(outcome.value.tracksComplete).toBe(true);
    expect(outcome.value.album).toMatchObject({ kind: "album", providerId: ID("a"), albumType: "album", releaseDate: "2001-05-02" });
    expect(outcome.value.album.artistRefs).toEqual([{ id: ID("R"), name: "The Artist" }]);
    expect(outcome.value.tracks).toHaveLength(2);
    expect(outcome.value.tracks[0]).toMatchObject({
      kind: "track",
      provider: "spotify",
      providerId: ID("x"),
      album: `Album ${ID("a").slice(0, 2)}`,
      artworkUrl: "https://i.scdn.co/image/mid",
      durationMs: 200_000,
      playback: "spotify_individual",
    });
    expect(outcome.value.tracks[1]?.explicit).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("reads the following pages of a long album, then says whether it is complete", async () => {
    const page = (start: number, count: number, next: string | null) => ({
      items: Array.from({ length: count }, (_, index) => trackJson(`t${String(start + index).padStart(21, "0")}`)),
      next,
    });
    const fetchImpl = vi.fn<FetchLike>(async (url) => {
      if (url.includes("/tracks?")) {
        const offset = Number(new URL(url).searchParams.get("offset"));
        return json(page(offset, 50, offset >= 100 ? null : "more"));
      }
      return json(albumJson(ID("a"), { total_tracks: 150, tracks: page(0, 50, "more") }));
    });
    const outcome = await getSpotifyAlbum("t", ID("a"), fetchImpl);
    expect(outcome.status === "ok" && outcome.value.tracks).toHaveLength(150);
    expect(outcome.status === "ok" && outcome.value.tracksComplete).toBe(true);
    const asked = fetchImpl.mock.calls.map(([url]) => new URL(url).searchParams.get("offset")).filter(Boolean);
    expect(asked).toEqual(["50", "100"]);
  });

  it("stops after five pages and says the list is not complete", async () => {
    const fetchImpl = vi.fn<FetchLike>(async (url) => {
      const offset = url.includes("/tracks?") ? Number(new URL(url).searchParams.get("offset")) : 0;
      return json(
        url.includes("/tracks?")
          ? { items: Array.from({ length: 50 }, (_, index) => trackJson(`t${String(offset + index).padStart(21, "0")}`)), next: "more" }
          : albumJson(ID("a"), { tracks: { items: Array.from({ length: 50 }, (_, index) => trackJson(`t${String(index).padStart(21, "0")}`)), next: "more" } }),
      );
    });
    const outcome = await getSpotifyAlbum("t", ID("a"), fetchImpl);
    expect(outcome.status === "ok" && outcome.value.tracks).toHaveLength(250);
    expect(outcome.status === "ok" && outcome.value.tracksComplete).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(5);
  });

  it("keeps the songs already read when a later page fails, and says it is not complete", async () => {
    const fetchImpl: FetchLike = async (url) =>
      url.includes("/tracks?")
        ? json({}, 500)
        : json(albumJson(ID("a"), { tracks: { items: [trackJson(ID("x"))], next: "more" } }));
    const outcome = await getSpotifyAlbum("t", ID("a"), fetchImpl);
    expect(outcome.status === "ok" && outcome.value.tracks).toHaveLength(1);
    expect(outcome.status === "ok" && outcome.value.tracksComplete).toBe(false);
  });

  it("shows an album with no songs listed, and skips songs that cannot be read", async () => {
    const empty = await getSpotifyAlbum("t", ID("a"), async () => json(albumJson(ID("a"))));
    expect(empty).toMatchObject({ status: "ok", value: { tracks: [], tracksComplete: true } });
    const mixed = await getSpotifyAlbum("t", ID("a"), async () =>
      json(albumJson(ID("a"), { tracks: { items: [trackJson(ID("x")), trackJson(ID("x")), { id: "bad" }, null, "text"], next: null } })),
    );
    expect(mixed.status === "ok" && mixed.value.tracks.map((track) => track.providerId)).toEqual([ID("x")]);
  });

  it("does not show a different album than the one asked for, and refuses a bad id without asking", async () => {
    expect(await getSpotifyAlbum("t", ID("a"), async () => json(albumJson(ID("b"))))).toEqual({ status: "unavailable" });
    const fetchImpl = vi.fn<FetchLike>();
    expect(await getSpotifyAlbum("t", "nope", fetchImpl)).toEqual({ status: "not_found" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("reports Spotify's refusals as statuses", async () => {
    for (const [status, expected] of [[401, "reconnect"], [403, "not_allowed"], [404, "not_found"], [429, "rate_limited"]] as const) {
      expect((await getSpotifyAlbum("t", ID("a"), async () => json({}, status))).status).toBe(expected);
    }
  });
});

describe("album mapping", () => {
  it("records the kind of release only when Spotify said it", () => {
    expect(mapSpotifyAlbum(albumJson(ID("a"), { album_type: "single" }))?.albumType).toBe("single");
    expect(mapSpotifyAlbum(albumJson(ID("a"), { album_type: "mystery" }))).not.toHaveProperty("albumType");
    expect(mapSpotifyAlbum(albumJson(ID("a"), { album_type: undefined }))).not.toHaveProperty("albumType");
  });

  it("keeps each artist's id for linking, and nothing for a credit without one", () => {
    const mapped = mapSpotifyAlbum(albumJson(ID("a"), { artists: [{ id: ID("R"), name: "A" }, { id: null, name: "B" }, { name: "C" }] }));
    expect(mapped?.artistRefs).toEqual([{ id: ID("R"), name: "A" }, { id: null, name: "B" }, { id: null, name: "C" }]);
  });
});

describe("lookupSpotifyAlbums / lookupSpotifyArtists", () => {
  it("reads each saved album and artist at its own address, a few at a time", async () => {
    let active = 0;
    let busiest = 0;
    const fetchImpl = vi.fn<FetchLike>(async (url) => {
      active += 1;
      busiest = Math.max(busiest, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      const id = url.split("/").pop()!;
      return json(url.includes("/albums/") ? albumJson(id) : artistJson(id));
    });
    const ids = ["a", "b", "c", "d", "e", "f", "g"].map(ID);
    const albums = await lookupSpotifyAlbums("member-token", ids, fetchImpl);
    const artists = await lookupSpotifyArtists("member-token", ids, fetchImpl);
    expect([...albums.values()].every((outcome) => outcome.status === "ok")).toBe(true);
    expect([...artists.values()].every((outcome) => outcome.status === "ok")).toBe(true);
    expect(busiest).toBeLessThanOrEqual(4);
    expect(fetchImpl.mock.calls.filter(([url]) => /\/v1\/albums\/[A-Za-z0-9]{22}$/.test(url))).toHaveLength(7);
    expect(fetchImpl.mock.calls.filter(([url]) => /\/v1\/artists\/[A-Za-z0-9]{22}$/.test(url))).toHaveLength(7);
  });

  it("never asks for an id of the wrong shape", async () => {
    const fetchImpl = vi.fn<FetchLike>(async (url) => json(albumJson(url.split("/").pop()!)));
    const outcomes = await lookupSpotifyAlbums("t", ["../../me", "short", ID("a")], fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect([...outcomes.keys()]).toEqual([ID("a")]);
  });

  it("reports a removed album as not_found and carries on", async () => {
    const fetchImpl: FetchLike = async (url) => (url.endsWith(ID("b")) ? json({}, 404) : json(albumJson(url.split("/").pop()!)));
    const outcomes = await lookupSpotifyAlbums("t", [ID("a"), ID("b"), ID("c")], fetchImpl);
    expect([ID("a"), ID("b"), ID("c")].map((id) => outcomes.get(id)?.status)).toEqual(["ok", "not_found", "ok"]);
  });

  it.each([
    [401, "reconnect"],
    [403, "not_allowed"],
    [429, "rate_limited"],
  ] as const)("on HTTP %i stops asking and reports %s for the rest", async (status, expected) => {
    const fetchImpl = vi.fn<FetchLike>(async () => json({}, status, { "retry-after": "9" }));
    const ids = Array.from({ length: 12 }, (_, index) => ID(String.fromCharCode(97 + index)));
    const outcomes = await lookupSpotifyArtists("t", ids, fetchImpl);
    expect(outcomes.size).toBe(12);
    expect([...outcomes.values()].every((outcome) => outcome.status === expected)).toBe(true);
    expect(fetchImpl.mock.calls.length).toBeLessThanOrEqual(4);
  });

  it("does not trust an answer for a different id", async () => {
    const outcomes = await lookupSpotifyAlbums("t", [ID("a")], async () => json(albumJson(ID("b"))));
    expect(outcomes.get(ID("a"))?.status).toBe("unavailable");
  });
});

describe("resolveCatalog", () => {
  const access = (value: SpotifyAccess) => async () => value;

  it("gives one entry per id, in order, with the live details", async () => {
    const fetchImpl: FetchLike = async (url) => (url.endsWith(ID("b")) ? json({}, 404) : json(albumJson(url.split("/").pop()!)));
    const results = await resolveCatalog("album", [ID("a"), ID("b"), ID("c")], {
      spotifyAccess: access({ kind: "ok", accessToken: "t" }),
      fetchImpl,
    });
    expect(results.map((result) => [result.providerId, result.status])).toEqual([[ID("a"), "ok"], [ID("b"), "not_found"], [ID("c"), "ok"]]);
    expect(results[0]?.item).toMatchObject({ kind: "album", providerId: ID("a") });
    expect(results[1]).toMatchObject({ item: null, message: "This album is no longer available from Spotify." });
  });

  it.each([
    [{ kind: "not_connected" }, "not_connected"],
    [{ kind: "reconnect" }, "reconnect"],
    [{ kind: "unavailable" }, "unavailable"],
    [{ kind: "not_configured" }, "unavailable"],
  ] as const)("without Spotify access (%j) asks Spotify nothing and says why", async (spotify, expected) => {
    const fetchImpl = vi.fn<FetchLike>();
    const results = await resolveCatalog("artist", [ID("a"), ID("b")], { spotifyAccess: access(spotify), fetchImpl });
    expect(results.map((result) => result.status)).toEqual([expected, expected]);
    expect(results.every((result) => result.item === null && typeof result.message === "string")).toBe(true);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("does not ask for Spotify access at all when there is nothing to read", async () => {
    const spotifyAccess = vi.fn(access({ kind: "ok", accessToken: "t" }));
    expect(await resolveCatalog("album", [], { spotifyAccess })).toEqual([]);
    expect(spotifyAccess).not.toHaveBeenCalled();
  });

  it("carries a rate-limit wait through to the entry", async () => {
    const results = await resolveCatalog("artist", [ID("a")], {
      spotifyAccess: access({ kind: "ok", accessToken: "t" }),
      fetchImpl: async () => json({}, 429, { "retry-after": "12" }),
    });
    expect(results[0]).toMatchObject({ status: "rate_limited", retryAfterSec: 12 });
  });
});
