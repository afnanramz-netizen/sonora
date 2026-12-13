import { describe, expect, it, vi } from "vitest";

import { resolveTracks } from "@/lib/music/library/resolve";
import { lookupSpotifyTracks } from "@/lib/music/providers/spotify/lookup";
import { createVideoCache, lookupYouTubeVideos } from "@/lib/music/providers/youtube/lookup";
import type { SpotifyAccess } from "@/lib/music/search/service";
import type { FetchLike } from "@/lib/music/spotify/api";

const ID = (c: string) => c.repeat(22);
const VID = (c: string) => c.repeat(11);

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const spotifyTrack = (id: string, name = `Song ${id.slice(0, 2)}`) => ({
  id,
  name,
  artists: [{ id: ID("A"), name: "The Artist" }],
  album: { id: ID("B"), name: "The Album", images: [{ url: "https://i.scdn.co/image/m", width: 300 }] },
  duration_ms: 180_000,
  explicit: false,
});

const idFromUrl = (url: string) => url.split("/tracks/")[1]!;

describe("lookupSpotifyTracks", () => {
  it("reads each track with the member's token in a header, a few at a time", async () => {
    let active = 0;
    let busiest = 0;
    const fetchImpl = vi.fn<FetchLike>(async (url) => {
      active += 1;
      busiest = Math.max(busiest, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return json(spotifyTrack(idFromUrl(url)));
    });
    const ids = ["a", "b", "c", "d", "e", "f", "g", "h"].map(ID);
    const outcomes = await lookupSpotifyTracks("member-token", ids, fetchImpl);

    expect(outcomes.size).toBe(8);
    expect([...outcomes.values()].every((outcome) => outcome.status === "ok")).toBe(true);
    expect(busiest).toBeLessThanOrEqual(4);
    for (const [url, init] of fetchImpl.mock.calls) {
      expect(url).toMatch(/^https:\/\/api\.spotify\.com\/v1\/tracks\/[A-Za-z0-9]{22}$/);
      expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer member-token");
    }
  });

  it("never asks for an id of the wrong shape", async () => {
    const fetchImpl = vi.fn<FetchLike>(async (url) => json(spotifyTrack(idFromUrl(url))));
    const outcomes = await lookupSpotifyTracks("t", ["../../me", "short", ID("a")], fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect([...outcomes.keys()]).toEqual([ID("a")]);
  });

  it("reports a removed track as not_found and carries on with the others", async () => {
    const fetchImpl: FetchLike = async (url) => (idFromUrl(url) === ID("b") ? json({}, 404) : json(spotifyTrack(idFromUrl(url))));
    const outcomes = await lookupSpotifyTracks("t", [ID("a"), ID("b"), ID("c")], fetchImpl);
    expect(outcomes.get(ID("a"))?.status).toBe("ok");
    expect(outcomes.get(ID("b"))?.status).toBe("not_found");
    expect(outcomes.get(ID("c"))?.status).toBe("ok");
  });

  it.each([
    [401, "reconnect"],
    [403, "not_allowed"],
    [429, "rate_limited"],
  ] as const)("on HTTP %i stops asking and reports %s for the rest", async (status, expected) => {
    const fetchImpl = vi.fn<FetchLike>(async () => json({}, status, { "retry-after": "9" }));
    const ids = Array.from({ length: 12 }, (_, index) => ID(String.fromCharCode(97 + index)));
    const outcomes = await lookupSpotifyTracks("t", ids, fetchImpl);
    expect(outcomes.size).toBe(12);
    expect([...outcomes.values()].every((outcome) => outcome.status === expected)).toBe(true);
    // At most one request per worker was already on its way when the problem was seen.
    expect(fetchImpl.mock.calls.length).toBeLessThanOrEqual(4);
    if (expected === "rate_limited") expect(outcomes.get(ids[0]!)).toMatchObject({ retryAfterSec: 9 });
  });

  it("treats a network failure, an unreadable answer and a different track than asked for as unavailable", async () => {
    const down = await lookupSpotifyTracks("t", [ID("a")], async () => {
      throw new TypeError("offline");
    });
    expect(down.get(ID("a"))?.status).toBe("unavailable");
    const garbled = await lookupSpotifyTracks("t", [ID("a")], async () => new Response("<html>", { status: 200 }));
    expect(garbled.get(ID("a"))?.status).toBe("unavailable");
    const wrong = await lookupSpotifyTracks("t", [ID("a")], async () => json(spotifyTrack(ID("z"))));
    expect(wrong.get(ID("a"))?.status).toBe("unavailable");
    const server = await lookupSpotifyTracks("t", [ID("a")], async () => json({}, 500));
    expect(server.get(ID("a"))?.status).toBe("unavailable");
  });
});

const video = (id: string, title = "A Song") => ({
  id,
  snippet: { title, channelTitle: "A Channel", channelId: "UC1", thumbnails: { medium: { url: "https://i.ytimg.com/m.jpg" } } },
  contentDetails: { duration: "PT3M" },
  status: { embeddable: true },
});

describe("lookupYouTubeVideos", () => {
  it("reads all videos in ONE call, key in a header only, and reports a missing one as not_found", async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => json({ items: [video(VID("a"), "Tom &amp; Jerry"), video(VID("b"))] }));
    const outcomes = await lookupYouTubeVideos("SECRET", [VID("a"), VID("b"), VID("c")], { fetchImpl, cache: createVideoCache() });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).not.toContain("SECRET");
    expect((init?.headers as Record<string, string>)["x-goog-api-key"]).toBe("SECRET");
    expect(new URL(url).searchParams.get("id")).toBe([VID("a"), VID("b"), VID("c")].join(","));
    expect(new URL(url).searchParams.get("part")).toBe("snippet,contentDetails,status");

    expect(typeof outcomes).not.toBe("string");
    const map = outcomes as Exclude<typeof outcomes, string>;
    expect(map.get(VID("a"))).toMatchObject({ status: "ok", track: { title: "Tom & Jerry", durationMs: 180_000, playback: "embed" } });
    expect(map.get(VID("c"))).toEqual({ status: "not_found" });
  });

  it("remembers answers for 10 minutes and asks only for what it does not have", async () => {
    const fetchImpl = vi.fn<FetchLike>(async (url) => {
      const wanted = new URL(url).searchParams.get("id")!.split(",");
      return json({ items: wanted.map((id) => video(id)) });
    });
    const cache = createVideoCache();
    await lookupYouTubeVideos("k", [VID("a")], { fetchImpl, cache, nowMs: 0 });
    await lookupYouTubeVideos("k", [VID("a"), VID("b")], { fetchImpl, cache, nowMs: 60_000 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(new URL(fetchImpl.mock.calls[1]![0]).searchParams.get("id")).toBe(VID("b"));
    await lookupYouTubeVideos("k", [VID("a"), VID("b")], { fetchImpl, cache, nowMs: 61_000 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    await lookupYouTubeVideos("k", [VID("a")], { fetchImpl, cache, nowMs: 11 * 60_000 });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("ignores malformed ids and never asks for more than 50", async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => json({ items: [] }));
    const many = Array.from({ length: 60 }, (_, index) => String(index).padStart(11, "x"));
    await lookupYouTubeVideos("k", ["bad", "<script>", ...many], { fetchImpl, cache: createVideoCache() });
    expect(new URL(fetchImpl.mock.calls[0]![0]).searchParams.get("id")!.split(",")).toHaveLength(50);
    const none = vi.fn<FetchLike>();
    expect((await lookupYouTubeVideos("k", ["bad"], { fetchImpl: none, cache: createVideoCache() })) instanceof Map).toBe(true);
    expect(none).not.toHaveBeenCalled();
  });

  it("tells a used-up allowance from a key problem from an ordinary failure, and never remembers a failure", async () => {
    const run = (fetchImpl: FetchLike, cache = createVideoCache()) => lookupYouTubeVideos("k", [VID("a")], { fetchImpl, cache });
    expect(await run(async () => json({ error: { errors: [{ reason: "quotaExceeded" }] } }, 403))).toBe("rate_limited");
    expect(await run(async () => json({ error: { errors: [{ reason: "badRequest" }], details: [{ reason: "API_KEY_INVALID" }] } }, 400))).toBe("not_configured");
    expect(await run(async () => json({}, 503))).toBe("unavailable");
    expect(await run(async () => json({ nope: true }))).toBe("unavailable");
    expect(
      await run(async () => {
        throw new TypeError("offline");
      }),
    ).toBe("unavailable");
  });
});

describe("resolveTracks", () => {
  const sp = (c: string) => ({ provider: "spotify" as const, providerId: ID(c) });
  const yt = (c: string) => ({ provider: "youtube" as const, providerId: VID(c) });
  const connected = async (): Promise<SpotifyAccess> => ({ kind: "ok", accessToken: "tok" });

  it("returns one entry per reference, in the order asked, mixing both providers", async () => {
    const fetchImpl: FetchLike = async (url) =>
      url.includes("api.spotify.com") ? json(spotifyTrack(idFromUrl(url))) : json({ items: [video(VID("b"))] });
    const results = await resolveTracks([yt("b"), sp("a"), sp("c")], {
      spotifyAccess: connected,
      youtubeApiKey: "k",
      fetchImpl,
      youtubeCache: createVideoCache(),
    });
    expect(results.map((r) => `${r.provider}:${r.status}`)).toEqual(["youtube:ok", "spotify:ok", "spotify:ok"]);
    expect(results.map((r) => r.providerId)).toEqual([VID("b"), ID("a"), ID("c")]);
    expect(results.every((r) => r.track !== null && r.message === null)).toBe(true);
  });

  it("only asks for Spotify access when a Spotify track is among them, and only uses the YouTube key for YouTube", async () => {
    const spotifyAccess = vi.fn(connected);
    const fetchImpl = vi.fn<FetchLike>(async () => json({ items: [video(VID("a"))] }));
    await resolveTracks([yt("a")], { spotifyAccess, youtubeApiKey: "k", fetchImpl, youtubeCache: createVideoCache() });
    expect(spotifyAccess).not.toHaveBeenCalled();

    const none = await resolveTracks([sp("a")], { spotifyAccess: async () => ({ kind: "not_connected" }), youtubeApiKey: null, fetchImpl });
    expect(none[0]?.status).toBe("not_connected");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{ kind: "not_connected" }, "not_connected"],
    [{ kind: "reconnect" }, "reconnect"],
    [{ kind: "unavailable" }, "unavailable"],
    [{ kind: "not_configured" }, "unavailable"],
  ] as const)("explains a Spotify track when access is %j, without calling Spotify", async (access, expected) => {
    const fetchImpl = vi.fn<FetchLike>();
    const [result] = await resolveTracks([sp("a")], { spotifyAccess: async () => access, youtubeApiKey: null, fetchImpl });
    expect(result).toMatchObject({ status: expected, track: null });
    expect(result?.message).toBeTruthy();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("explains a YouTube video when the server has no key, and passes on a YouTube failure to each video", async () => {
    const fetchImpl = vi.fn<FetchLike>();
    const noKey = await resolveTracks([yt("a"), yt("b")], { spotifyAccess: connected, youtubeApiKey: null, fetchImpl });
    expect(noKey.map((r) => r.status)).toEqual(["not_configured", "not_configured"]);
    expect(fetchImpl).not.toHaveBeenCalled();

    const quota = await resolveTracks([yt("a")], {
      spotifyAccess: connected,
      youtubeApiKey: "k",
      fetchImpl: async () => json({ error: { errors: [{ reason: "quotaExceeded" }] } }, 403),
      youtubeCache: createVideoCache(),
    });
    expect(quota[0]?.status).toBe("rate_limited");
  });

  it("keeps working for the other provider when one fails", async () => {
    const fetchImpl: FetchLike = async (url) => (url.includes("api.spotify.com") ? json({}, 401) : json({ items: [video(VID("a"))] }));
    const results = await resolveTracks([sp("a"), yt("a")], {
      spotifyAccess: connected,
      youtubeApiKey: "k",
      fetchImpl,
      youtubeCache: createVideoCache(),
    });
    expect(results.map((r) => r.status)).toEqual(["reconnect", "ok"]);
  });

  it("returns nothing for nothing", async () => {
    expect(await resolveTracks([], { spotifyAccess: connected, youtubeApiKey: null })).toEqual([]);
  });
});
