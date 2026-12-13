import { describe, expect, it } from "vitest";

import {
  PLAYLIST_PAGE_SIZE,
  addLikedSchema,
  addTracksSchema,
  copyName,
  createPlaylistSchema,
  isUuid,
  moveTrackSchema,
  playlistRefSchema,
  removeTrackSchema,
  shareLikedSchema,
  updatePlaylistSchema,
} from "@/lib/playlists/schema";
import { parseLibraryTab } from "@/features/library/tabs";
import { describeTotalDuration, totalDurationMs } from "@/lib/playlists/duration";
import { PLAYLIST_STORAGE_MISSING_MESSAGE, playlistFailure, toDetail, toSummaries, toTrackEntries } from "@/lib/playlists/failure";

const ID = "3f1c7f5e-2b1a-4c1e-9d3a-0a6f5b2c8d11";
const OTHER = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
const SP = "4uLU6hMCjMI75M1A2tKUQC";
const YT = "dQw4w9WgXcQ";

describe("ids", () => {
  it("accepts a random UUID and nothing else", () => {
    expect(isUuid(ID)).toBe(true);
    expect(isUuid(ID.toUpperCase())).toBe(false); // callers lower-case first
    for (const value of ["", "123", "../../me", `${ID}x`, `${ID}\n`, null, undefined, 42]) expect(isUuid(value)).toBe(false);
  });

  it("lower-cases a playlist id in the schemas", () => {
    expect(playlistRefSchema.parse({ playlistId: ID.toUpperCase() })).toEqual({ playlistId: ID });
  });
});

describe("createPlaylistSchema", () => {
  it("tidies the name, makes the description optional, and defaults to private", () => {
    expect(createPlaylistSchema.parse({ name: "  Road   trip \n" })).toEqual({ name: "Road trip", description: null, visibility: "private" });
    expect(createPlaylistSchema.parse({ name: "A", description: "", visibility: "public" })).toEqual({
      name: "A",
      description: null,
      visibility: "public",
    });
    expect(createPlaylistSchema.parse({ name: "A", description: "  Songs   for the car " }).description).toBe("Songs for the car");
  });

  it("has the same limits as the database", () => {
    expect(createPlaylistSchema.safeParse({ name: "n".repeat(60) }).success).toBe(true);
    expect(createPlaylistSchema.safeParse({ name: "n".repeat(61) }).success).toBe(false);
    expect(createPlaylistSchema.safeParse({ name: "A", description: "d".repeat(280) }).success).toBe(true);
    expect(createPlaylistSchema.safeParse({ name: "A", description: "d".repeat(281) }).success).toBe(false);
  });

  it.each([["an empty name", ""], ["spaces only", "   \n\t "], ["a hidden control character", "Bad\u0007name"], ["a zero-width character", "Zero​width"]])(
    "refuses %s",
    (_label, name) => {
      expect(createPlaylistSchema.safeParse({ name }).success).toBe(false);
    },
  );

  it("says what is wrong in plain words", () => {
    const empty = createPlaylistSchema.safeParse({ name: " " });
    expect(!empty.success && empty.error.issues[0]?.message).toBe("Give the playlist a name.");
    const long = createPlaylistSchema.safeParse({ name: "x".repeat(70) });
    expect(!long.success && long.error.issues[0]?.message).toBe("Keep the name to 60 characters or fewer.");
  });

  it("refuses unknown visibilities and extra fields (so nothing sneaks in, such as an owner)", () => {
    expect(createPlaylistSchema.safeParse({ name: "A", visibility: "friends" }).success).toBe(false);
    expect(createPlaylistSchema.safeParse({ name: "A", owner_id: OTHER }).success).toBe(false);
    expect(createPlaylistSchema.safeParse({ name: "A", id: ID }).success).toBe(false);
  });
});

describe("updatePlaylistSchema", () => {
  it("needs the playlist, a name and a visibility, and clears an empty description", () => {
    expect(updatePlaylistSchema.parse({ playlistId: ID, name: " New ", description: "  ", visibility: "unlisted" })).toEqual({
      playlistId: ID,
      name: "New",
      description: null,
      visibility: "unlisted",
    });
    expect(updatePlaylistSchema.safeParse({ playlistId: ID, name: "New" }).success).toBe(false);
    expect(updatePlaylistSchema.safeParse({ playlistId: "nope", name: "New", visibility: "private" }).success).toBe(false);
    expect(updatePlaylistSchema.safeParse({ playlistId: ID, name: "New", visibility: "private", ownerId: OTHER }).success).toBe(false);
  });
});

describe("song schemas", () => {
  it("addTracksSchema takes 1 to 50 valid songs", () => {
    const ref = { provider: "spotify", providerId: SP };
    expect(addTracksSchema.safeParse({ playlistId: ID, refs: [ref] }).success).toBe(true);
    expect(addTracksSchema.safeParse({ playlistId: ID, refs: [] }).success).toBe(false);
    expect(addTracksSchema.safeParse({ playlistId: ID, refs: Array.from({ length: 51 }, () => ref) }).success).toBe(false);
    expect(addTracksSchema.safeParse({ playlistId: ID, refs: Array.from({ length: 50 }, () => ref) }).success).toBe(true);
    for (const bad of [
      { provider: "spotify", providerId: "short" },
      { provider: "youtube", providerId: SP },
      { provider: "sonora", providerId: ID },
      { provider: "spotify", providerId: `${SP}?x=1` },
    ]) {
      expect(addTracksSchema.safeParse({ playlistId: ID, refs: [bad] }).success).toBe(false);
    }
  });

  it("remove and move need real ids for the playlist and the songs in it", () => {
    expect(removeTrackSchema.safeParse({ playlistId: ID, trackId: OTHER }).success).toBe(true);
    expect(removeTrackSchema.safeParse({ playlistId: ID, trackId: "spotify:x" }).success).toBe(false);
    expect(moveTrackSchema.safeParse({ playlistId: ID, trackId: OTHER, targetId: ID }).success).toBe(true);
    expect(moveTrackSchema.safeParse({ playlistId: ID, trackId: OTHER }).success).toBe(false);
  });
});

describe("liked songs schemas", () => {
  it("addLikedSchema: any provider, or one, or none", () => {
    expect(addLikedSchema.parse({ playlistId: ID })).toEqual({ playlistId: ID, provider: null });
    expect(addLikedSchema.parse({ playlistId: ID, provider: "youtube" }).provider).toBe("youtube");
    expect(addLikedSchema.parse({ playlistId: ID, provider: null }).provider).toBeNull();
    expect(addLikedSchema.safeParse({ playlistId: ID, provider: "sonora" }).success).toBe(false);
  });

  it("shareLikedSchema only allows a link-only or public result", () => {
    expect(shareLikedSchema.parse({ name: " My likes ", visibility: "unlisted" })).toEqual({ name: "My likes", visibility: "unlisted", provider: null });
    expect(shareLikedSchema.safeParse({ name: "My likes", visibility: "public", provider: "spotify" }).success).toBe(true);
    // A "private share" shares nothing, so it is not offered.
    expect(shareLikedSchema.safeParse({ name: "My likes", visibility: "private" }).success).toBe(false);
    expect(shareLikedSchema.safeParse({ name: "", visibility: "public" }).success).toBe(false);
  });
});

describe("copyName", () => {
  it("prefixes the name and keeps it within the limit", () => {
    expect(copyName("Road trip")).toBe("Copy of Road trip");
    const long = copyName("x".repeat(60));
    expect(long.length).toBeLessThanOrEqual(60);
    expect(long.startsWith("Copy of x")).toBe(true);
    expect(copyName("  Spaced   out ")).toBe("Copy of Spaced out");
  });
});

describe("playlistFailure", () => {
  it("explains a missing migration, whichever way the database says it", () => {
    for (const error of [{ code: "42P01" }, { code: "PGRST205" }, { code: "PGRST202" }, { message: "Could not find it in the schema cache" }]) {
      const failure = playlistFailure(error);
      expect(failure.error.code).toBe("unavailable");
      expect(failure.error.message).toBe(PLAYLIST_STORAGE_MISSING_MESSAGE);
    }
    expect(PLAYLIST_STORAGE_MISSING_MESSAGE).toContain("migration 4");
  });

  it("turns the database's own refusals into plain sentences", () => {
    expect(playlistFailure({ message: "too_many_playlists" })).toMatchObject({ error: { code: "conflict", message: expect.stringContaining("100 playlists") } });
    expect(playlistFailure({ message: "too_many_playlist_tracks" })).toMatchObject({ error: { code: "conflict", message: expect.stringContaining("1,000 songs") } });
    expect(playlistFailure({ message: "playlist_not_found" })).toMatchObject({ error: { code: "not_found" } });
    expect(playlistFailure({ message: "playlist_track_not_found" })).toMatchObject({ error: { code: "not_found", message: "That song is no longer in the playlist." } });
    expect(playlistFailure({ message: "no_liked_tracks" })).toMatchObject({ error: { code: "conflict", message: expect.stringContaining("no liked songs") } });
    expect(playlistFailure({ message: "invalid_tracks" })).toMatchObject({ error: { code: "validation_failed" } });
    expect(playlistFailure({ message: 'violates check constraint "playlists_name_valid"' })).toMatchObject({ error: { code: "validation_failed" } });
    expect(playlistFailure({ code: "42501" })).toMatchObject({ error: { code: "forbidden" } });
    expect(playlistFailure({ code: "28000" })).toMatchObject({ error: { code: "unauthenticated" } });
  });

  it("says not_found for 'track not found' before the broader 'playlist not found'", () => {
    expect(playlistFailure({ message: "playlist_track_not_found" }).error.message).not.toContain("not yours");
  });

  it("never passes raw database text to the page", () => {
    const failure = playlistFailure({ code: "XX000", message: 'duplicate key value violates unique constraint "secret_table_pkey"' }, "Try again.");
    expect(failure).toMatchObject({ error: { code: "internal", message: "Try again." } });
    expect(JSON.stringify(failure)).not.toContain("secret_table");
  });
});

describe("row cleaning", () => {
  it("toSummaries keeps good rows, counts songs, and treats an odd visibility as private", () => {
    const rows = [
      { id: ID, name: "One", description: null, visibility: "public", updated_at: "2026-12-13T10:00:00Z", playlist_tracks: [{ count: 7 }] },
      { id: OTHER, name: "Two", description: "d", visibility: "everyone", updated_at: "2026-12-12T10:00:00Z", playlist_tracks: [] },
      { id: "not-a-uuid", name: "Bad", description: null, visibility: "public", updated_at: "x", playlist_tracks: [{ count: 1 }] },
    ];
    expect(toSummaries(rows)).toEqual([
      { id: ID, name: "One", description: null, visibility: "public", trackCount: 7, updatedAt: "2026-12-13T10:00:00Z" },
      { id: OTHER, name: "Two", description: "d", visibility: "private", trackCount: 0, updatedAt: "2026-12-12T10:00:00Z" },
    ]);
  });

  it("toDetail hides the owner's name on a private playlist and returns null for nothing", () => {
    const row = {
      id: ID,
      owner_name: "Alice",
      name: "Mine",
      description: null,
      visibility: "private",
      track_count: 3,
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-02T00:00:00Z",
      is_owner: true,
    };
    expect(toDetail(row)?.ownerName).toBeNull();
    expect(toDetail({ ...row, visibility: "unlisted", is_owner: false })).toMatchObject({ ownerName: "Alice", isOwner: false, trackCount: 3, visibility: "unlisted" });
    expect(toDetail(undefined)).toBeNull();
    expect(toDetail({ ...row, id: "nope" })).toBeNull();
  });

  it("toTrackEntries skips rows with a bad id and keeps the order", () => {
    const rows = [
      { track_id: ID, provider: "spotify", provider_track_id: SP, position: 1, added_at: "2026-12-13T10:00:00Z", total: 3 },
      { track_id: OTHER, provider: "youtube", provider_track_id: "nope", position: 2, added_at: "x", total: 3 },
      { track_id: "bad", provider: "youtube", provider_track_id: YT, position: 3, added_at: "x", total: 3 },
      { track_id: OTHER, provider: "youtube", provider_track_id: YT, position: 4, added_at: "2026-12-13T11:00:00Z", total: "3" },
    ];
    expect(toTrackEntries(rows)).toEqual([
      { trackId: ID, provider: "spotify", providerId: SP, position: 1, at: "2026-12-13T10:00:00Z" },
      { trackId: OTHER, provider: "youtube", providerId: YT, position: 4, at: "2026-12-13T11:00:00Z" },
    ]);
  });

  it("a page is 20 songs", () => {
    expect(PLAYLIST_PAGE_SIZE).toBe(20);
  });
});

describe("playlist length", () => {
  const song = (durationMs: number | null, status: "ok" | "not_found" = "ok") =>
    ({
      provider: "spotify",
      providerId: SP,
      status,
      message: null,
      retryAfterSec: null,
      track:
        status === "ok"
          ? {
              kind: "track",
              provider: "spotify",
              providerId: SP,
              title: "T",
              subtitle: "",
              artworkUrl: null,
              externalUrl: null,
              artists: [],
              album: null,
              durationMs,
              explicit: false,
              playback: "spotify_individual",
              providerMeta: { provider: "spotify", uri: `spotify:track:${SP}`, artistIds: [], albumId: null },
            }
          : null,
    }) as never;

  it("adds up the lengths when every song's is known", () => {
    expect(totalDurationMs([song(180_000), song(240_000)])).toBe(420_000);
  });

  it("gives nothing when any length is unknown, a song is gone, or the list is empty", () => {
    expect(totalDurationMs([song(180_000), song(null)])).toBeNull();
    expect(totalDurationMs([song(180_000), song(0)])).toBeNull();
    expect(totalDurationMs([song(180_000), song(null, "not_found")])).toBeNull();
    expect(totalDurationMs([song(180_000), undefined])).toBeNull();
    expect(totalDurationMs([])).toBeNull();
  });

  it("says it in words", () => {
    expect(describeTotalDuration(20_000)).toBe("under 1 min");
    expect(describeTotalDuration(45 * 60_000)).toBe("45 min");
    expect(describeTotalDuration(72 * 60_000)).toBe("1 hr 12 min");
    expect(describeTotalDuration(120 * 60_000)).toBe("2 hr");
    expect(describeTotalDuration(0)).toBe("");
    expect(describeTotalDuration(Number.NaN)).toBe("");
  });
});

describe("library tab in the address", () => {
  it("opens the tab that was asked for, and the first one for anything else", () => {
    expect(parseLibraryTab("playlists")).toBe("playlists");
    expect(parseLibraryTab("recent")).toBe("recent");
    for (const odd of [undefined, "", "Playlists", "../../x", "constructor", "__proto__"]) expect(parseLibraryTab(odd)).toBe("liked");
  });
});
