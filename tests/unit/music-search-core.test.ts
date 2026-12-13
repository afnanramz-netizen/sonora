import { describe, expect, it } from "vitest";

import { MAX_QUERY_LENGTH, normalizeQuery, parseSearchRequest } from "@/lib/music/search/query";
import { createRateLimiter, createTtlCache } from "@/lib/music/search/rate-limit";
import { emptyPage } from "@/lib/music/search/types";
import {
  addRecent,
  matchRecent,
  MAX_RECENT,
  parseStored,
  removeRecent,
} from "@/features/music-search/recent-searches";
import {
  createSearchState,
  mergeResults,
  resultKey,
  searchKey,
  searchReducer,
  searchUrl,
  sourcesFor,
} from "@/features/music-search/search-state";
import type { ProviderSearchPage, TrackResult } from "@/lib/music/search/types";

const params = (query: string) => new URLSearchParams(query);

describe("normalizeQuery", () => {
  it("trims, collapses spaces and removes control characters", () => {
    expect(normalizeQuery("  daft   punk\u0000\n ")).toBe("daft punk");
    expect(normalizeQuery("\t\u007f")).toBe("");
  });
});

describe("parseSearchRequest", () => {
  it("accepts a normal request and fills the default type", () => {
    const result = parseSearchRequest(params("source=spotify&q=%20hello%20%20world"));
    expect(result).toEqual({ ok: true, request: { source: "spotify", type: "track", q: "hello world" } });
  });

  it("refuses an empty, one-character, or very long query", () => {
    expect(parseSearchRequest(params("source=spotify&q=")).ok).toBe(false);
    expect(parseSearchRequest(params("source=spotify&q=a")).ok).toBe(false);
    expect(parseSearchRequest(params(`source=spotify&q=${"x".repeat(MAX_QUERY_LENGTH + 1)}`)).ok).toBe(false);
  });

  it("refuses an unknown source or type", () => {
    expect(parseSearchRequest(params("source=deezer&q=hello")).ok).toBe(false);
    expect(parseSearchRequest(params("source=youtube&type=podcast&q=hello")).ok).toBe(false);
    expect(parseSearchRequest(params("q=hello")).ok).toBe(false);
  });

  it("accepts only each provider's own kind of paging marker", () => {
    expect(parseSearchRequest(params("source=spotify&q=hello&cursor=20")).ok).toBe(true);
    expect(parseSearchRequest(params("source=spotify&q=hello&cursor=abc")).ok).toBe(false);
    expect(parseSearchRequest(params("source=spotify&q=hello&cursor=../../x")).ok).toBe(false);
    expect(parseSearchRequest(params("source=youtube&q=hello&cursor=CAoQAA")).ok).toBe(true);
    expect(parseSearchRequest(params("source=youtube&q=hello&cursor=a%20b%26c")).ok).toBe(false);
    expect(parseSearchRequest(params("source=sonora&q=hello&cursor=1")).ok).toBe(false);
  });
});

describe("createRateLimiter", () => {
  it("allows up to the limit, then says how long to wait", () => {
    const limiter = createRateLimiter({ windowMs: 60_000, max: 2 });
    expect(limiter.take("a", 0)).toEqual({ allowed: true });
    expect(limiter.take("a", 1000)).toEqual({ allowed: true });
    expect(limiter.take("a", 2000)).toEqual({ allowed: false, retryAfterSec: 58 });
  });

  it("counts each member separately and forgets old hits", () => {
    const limiter = createRateLimiter({ windowMs: 1000, max: 1 });
    expect(limiter.take("a", 0).allowed).toBe(true);
    expect(limiter.take("b", 0).allowed).toBe(true);
    expect(limiter.take("a", 500).allowed).toBe(false);
    expect(limiter.take("a", 1500).allowed).toBe(true);
  });

  it("does not grow without limit", () => {
    const limiter = createRateLimiter({ windowMs: 1000, max: 1, maxKeys: 3 });
    for (let index = 0; index < 10; index += 1) limiter.take(`k${index}`, 0);
    // The oldest keys were dropped, so an early key is allowed again.
    expect(limiter.take("k0", 10).allowed).toBe(true);
  });
});

describe("createTtlCache", () => {
  it("returns a value until it expires, and holds a limited number", () => {
    const cache = createTtlCache<string>({ ttlMs: 1000, maxEntries: 2 });
    cache.set("a", "A", 0);
    expect(cache.get("a", 999)).toBe("A");
    expect(cache.get("a", 1000)).toBeUndefined();
    cache.set("x", "X", 0);
    cache.set("y", "Y", 0);
    cache.set("z", "Z", 0);
    expect(cache.get("x", 1)).toBeUndefined();
    expect(cache.get("z", 1)).toBe("Z");
  });
});

describe("recent searches", () => {
  it("puts the newest first, ignores case duplicates and short text, and keeps a limited number", () => {
    let list: string[] = [];
    list = addRecent(list, "daft punk");
    list = addRecent(list, "Radiohead");
    list = addRecent(list, "DAFT PUNK");
    expect(list).toEqual(["DAFT PUNK", "Radiohead"]);
    expect(addRecent(list, "a")).toEqual(list);
    for (let index = 0; index < 20; index += 1) list = addRecent(list, `query ${index}`);
    expect(list).toHaveLength(MAX_RECENT);
    expect(list[0]).toBe("query 19");
  });

  it("removes one entry and suggests by prefix", () => {
    const list = ["Daft Punk", "Radiohead", "Daft Hands"];
    expect(removeRecent(list, "radiohead")).toEqual(["Daft Punk", "Daft Hands"]);
    expect(matchRecent(list, "daft")).toEqual(["Daft Punk", "Daft Hands"]);
    expect(matchRecent(list, "")).toEqual(list);
    expect(matchRecent(list, "Daft Punk")).toEqual([]);
  });

  it("reads stored text without trusting it", () => {
    expect(parseStored(null)).toEqual([]);
    expect(parseStored("not json")).toEqual([]);
    expect(parseStored('{"a":1}')).toEqual([]);
    expect(parseStored(JSON.stringify(["ok query", 5, "x", null, "y".repeat(500)]))).toEqual(["ok query"]);
  });
});

function track(provider: "spotify" | "youtube", id: string): TrackResult {
  return {
    kind: "track",
    provider,
    providerId: id,
    title: `Title ${id}`,
    subtitle: null,
    artworkUrl: null,
    externalUrl: null,
    artists: [],
    album: null,
    durationMs: null,
    explicit: false,
    playback: provider === "spotify" ? "spotify_individual" : "embed",
    providerMeta:
      provider === "spotify"
        ? { provider: "spotify", uri: `spotify:track:${id}`, artistIds: [], albumId: null }
        : { provider: "youtube", channelId: null, channelTitle: null, publishedAt: null, topicChannel: false, embeddable: true },
  };
}

const page = (items: TrackResult[], nextCursor: string | null = null): ProviderSearchPage => ({
  source: "spotify",
  type: "track",
  status: "ok",
  items,
  nextCursor,
  message: null,
  retryAfterSec: null,
});

describe("search state", () => {
  const key = searchKey("hello", "track");

  it("merges pages without duplicates, and keeps a provider's items apart from another's", () => {
    const merged = mergeResults([track("spotify", "a"), track("spotify", "b")], [track("spotify", "b"), track("spotify", "c")]);
    expect(merged.map((item) => item.providerId)).toEqual(["a", "b", "c"]);
    // The same id from two providers is two different results.
    expect(resultKey(track("spotify", "a"))).not.toBe(resultKey(track("youtube", "a")));
  });

  it("goes loading -> loaded, then appends the next page", () => {
    let state = searchReducer(createSearchState(key), { type: "loading", key, source: "spotify" });
    expect(state.sections.spotify.phase).toBe("loading");
    state = searchReducer(state, { type: "loaded", key, source: "spotify", page: page([track("spotify", "a")], "10"), append: false });
    expect(state.sections.spotify).toMatchObject({ phase: "ready", nextCursor: "10" });
    state = searchReducer(state, { type: "moreLoading", key, source: "spotify" });
    expect(state.sections.spotify.loadingMore).toBe(true);
    state = searchReducer(state, {
      type: "loaded",
      key,
      source: "spotify",
      page: page([track("spotify", "a"), track("spotify", "b")]),
      append: true,
    });
    expect(state.sections.spotify.items.map((item) => item.providerId)).toEqual(["a", "b"]);
    expect(state.sections.spotify).toMatchObject({ loadingMore: false, nextCursor: null });
  });

  it("starts clean for a new search and ignores a late answer for an old one", () => {
    const old = searchKey("old", "track");
    let state = searchReducer(createSearchState(old), { type: "loading", key: old, source: "spotify" });
    state = searchReducer(state, { type: "loading", key, source: "youtube" });
    expect(state.key).toBe(key);
    expect(state.sections.spotify.phase).toBe("idle");
    const late = searchReducer(state, { type: "loaded", key: old, source: "spotify", page: page([track("spotify", "a")]), append: false });
    expect(late).toBe(state);
  });

  it("keeps results on screen when loading more fails, and shows a failure when the first page fails", () => {
    let state = searchReducer(createSearchState(key), { type: "loading", key, source: "spotify" });
    state = searchReducer(state, { type: "loaded", key, source: "spotify", page: page([track("spotify", "a")], "10"), append: false });
    const afterMore = searchReducer(state, { type: "failed", key, source: "spotify", message: "No network", append: true });
    expect(afterMore.sections.spotify.items).toHaveLength(1);
    expect(afterMore.sections.spotify.failure).toBe("No network");
    const first = searchReducer(createSearchState(key), { type: "failed", key, source: "youtube", message: "No network", append: false });
    expect(first.sections.youtube).toMatchObject({ phase: "ready", failure: "No network", items: [] });
  });

  it("drops the paging marker of a page that is not ok", () => {
    let state = searchReducer(createSearchState(key), { type: "loading", key, source: "spotify" });
    state = searchReducer(state, {
      type: "loaded",
      key,
      source: "spotify",
      page: emptyPage("spotify", "track", "not_connected", "Connect Spotify."),
      append: false,
    });
    expect(state.sections.spotify).toMatchObject({ phase: "ready", nextCursor: null, items: [] });
  });

  it("knows which sources a filter shows and builds the request address", () => {
    expect(sourcesFor("all")).toEqual(["spotify", "youtube", "sonora"]);
    expect(sourcesFor("youtube")).toEqual(["youtube"]);
    expect(searchUrl({ source: "spotify", type: "album", q: "a&b=c" })).toBe("/api/v1/music/search?source=spotify&type=album&q=a%26b%3Dc");
    expect(searchUrl({ source: "youtube", type: "track", q: "x y", cursor: "TOKEN" })).toContain("cursor=TOKEN");
  });
});
