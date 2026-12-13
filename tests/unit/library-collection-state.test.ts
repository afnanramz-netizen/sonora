import { describe, expect, it } from "vitest";

import {
  adjustCursor,
  appendEntries,
  collectionKey,
  collectionReducer,
  createCollectionState,
  describeAdded,
  matchesTrackText,
  moveEntry,
  unresolvedStatuses,
  type CollectionEntry,
} from "@/features/library/collection-state";
import type { ResolvedTrack } from "@/lib/music/library/types";
import type { TrackResult } from "@/lib/music/search/types";

const SP = "4uLU6hMCjMI75M1A2tKUQC";
const SP2 = "7ouMYWpwJ422jRcDASZB7P";
const YT = "dQw4w9WgXcQ";
const NOW = Date.parse("2026-12-13T12:00:00Z");

const entry = (provider: "spotify" | "youtube", providerId: string, at = "2026-12-01T00:00:00Z"): CollectionEntry => ({ provider, providerId, at });

function track(title: string, artists: string[], album: string | null = null): TrackResult {
  return {
    kind: "track",
    provider: "spotify",
    providerId: SP,
    title,
    subtitle: artists.join(", "),
    artworkUrl: null,
    externalUrl: null,
    artists,
    album,
    durationMs: null,
    explicit: false,
    playback: "spotify_individual",
    providerMeta: { provider: "spotify", uri: `spotify:track:${SP}`, artistIds: [], albumId: null },
  };
}

const resolved = (provider: "spotify" | "youtube", providerId: string, status: ResolvedTrack["status"], t: TrackResult | null = null): ResolvedTrack => ({
  provider,
  providerId,
  status,
  track: t,
  message: status === "ok" ? null : "Not available",
  retryAfterSec: null,
});

describe("collection state", () => {
  const key = collectionKey("liked", null, "newest");

  it("builds a different key for every list, so answers can never cross over", () => {
    expect(collectionKey("liked", null, "newest")).not.toBe(collectionKey("liked", "spotify", "newest"));
    expect(collectionKey("liked", null, "newest")).not.toBe(collectionKey("liked", null, "oldest"));
    expect(collectionKey("liked", null, "newest")).not.toBe(collectionKey("recent", null, "newest"));
    // Sort order does not apply to recently played.
    expect(collectionKey("recent", null, "newest")).toBe(collectionKey("recent", null, "oldest"));
  });

  it("goes loading -> loaded -> details resolved, then appends the next page without repeats", () => {
    let state = collectionReducer(createCollectionState(key), { type: "loading", key });
    state = collectionReducer(state, { type: "loaded", key, entries: [entry("spotify", SP), entry("youtube", YT)], nextCursor: "20", total: 3, append: false, nowMs: NOW });
    expect(state).toMatchObject({ phase: "ready", total: 3, nextCursor: "20", resolving: true });

    state = collectionReducer(state, { type: "resolved", key, results: [resolved("spotify", SP, "ok", track("A", ["X"]))] });
    expect(state.resolving).toBe(false);
    expect(Object.keys(state.resolved)).toEqual([`spotify:${SP}`]);

    state = collectionReducer(state, { type: "moreLoading", key });
    expect(state.loadingMore).toBe(true);
    // The list shifted between pages: YT shows up again. It is listed once.
    state = collectionReducer(state, { type: "loaded", key, entries: [entry("youtube", YT), entry("spotify", SP2)], nextCursor: null, total: 3, append: true, nowMs: NOW });
    expect(state.entries.map((e) => e.providerId)).toEqual([SP, YT, SP2]);
    expect(state).toMatchObject({ loadingMore: false, nextCursor: null });
  });

  it("remembers when the page arrived, so \"Liked 3 days ago\" never needs the clock while rendering", () => {
    let state = createCollectionState(key);
    expect(state.loadedAtMs).toBe(0);
    state = collectionReducer(state, { type: "loaded", key, entries: [entry("spotify", SP)], nextCursor: null, total: 1, append: false, nowMs: NOW });
    expect(state.loadedAtMs).toBe(NOW);
    state = collectionReducer(state, { type: "loaded", key, entries: [], nextCursor: null, total: 1, append: true, nowMs: NOW + 5000 });
    expect(state.loadedAtMs).toBe(NOW + 5000);
  });

  it("ignores an answer for a list the member has already left", () => {
    const other = collectionKey("liked", "spotify", "newest");
    const state = createCollectionState(key);
    const late = collectionReducer(state, { type: "loaded", key: other, entries: [entry("spotify", SP)], nextCursor: null, total: 1, append: false, nowMs: NOW });
    expect(late).toBe(state);
    const lateDetails = collectionReducer(state, { type: "resolved", key: other, results: [resolved("spotify", SP, "ok")] });
    expect(lateDetails).toBe(state);
  });

  it("starts completely clean when the list changes", () => {
    let state = collectionReducer(createCollectionState(key), { type: "loaded", key, entries: [entry("spotify", SP)], nextCursor: null, total: 1, append: false, nowMs: NOW });
    const next = collectionKey("liked", "youtube", "newest");
    state = collectionReducer(state, { type: "loading", key: next });
    expect(state).toEqual(createCollectionState(next));
  });

  it("keeps the songs on screen when loading more fails, and shows a failure when the first page fails", () => {
    let state = collectionReducer(createCollectionState(key), { type: "loaded", key, entries: [entry("spotify", SP)], nextCursor: "20", total: 30, append: false, nowMs: NOW });
    const afterMore = collectionReducer(state, { type: "failed", key, message: "No network", append: true });
    expect(afterMore).toMatchObject({ phase: "ready", failure: "No network", loadingMore: false });
    expect(afterMore.entries).toHaveLength(1);

    state = collectionReducer(createCollectionState(key), { type: "failed", key, message: "Not set up", append: false, storageMissing: true });
    expect(state).toMatchObject({ phase: "failed", failure: "Not set up", storageMissing: true, entries: [] });
  });

  it("clears an old failure when a page loads", () => {
    let state = collectionReducer(createCollectionState(key), { type: "loaded", key, entries: [entry("spotify", SP)], nextCursor: "20", total: 30, append: false, nowMs: NOW });
    state = collectionReducer(state, { type: "failed", key, message: "No network", append: true });
    state = collectionReducer(state, { type: "moreLoading", key });
    expect(state.failure).toBeNull();
  });

  it("does not add the same song twice", () => {
    expect(appendEntries([entry("spotify", SP)], [entry("spotify", SP), entry("youtube", YT)]).map((e) => e.providerId)).toEqual([SP, YT]);
  });

  it("lists which problems stopped details from showing", () => {
    let state = collectionReducer(createCollectionState(key), {
      type: "loaded",
      key,
      entries: [entry("spotify", SP), entry("spotify", SP2), entry("youtube", YT)],
      nextCursor: null,
      total: 3,
      append: false,
      nowMs: NOW,
    });
    state = collectionReducer(state, {
      type: "resolved",
      key,
      results: [resolved("spotify", SP, "not_connected"), resolved("spotify", SP2, "ok", track("A", [])), resolved("youtube", YT, "not_found")],
    });
    expect([...unresolvedStatuses(state)].sort()).toEqual(["not_connected", "not_found"]);
  });
});

describe("filtering your own songs", () => {
  it("matches title, artist or album, ignoring case and spaces at the ends", () => {
    const result = resolved("spotify", SP, "ok", track("Get Lucky", ["Daft Punk", "Pharrell"], "Random Access Memories"));
    expect(matchesTrackText(result, "lucky")).toBe(true);
    expect(matchesTrackText(result, "  DAFT ")).toBe(true);
    expect(matchesTrackText(result, "random access")).toBe(true);
    expect(matchesTrackText(result, "beatles")).toBe(false);
  });

  it("shows everything for an empty filter, and hides songs whose details are unknown while filtering", () => {
    expect(matchesTrackText(undefined, "")).toBe(true);
    expect(matchesTrackText(undefined, "x")).toBe(false);
    expect(matchesTrackText(resolved("spotify", SP, "not_connected"), "x")).toBe(false);
    expect(matchesTrackText(resolved("spotify", SP, "not_connected"), "   ")).toBe(true);
  });
});

describe("describeAdded", () => {
  const now = Date.parse("2026-12-13T12:00:00Z");
  it("uses plain words for recent times and a date for old ones", () => {
    expect(describeAdded("2026-12-13T01:00:00Z", now, "Liked")).toBe("Liked today");
    expect(describeAdded("2026-12-12T01:00:00Z", now, "Played")).toBe("Played yesterday");
    expect(describeAdded("2026-12-08T12:00:00Z", now, "Liked")).toBe("Liked 5 days ago");
    expect(describeAdded("2026-01-02T12:00:00Z", now, "Liked")).toBe("Liked 2 Jan 2026");
    expect(describeAdded("not a date", now, "Liked")).toBe("");
    // A clock a little ahead of the server never says "-1 days".
    expect(describeAdded("2026-12-13T13:00:00Z", now, "Liked")).toBe("Liked today");
  });
});

describe("playlist lists", () => {
  const TRACK_A = "11111111-1111-4111-8111-111111111111";
  const key = collectionKey("playlist", null, "newest", "3f1c7f5e-2b1a-4c1e-9d3a-0a6f5b2c8d11");
  const A = { ...entry("spotify", SP), trackId: TRACK_A };
  const B = { ...entry("youtube", YT), trackId: "22222222-2222-4222-8222-222222222222" };
  const C = { ...entry("spotify", SP2), trackId: "33333333-3333-4333-8333-333333333333" };
  const ka = "spotify:" + SP;
  const kb = "youtube:" + YT;
  const kc = "spotify:" + SP2;

  const loaded = (entries: CollectionEntry[], nextCursor: string | null = null, total = entries.length) =>
    collectionReducer(createCollectionState(key), { type: "loaded", key, entries, nextCursor, total, append: false, nowMs: NOW });

  it("has a key per playlist, so one playlist's answer never lands in another", () => {
    expect(key).toBe("playlist|3f1c7f5e-2b1a-4c1e-9d3a-0a6f5b2c8d11");
    expect(collectionKey("playlist", null, "newest", "other")).not.toBe(key);
    const state = loaded([A]);
    const stale = collectionReducer(state, { type: "removed", key: "playlist|other", trackKey: ka });
    expect(stale).toBe(state);
  });

  it("keeps each song's place id, so it can be moved and removed", () => {
    expect(loaded([A, B]).entries.map((e) => e.trackId)).toEqual([A.trackId, B.trackId]);
  });

  it("moveEntry follows the database rule: down goes after the target, up goes before it", () => {
    const order = (list: CollectionEntry[]) => list.map((e) => e.providerId);
    expect(order(moveEntry([A, B, C], ka, kc))).toEqual([YT, SP2, SP]); // A to C's place
    expect(order(moveEntry([A, B, C], kc, ka))).toEqual([SP2, SP, YT]); // C to A's place
    expect(order(moveEntry([A, B, C], kb, kb))).toEqual([SP, YT, SP2]);
    expect(order(moveEntry([A, B, C], ka, "youtube:zzzzzzzzzzz"))).toEqual([SP, YT, SP2]);
    expect(order(moveEntry([A, B, C], "spotify:" + "x".repeat(22), kb))).toEqual([SP, YT, SP2]);
  });

  it("does not change the list it was given", () => {
    const original = [A, B, C];
    moveEntry(original, ka, kc);
    expect(original).toEqual([A, B, C]);
  });

  it("a removed song leaves at once, the total drops, and the next page starts one place earlier", () => {
    const state = collectionReducer(loaded([A, B, C], "20", 45), { type: "removed", key, trackKey: kb });
    expect(state.entries.map((e) => e.providerId)).toEqual([SP, SP2]);
    expect(state.total).toBe(44);
    expect(state.nextCursor).toBe("19");
  });

  it("removing a song that is not there changes nothing", () => {
    const state = loaded([A, B], "20", 45);
    expect(collectionReducer(state, { type: "removed", key, trackKey: kc })).toBe(state);
  });

  it("a moved song takes its new place, with the total and cursor unchanged", () => {
    const state = collectionReducer(loaded([A, B, C], "20", 45), { type: "moved", key, trackKey: kc, targetKey: ka });
    expect(state.entries.map((e) => e.providerId)).toEqual([SP2, SP, YT]);
    expect(state.total).toBe(45);
    expect(state.nextCursor).toBe("20");
  });

  it("puts the old list back when the server refuses a change", () => {
    const before = loaded([A, B, C], "20", 45);
    const changed = collectionReducer(before, { type: "removed", key, trackKey: ka });
    const restored = collectionReducer(changed, { type: "entriesReplaced", key, entries: before.entries, total: before.total, nextCursor: before.nextCursor });
    expect(restored.entries).toEqual(before.entries);
    expect(restored.total).toBe(45);
    expect(restored.nextCursor).toBe("20");
  });
});

describe("adjustCursor", () => {
  it("moves the next page earlier by the songs taken out above it", () => {
    expect(adjustCursor("20", 0)).toBe("20");
    expect(adjustCursor("20", 1)).toBe("19");
    expect(adjustCursor("20", 3)).toBe("17");
  });

  it("never goes below the start, and leaves 'no more pages' and odd values alone", () => {
    expect(adjustCursor("2", 5)).toBe("0");
    expect(adjustCursor(null, 3)).toBeNull();
    expect(adjustCursor("abc", 3)).toBe("abc");
    expect(adjustCursor("20", -4)).toBe("20");
  });
});
