import { describe, expect, it } from "vitest";

import { albumsReducer, createAlbumsState, createReadState, groupAlbums, readReducer, type CatalogReadBody } from "@/features/catalog/read-state";
import {
  catalogCollectionKey,
  catalogCollectionReducer,
  createCatalogCollectionState,
  matchesCatalogText,
  unresolvedCatalogStatuses,
} from "@/features/catalog/collection-state";
import { CATALOG_STORAGE_MISSING_MESSAGE, catalogFailure, toCatalogEntries } from "@/lib/library/catalog-failure";
import { adjustOffsetCursor, appendUnique, formatReleaseDate, totalLength } from "@/lib/library/catalog-list";
import {
  catalogKey,
  isCatalogKind,
  isValidCatalogId,
  parseCatalogIds,
  setAlbumSavedSchema,
  setArtistFollowedSchema,
  spotifyCatalogUrl,
} from "@/lib/library/catalog-ref";
import type { ResolvedCatalogItem } from "@/lib/music/catalog/types";
import type { AlbumResult, ArtistResult } from "@/lib/music/search/types";

const ID = (c: string) => c.repeat(22);

const album = (id: string, extra: Partial<AlbumResult> = {}): AlbumResult => ({
  kind: "album",
  provider: "spotify",
  providerId: id,
  title: `Album ${id.slice(0, 2)}`,
  subtitle: null,
  artworkUrl: null,
  externalUrl: null,
  artists: ["The Artist"],
  releaseDate: "2001-05-02",
  totalTracks: 10,
  providerMeta: { provider: "spotify", uri: `spotify:album:${id}`, artistIds: [], albumId: id },
  ...extra,
});

const artist = (id: string): ArtistResult => ({
  kind: "artist",
  provider: "spotify",
  providerId: id,
  title: "The Artist",
  subtitle: null,
  artworkUrl: null,
  externalUrl: null,
  genres: [],
  providerMeta: { provider: "spotify", uri: `spotify:artist:${id}`, artistIds: [id], albumId: null },
});

describe("catalog ids", () => {
  it("accepts exactly a 22-character Spotify id", () => {
    expect(isValidCatalogId(ID("a"))).toBe(true);
    expect(isValidCatalogId("4uLU6hMCjMI75M1A2tKUQC")).toBe(true);
    for (const bad of ["", "short", ID("a") + "a", "../../me/playlists/abc", "4uLU6hMCjMI75M1A2tKU!!", `${ID("a")}\n`, 22, null, undefined]) {
      expect(isValidCatalogId(bad)).toBe(false);
    }
  });

  it("knows the two kinds and builds Spotify addresses only from checked ids", () => {
    expect(isCatalogKind("album")).toBe(true);
    expect(isCatalogKind("artist")).toBe(true);
    expect(isCatalogKind("track")).toBe(false);
    expect(spotifyCatalogUrl("album", ID("a"))).toBe(`https://open.spotify.com/album/${ID("a")}`);
    expect(catalogKey("artist", ID("a"))).toBe(`artist:${ID("a")}`);
  });

  it("parses a list of ids, dropping repeats and refusing anything malformed", () => {
    expect(parseCatalogIds("")).toEqual([]);
    expect(parseCatalogIds(`${ID("a")},${ID("b")},${ID("a")}`)).toEqual([ID("a"), ID("b")]);
    expect(parseCatalogIds(`${ID("a")}, ${ID("b")}`)).toEqual([ID("a"), ID("b")]);
    expect(parseCatalogIds(`${ID("a")},nope`)).toBeNull();
    expect(parseCatalogIds(`${ID("a")},,${ID("b")}`)).toBeNull();
    expect(parseCatalogIds(`youtube:${ID("a")}`)).toBeNull();
  });

  it("refuses more ids than allowed", () => {
    const many = Array.from({ length: 21 }, (_, index) => ID(String.fromCharCode(65 + index))).join(",");
    expect(parseCatalogIds(many, 20)).toBeNull();
    expect(parseCatalogIds(many, 21)).toHaveLength(21);
  });

  it("checks Server Action input again, strictly", () => {
    expect(setAlbumSavedSchema.safeParse({ albumId: ID("a"), saved: true }).success).toBe(true);
    expect(setAlbumSavedSchema.safeParse({ albumId: "bad", saved: true }).success).toBe(false);
    expect(setAlbumSavedSchema.safeParse({ albumId: ID("a"), saved: true, userId: "someone" }).success).toBe(false);
    expect(setAlbumSavedSchema.safeParse({ albumId: ID("a"), saved: "yes" }).success).toBe(false);
    expect(setArtistFollowedSchema.safeParse({ artistId: ID("a"), followed: false }).success).toBe(true);
    expect(setArtistFollowedSchema.safeParse({ artistId: "<script>", followed: true }).success).toBe(false);
  });
});

describe("catalog failures and stored rows", () => {
  it("explains a missing table as the database update, naming migration 5", () => {
    for (const error of [{ code: "42P01" }, { code: "PGRST205" }, { message: "not in the schema cache" }]) {
      const failure = catalogFailure(error, "album");
      expect(failure.error.code).toBe("unavailable");
      expect(failure.error.message).toBe(CATALOG_STORAGE_MISSING_MESSAGE);
    }
    expect(CATALOG_STORAGE_MISSING_MESSAGE).toContain("migration 5");
  });

  it("explains the 2000 limits for each kind", () => {
    const albums = catalogFailure({ message: "too_many_saved_albums" }, "album");
    expect(albums.error.code).toBe("conflict");
    expect(albums.error.message).toContain("2,000 saved albums");
    const artists = catalogFailure({ message: "too_many_followed_artists" }, "artist");
    expect(artists.error.message).toContain("2,000 followed artists");
  });

  it("keeps the usual wording for permission and sign-in problems", () => {
    expect(catalogFailure({ code: "42501" }, "album").error.code).toBe("forbidden");
    expect(catalogFailure({ code: "28000" }, "artist").error.code).toBe("unauthenticated");
    expect(catalogFailure({ code: "XX000" }, "artist").error.message).toContain("artists");
  });

  it("skips stored rows that do not look right", () => {
    const rows = [
      { provider: "spotify", provider_album_id: ID("a"), created_at: "2026-12-13T10:00:00Z" },
      { provider: "spotify", provider_album_id: "short", created_at: "x" },
      { provider: "youtube", provider_album_id: ID("b"), created_at: "x" },
      { provider: "spotify", provider_artist_id: ID("c"), created_at: "x" },
    ];
    expect(toCatalogEntries(rows, "album")).toEqual([{ providerId: ID("a"), at: "2026-12-13T10:00:00Z" }]);
    expect(toCatalogEntries(rows, "artist").map((entry) => entry.providerId)).toEqual([ID("c")]);
  });
});

describe("list helpers", () => {
  it("adds only what is new, keeping the order", () => {
    expect(appendUnique([1, 2, 3], [3, 4, 2, 5], (n) => String(n))).toEqual([1, 2, 3, 4, 5]);
  });

  it("moves the next-page cursor up by the number of items removed", () => {
    expect(adjustOffsetCursor("20", 3)).toBe("17");
    expect(adjustOffsetCursor("2", 5)).toBe("0");
    expect(adjustOffsetCursor(null, 3)).toBeNull();
    expect(adjustOffsetCursor("20", -4)).toBe("20");
    expect(adjustOffsetCursor("abc", 1)).toBe("abc");
  });

  it("writes Spotify's release dates as they are, never guessing", () => {
    expect(formatReleaseDate("2001-05-02")).toBe("2 May 2001");
    expect(formatReleaseDate("2001-05")).toBe("May 2001");
    expect(formatReleaseDate("2001")).toBe("2001");
    expect(formatReleaseDate("2001-13-01")).toBe("2001-13-01");
    expect(formatReleaseDate("2001-05-99")).toBe("2001-05-99");
    expect(formatReleaseDate("sometime")).toBe("sometime");
    expect(formatReleaseDate(null)).toBeNull();
    expect(formatReleaseDate("")).toBeNull();
  });

  it("adds up song lengths only when every length is known", () => {
    expect(totalLength([180_000, 240_000])).toBe("7 min");
    expect(totalLength([3_600_000, 1_800_000])).toBe("1 hr 30 min");
    expect(totalLength([3_600_000])).toBe("1 hr");
    expect(totalLength([10_000])).toBe("under 1 min");
    expect(totalLength([180_000, null])).toBeNull();
    expect(totalLength([])).toBeNull();
  });
});

describe("artist / album page state", () => {
  const body = <T,>(data: T | null, status: CatalogReadBody<T>["status"] = "ok"): CatalogReadBody<T> => ({
    status,
    message: status === "ok" ? null : "A plain sentence.",
    retryAfterSec: null,
    data,
  });

  it("shows the answer for the page the member is on", () => {
    const start = createReadState<{ n: number }>("/a");
    const done = readReducer(start, { type: "loaded", key: "/a", body: body({ n: 1 }) });
    expect(done).toMatchObject({ phase: "ready", status: "ok", data: { n: 1 } });
  });

  it("ignores an answer for a page the member has already left", () => {
    const start = createReadState<{ n: number }>("/b");
    expect(readReducer(start, { type: "loaded", key: "/a", body: body({ n: 1 }) })).toBe(start);
    expect(readReducer(start, { type: "failed", key: "/a", message: "x" })).toBe(start);
  });

  it("keeps no data when Spotify did not give any, and says why", () => {
    const start = createReadState<{ n: number }>("/a");
    const done = readReducer(start, { type: "loaded", key: "/a", body: body<{ n: number }>(null, "reconnect") });
    expect(done).toMatchObject({ phase: "ready", status: "reconnect", data: null, message: "A plain sentence." });
    expect(readReducer(start, { type: "failed", key: "/a", message: "Offline" })).toMatchObject({ phase: "failed", message: "Offline", data: null });
  });

  it("loads an artist's albums 10 at a time and keeps them when 'show more' fails", () => {
    const first = albumsReducer(createAlbumsState("k"), {
      type: "loaded",
      key: "k",
      append: false,
      body: body({ items: [album(ID("a")), album(ID("b"))], nextCursor: "10" }),
    });
    expect(first).toMatchObject({ phase: "ready", status: "ok", nextCursor: "10" });
    expect(first.items.map((item) => item.providerId)).toEqual([ID("a"), ID("b")]);

    const more = albumsReducer(albumsReducer(first, { type: "moreLoading", key: "k" }), {
      type: "loaded",
      key: "k",
      append: true,
      body: body({ items: [album(ID("b")), album(ID("c"))], nextCursor: null }),
    });
    expect(more.items.map((item) => item.providerId)).toEqual([ID("a"), ID("b"), ID("c")]);
    expect(more.nextCursor).toBeNull();
    expect(more.loadingMore).toBe(false);

    const failedMore = albumsReducer(first, { type: "failed", key: "k", append: true, message: "Slow down." });
    expect(failedMore.items).toHaveLength(2);
    expect(failedMore).toMatchObject({ phase: "ready", message: "Slow down.", loadingMore: false });

    const refused = albumsReducer(first, { type: "loaded", key: "k", append: true, body: body<{ items: AlbumResult[]; nextCursor: string | null }>(null, "rate_limited") });
    expect(refused.items).toHaveLength(2);
    expect(refused.status).toBe("ok");
  });

  it("shows nothing for a first page that failed", () => {
    const failed = albumsReducer(createAlbumsState("k"), { type: "failed", key: "k", append: false, message: "Offline" });
    expect(failed).toMatchObject({ phase: "failed", items: [], message: "Offline" });
    const refused = albumsReducer(createAlbumsState("k"), {
      type: "loaded",
      key: "k",
      append: false,
      body: body<{ items: AlbumResult[]; nextCursor: string | null }>(null, "not_allowed"),
    });
    expect(refused).toMatchObject({ phase: "ready", status: "not_allowed", items: [] });
  });

  it("groups albums and singles/EPs, putting anything unlabelled with the albums", () => {
    const groups = groupAlbums([
      album(ID("a"), { albumType: "album" }),
      album(ID("b"), { albumType: "single" }),
      album(ID("c")),
      album(ID("d"), { albumType: "compilation" }),
    ]);
    expect(groups.albums.map((item) => item.providerId)).toEqual([ID("a"), ID("c"), ID("d")]);
    expect(groups.singles.map((item) => item.providerId)).toEqual([ID("b")]);
  });
});

describe("saved albums / followed artists list state", () => {
  const entry = (id: string) => ({ providerId: id, at: "2026-12-13T10:00:00Z" });
  const resolvedOk = (item: AlbumResult | ArtistResult): ResolvedCatalogItem => ({ providerId: item.providerId, status: "ok", item, message: null, retryAfterSec: null });
  const key = catalogCollectionKey("album", "newest");

  it("names a list by kind and order, so the two never mix", () => {
    expect(catalogCollectionKey("album", "newest")).not.toBe(catalogCollectionKey("artist", "newest"));
    expect(catalogCollectionKey("album", "newest")).not.toBe(catalogCollectionKey("album", "oldest"));
  });

  it("shows the ids first, then fills in the details", () => {
    const loaded = catalogCollectionReducer(createCatalogCollectionState(key), {
      type: "loaded",
      key,
      entries: [entry(ID("a")), entry(ID("b"))],
      nextCursor: "20",
      total: 45,
      append: false,
      nowMs: 1000,
    });
    expect(loaded).toMatchObject({ phase: "ready", resolving: true, total: 45, nextCursor: "20", loadedAtMs: 1000 });

    const resolved = catalogCollectionReducer(loaded, { type: "resolved", key, results: [resolvedOk(album(ID("a")))] });
    expect(resolved.resolving).toBe(false);
    expect(resolved.resolved[ID("a")]?.status).toBe("ok");
  });

  it("appends the next page without repeating what is on screen", () => {
    const first = catalogCollectionReducer(createCatalogCollectionState(key), {
      type: "loaded",
      key,
      entries: [entry(ID("a")), entry(ID("b"))],
      nextCursor: "2",
      total: 4,
      append: false,
      nowMs: 1,
    });
    const second = catalogCollectionReducer(first, {
      type: "loaded",
      key,
      entries: [entry(ID("b")), entry(ID("c"))],
      nextCursor: null,
      total: 4,
      append: true,
      nowMs: 2,
    });
    expect(second.entries.map((item) => item.providerId)).toEqual([ID("a"), ID("b"), ID("c")]);
  });

  it("ignores an answer for a list the member has left", () => {
    const state = createCatalogCollectionState(catalogCollectionKey("artist", "newest"));
    expect(catalogCollectionReducer(state, { type: "loaded", key, entries: [entry(ID("a"))], nextCursor: null, total: 1, append: false, nowMs: 1 })).toBe(state);
  });

  it("keeps what is on screen when 'load more' fails, and flags a missing migration otherwise", () => {
    const first = catalogCollectionReducer(createCatalogCollectionState(key), {
      type: "loaded",
      key,
      entries: [entry(ID("a"))],
      nextCursor: "1",
      total: 2,
      append: false,
      nowMs: 1,
    });
    const more = catalogCollectionReducer(first, { type: "failed", key, append: true, message: "Slow down." });
    expect(more).toMatchObject({ phase: "ready", failure: "Slow down." });
    expect(more.entries).toHaveLength(1);

    const missing = catalogCollectionReducer(createCatalogCollectionState(key), { type: "failed", key, append: false, message: "Not set up", storageMissing: true });
    expect(missing).toMatchObject({ phase: "failed", storageMissing: true });
  });

  it("lists which problems stopped details from being read", () => {
    let state = catalogCollectionReducer(createCatalogCollectionState(key), {
      type: "loaded",
      key,
      entries: [entry(ID("a")), entry(ID("b")), entry(ID("c"))],
      nextCursor: null,
      total: 3,
      append: false,
      nowMs: 1,
    });
    state = catalogCollectionReducer(state, {
      type: "resolved",
      key,
      results: [
        resolvedOk(album(ID("a"))),
        { providerId: ID("b"), status: "reconnect", item: null, message: "Reconnect", retryAfterSec: null },
        { providerId: ID("c"), status: "not_found", item: null, message: "Gone", retryAfterSec: null },
      ],
    });
    expect([...unresolvedCatalogStatuses(state)].sort()).toEqual(["not_found", "reconnect"]);
  });

  it("filters by album name and artists, or by an artist's name, and never matches an unread item", () => {
    const record = resolvedOk(album(ID("a"), { title: "Kind of Blue", artists: ["Miles Davis", "John Coltrane"] }));
    expect(matchesCatalogText("album", record, "")).toBe(true);
    expect(matchesCatalogText("album", record, "kind of")).toBe(true);
    expect(matchesCatalogText("album", record, "coltrane")).toBe(true);
    expect(matchesCatalogText("album", record, "parker")).toBe(false);
    expect(matchesCatalogText("album", undefined, "blue")).toBe(false);
    expect(matchesCatalogText("album", undefined, "")).toBe(true);
    expect(matchesCatalogText("artist", resolvedOk(artist(ID("z"))), "the art")).toBe(true);
    // An artist is never matched against an album list, and the other way round.
    expect(matchesCatalogText("artist", record, "blue")).toBe(false);
  });
});
