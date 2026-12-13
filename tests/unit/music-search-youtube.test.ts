import { describe, expect, it, vi } from "vitest";

import { createPopularCache, fetchPopularMusic } from "@/lib/music/providers/youtube/popular";
import { createYouTubeCache, fetchVideoDetails, mapYouTubeItems, searchYouTube } from "@/lib/music/providers/youtube/search";
import { decodeHtmlEntities, isTopicChannel, parseIsoDuration } from "@/lib/music/providers/youtube/text";
import type { FetchLike } from "@/lib/music/spotify/api";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const video = (id: string, title = "A Song", channel = "A Channel") => ({
  id: { kind: "youtube#video", videoId: id },
  snippet: {
    title,
    channelId: "UC123",
    channelTitle: channel,
    publishedAt: "2020-01-01T00:00:00Z",
    thumbnails: { default: { url: "https://i.ytimg.com/d.jpg" }, medium: { url: "https://i.ytimg.com/m.jpg" }, high: { url: "https://i.ytimg.com/h.jpg" } },
  },
});

describe("YouTube text helpers", () => {
  it("decodes the entities YouTube puts in titles, and leaves odd ones alone", () => {
    expect(decodeHtmlEntities("Tom &amp; Jerry &#39;s &quot;hit&quot; &lt;3 &#x1F3B5;")).toBe(`Tom & Jerry 's "hit" <3 \u{1F3B5}`);
    expect(decodeHtmlEntities("&unknown; &#99999999;")).toBe("&unknown; &#99999999;");
  });

  it("reads ISO 8601 durations", () => {
    expect(parseIsoDuration("PT3M45S")).toBe(225_000);
    expect(parseIsoDuration("PT1H2M3S")).toBe(3_723_000);
    expect(parseIsoDuration("P1DT1S")).toBe(86_401_000);
    expect(parseIsoDuration("P0D")).toBeNull();
    expect(parseIsoDuration("nonsense")).toBeNull();
    expect(parseIsoDuration(undefined)).toBeNull();
  });

  it("recognises YouTube's artist 'Topic' channels and nothing else", () => {
    expect(isTopicChannel("Daft Punk - Topic")).toBe(true);
    expect(isTopicChannel("DaftPunkVEVO")).toBe(false);
    expect(isTopicChannel("Topic")).toBe(false);
    expect(isTopicChannel(null)).toBe(false);
  });
});

describe("mapYouTubeItems", () => {
  it("builds track results from search items plus video details, and marks non-embeddable videos", () => {
    const details = new Map([
      ["aaaaaaaaaaa", { durationMs: 200_000, embeddable: true }],
      ["bbbbbbbbbbb", { durationMs: 100_000, embeddable: false }],
    ]);
    const mapped = mapYouTubeItems(
      "track",
      { nextPageToken: "NEXT", items: [video("aaaaaaaaaaa", "Tom &amp; Jerry", "Daft Punk - Topic"), video("bbbbbbbbbbb"), video("ccccccccccc")] },
      details,
    );
    expect(mapped?.nextCursor).toBe("NEXT");
    const [first, second, third] = mapped!.items;
    expect(first).toMatchObject({
      provider: "youtube",
      providerId: "aaaaaaaaaaa",
      title: "Tom & Jerry",
      artworkUrl: "https://i.ytimg.com/m.jpg",
      externalUrl: "https://www.youtube.com/watch?v=aaaaaaaaaaa",
      durationMs: 200_000,
      playback: "embed",
    });
    expect(first?.providerMeta).toMatchObject({ topicChannel: true, embeddable: true });
    expect(second).toMatchObject({ playback: "external_only" });
    // No details were read for this one: it is shown, but never claimed to be embeddable.
    expect(third).toMatchObject({ playback: "embed_unverified", durationMs: null });
  });

  it("skips malformed ids and repeats", () => {
    const mapped = mapYouTubeItems(
      "track",
      { items: [video("aaaaaaaaaaa"), video("aaaaaaaaaaa"), video("bad"), { id: {}, snippet: { title: "x" } }, { id: { videoId: "ddddddddddd" } }] },
      new Map(),
    );
    expect(mapped?.items.map((item) => item.providerId)).toEqual(["aaaaaaaaaaa"]);
  });

  it("maps playlists", () => {
    const mapped = mapYouTubeItems(
      "playlist",
      { items: [{ id: { playlistId: "PLabcdefghijk" }, snippet: { title: "Mix", channelTitle: "Me" } }] },
      new Map(),
    );
    expect(mapped?.items[0]).toMatchObject({
      kind: "playlist",
      providerId: "PLabcdefghijk",
      subtitle: "By Me",
      externalUrl: "https://www.youtube.com/playlist?list=PLabcdefghijk",
    });
  });
});

describe("searchYouTube", () => {
  const searchBody = { nextPageToken: "TOK", items: [video("aaaaaaaaaaa"), video("bbbbbbbbbbb")] };
  const detailsBody = {
    items: [
      { id: "aaaaaaaaaaa", contentDetails: { duration: "PT3M" }, status: { embeddable: true } },
      { id: "bbbbbbbbbbb", contentDetails: { duration: "PT4M" }, status: { embeddable: false } },
    ],
  };

  function network() {
    return vi.fn<FetchLike>(async (url) => (url.includes("/search?") ? json(searchBody) : json(detailsBody)));
  }

  it("searches, then reads durations and embedding rights in one more call, with the key in a header only", async () => {
    const fetchImpl = network();
    const page = await searchYouTube({ apiKey: "SECRET-KEY", type: "track", q: "daft punk" }, { fetchImpl, cache: createYouTubeCache() });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    for (const [url, init] of fetchImpl.mock.calls) {
      expect(url).not.toContain("SECRET-KEY");
      expect((init?.headers as Record<string, string>)["x-goog-api-key"]).toBe("SECRET-KEY");
    }
    const search = new URL(fetchImpl.mock.calls[0]![0]);
    expect(search.searchParams.get("type")).toBe("video");
    expect(search.searchParams.get("videoCategoryId")).toBe("10");
    expect(search.searchParams.get("maxResults")).toBe("10");
    const details = new URL(fetchImpl.mock.calls[1]![0]);
    expect(details.searchParams.get("id")).toBe("aaaaaaaaaaa,bbbbbbbbbbb");
    expect(page).toMatchObject({ status: "ok", nextCursor: "TOK" });
    expect(page.items.map((item) => (item.kind === "track" ? item.playback : null))).toEqual(["embed", "external_only"]);
  });

  it("serves a repeated search from memory (YouTube's daily allowance is small) and forgets it after 10 minutes", async () => {
    const fetchImpl = network();
    const cache = createYouTubeCache();
    const ask = (nowMs: number) => searchYouTube({ apiKey: "k", type: "track", q: "Daft Punk" }, { fetchImpl, cache, nowMs });
    await ask(0);
    await ask(60_000);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    await ask(11 * 60_000);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it("still shows results, marked 'not verified', when the details call fails", async () => {
    const fetchImpl = vi.fn<FetchLike>(async (url) => (url.includes("/search?") ? json(searchBody) : json({}, 500)));
    const page = await searchYouTube({ apiKey: "k", type: "track", q: "hello" }, { fetchImpl, cache: createYouTubeCache() });
    expect(page.status).toBe("ok");
    expect(page.items.every((item) => item.kind === "track" && item.playback === "embed_unverified")).toBe(true);
  });

  it("says YouTube has no artists or albums, without calling YouTube", async () => {
    const fetchImpl = vi.fn<FetchLike>();
    for (const type of ["artist", "album"] as const) {
      const page = await searchYouTube({ apiKey: "k", type, q: "hello" }, { fetchImpl });
      expect(page.status).toBe("unsupported");
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("tells a used-up allowance from a key problem from an ordinary failure, and never caches a failure", async () => {
    const reply = (status: number, body: unknown) => async () => json(body, status);
    const run = (fetchImpl: FetchLike, cache = createYouTubeCache()) =>
      searchYouTube({ apiKey: "k", type: "track", q: "hello" }, { fetchImpl, cache });

    expect((await run(reply(403, { error: { errors: [{ reason: "quotaExceeded" }] } }))).status).toBe("rate_limited");
    expect((await run(reply(400, { error: { errors: [{ reason: "badRequest" }], details: [{ reason: "API_KEY_INVALID" }] } }))).status).toBe("not_configured");
    expect((await run(reply(403, { error: { errors: [{ reason: "accessNotConfigured" }] } }))).status).toBe("not_configured");
    expect((await run(reply(400, { error: { errors: [{ reason: "invalidPageToken" }] } }))).status).toBe("unavailable");
    expect((await run(reply(503, {}))).status).toBe("unavailable");
    expect(
      (
        await run(async () => {
          throw new TypeError("offline");
        })
      ).status,
    ).toBe("unavailable");

    // A failed search is not remembered: the next try asks YouTube again.
    const cache = createYouTubeCache();
    await run(reply(403, { error: { errors: [{ reason: "quotaExceeded" }] } }), cache);
    const fetchImpl = network();
    expect((await run(fetchImpl, cache)).status).toBe("ok");
  });
});

describe("fetchVideoDetails", () => {
  it("asks only for well-formed ids and never for more than 50", async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => json({ items: [] }));
    await fetchVideoDetails("k", ["bad", ...Array.from({ length: 60 }, (_, index) => `${String(index).padStart(11, "x")}`)], fetchImpl);
    const ids = new URL(fetchImpl.mock.calls[0]![0]).searchParams.get("id")!.split(",");
    expect(ids).toHaveLength(50);
    expect(ids).not.toContain("bad");
    const none = vi.fn<FetchLike>();
    expect((await fetchVideoDetails("k", ["bad"], none)).size).toBe(0);
    expect(none).not.toHaveBeenCalled();
  });
});

describe("fetchPopularMusic", () => {
  const chart = {
    items: [
      { id: "aaaaaaaaaaa", snippet: { title: "Hit &amp; Run", channelTitle: "Chan" }, contentDetails: { duration: "PT2M30S" }, status: { embeddable: true } },
      { id: "bad", snippet: { title: "Broken" } },
    ],
  };

  it("reads YouTube's own most-popular Music chart for one region and keeps it for an hour", async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => json(chart));
    const cache = createPopularCache();
    const page = await fetchPopularMusic({ apiKey: "k", regionCode: "gb" }, { fetchImpl, cache, nowMs: 0 });
    const url = new URL(fetchImpl.mock.calls[0]![0]);
    expect(url.searchParams.get("chart")).toBe("mostPopular");
    expect(url.searchParams.get("videoCategoryId")).toBe("10");
    // A badly formed region falls back to US instead of being sent as typed.
    expect(url.searchParams.get("regionCode")).toBe("US");
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({ title: "Hit & Run", durationMs: 150_000, playback: "embed" });
    await fetchPopularMusic({ apiKey: "k", regionCode: "gb" }, { fetchImpl, cache, nowMs: 3_000_000 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("reports an unavailable chart plainly", async () => {
    const page = await fetchPopularMusic({ apiKey: "k", regionCode: "US" }, { fetchImpl: async () => json({ error: {} }, 404), cache: createPopularCache() });
    expect(page.status).toBe("unavailable");
  });
});
