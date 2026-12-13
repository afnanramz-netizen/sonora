import { describe, expect, it } from "vitest";

import { STORAGE_MISSING_MESSAGE, libraryFailure, toEntries } from "@/lib/library/failure";
import {
  MAX_REFS_PER_REQUEST,
  isValidTrackRef,
  parseTrackKey,
  parseTrackKeys,
  setLikedSchema,
  trackKey,
  trackRefSchema,
} from "@/lib/library/track-ref";

const SP = "4uLU6hMCjMI75M1A2tKUQC";
const SP2 = "7ouMYWpwJ422jRcDASZB7P";
const YT = "dQw4w9WgXcQ";

describe("track references", () => {
  it("accepts a well-formed Spotify or YouTube id and nothing else", () => {
    expect(isValidTrackRef({ provider: "spotify", providerId: SP })).toBe(true);
    expect(isValidTrackRef({ provider: "youtube", providerId: YT })).toBe(true);
    // The id must match ITS provider's shape.
    expect(isValidTrackRef({ provider: "youtube", providerId: SP })).toBe(false);
    expect(isValidTrackRef({ provider: "spotify", providerId: YT })).toBe(false);
    // SONORA Music has no tracks yet, so it cannot be liked.
    expect(isValidTrackRef({ provider: "sonora", providerId: "123e4567-e89b-12d3-a456-426614174000" })).toBe(false);
    expect(isValidTrackRef({ provider: "spotify", providerId: `${SP}\n` })).toBe(false);
    expect(isValidTrackRef({ provider: 5, providerId: SP })).toBe(false);
    expect(isValidTrackRef({ provider: "spotify", providerId: null })).toBe(false);
  });

  it("round-trips a key, and rejects keys that are not exactly provider:id", () => {
    expect(trackKey({ provider: "spotify", providerId: SP })).toBe(`spotify:${SP}`);
    expect(parseTrackKey(`youtube:${YT}`)).toEqual({ provider: "youtube", providerId: YT });
    expect(parseTrackKey(YT)).toBeNull();
    expect(parseTrackKey(`youtube:${SP}`)).toBeNull();
    expect(parseTrackKey(`spotify:${SP}:extra`)).toBeNull();
    expect(parseTrackKey("")).toBeNull();
  });

  it("reads a list from an address: keeps order, drops repeats, refuses anything malformed", () => {
    expect(parseTrackKeys("")).toEqual([]);
    expect(parseTrackKeys(`youtube:${YT},spotify:${SP},youtube:${YT}`)).toEqual([
      { provider: "youtube", providerId: YT },
      { provider: "spotify", providerId: SP },
    ]);
    expect(parseTrackKeys(`spotify:${SP},nonsense`)).toBeNull();
    expect(parseTrackKeys(`spotify:${SP},../../etc`)).toBeNull();
    expect(parseTrackKeys(`spotify:${SP},`)).toBeNull();
  });

  it("refuses more than the allowed number of tracks", () => {
    const ids = Array.from({ length: MAX_REFS_PER_REQUEST + 1 }, (_, index) => `youtube:${String(index).padStart(11, "x")}`);
    expect(parseTrackKeys(ids.join(","))).toBeNull();
    expect(parseTrackKeys(ids.slice(0, MAX_REFS_PER_REQUEST).join(","))).toHaveLength(MAX_REFS_PER_REQUEST);
    expect(parseTrackKeys(ids.slice(0, 3).join(","), 2)).toBeNull();
  });

  it("validates Server Action input, rejecting extra fields and wrong types", () => {
    expect(setLikedSchema.safeParse({ provider: "spotify", providerId: SP, liked: true })).toMatchObject({
      success: true,
      data: { ref: { provider: "spotify", providerId: SP }, liked: true },
    });
    expect(setLikedSchema.safeParse({ provider: "spotify", providerId: SP, liked: "yes" }).success).toBe(false);
    expect(setLikedSchema.safeParse({ provider: "spotify", providerId: SP, liked: true, userId: "someone-else" }).success).toBe(false);
    expect(setLikedSchema.safeParse({ provider: "deezer", providerId: SP, liked: true }).success).toBe(false);
    expect(setLikedSchema.safeParse(null).success).toBe(false);
    expect(trackRefSchema.safeParse({ provider: "youtube", providerId: YT }).success).toBe(true);
    expect(trackRefSchema.safeParse({ provider: "youtube", providerId: "short" }).success).toBe(false);
  });
});

describe("libraryFailure", () => {
  it.each([
    [{ code: "42P01", message: 'relation "public.user_liked_tracks" does not exist' }],
    [{ code: "PGRST205", message: "Could not find the table 'public.user_liked_tracks' in the schema cache" }],
    [{ code: "PGRST202", message: "Could not find the function public.record_recent_play" }],
    [{ message: "something about the schema cache" }],
  ])("says plainly that the database update has not been run (%j)", (error) => {
    const failure = libraryFailure(error);
    expect(failure.error.code).toBe("unavailable");
    expect(failure.error.message).toBe(STORAGE_MISSING_MESSAGE);
    expect(failure.error.message).toContain("migration 3");
  });

  it("explains the 5,000 limit, and maps permission and sign-in problems", () => {
    const limit = libraryFailure({ code: "P0001", message: "too_many_liked_tracks" });
    expect(limit.error).toMatchObject({ code: "conflict" });
    expect(limit.error.message).toContain("5,000");
    expect(libraryFailure({ code: "42501", message: "permission denied for table x" }).error.code).toBe("forbidden");
    expect(libraryFailure({ message: 'new row violates row-level security policy for table "user_liked_tracks"' }).error.code).toBe("forbidden");
    expect(libraryFailure({ code: "28000", message: "not_signed_in" }).error.code).toBe("unauthenticated");
  });

  it("never leaks a raw database message for an unknown error", () => {
    const failure = libraryFailure({ code: "XX000", message: "internal detail: connection string postgres://secret" }, "Try again.");
    expect(failure.error).toEqual({ code: "internal", message: "Try again." });
  });
});

describe("toEntries", () => {
  it("keeps good rows with their time, and silently skips anything that does not look right", () => {
    const entries = toEntries(
      [
        { provider: "spotify", provider_track_id: SP, created_at: "2026-12-01T10:00:00Z" },
        { provider: "youtube", provider_track_id: "bad", created_at: "2026-12-01T10:00:00Z" },
        { provider: "sonora", provider_track_id: SP2, created_at: "2026-12-01T10:00:00Z" },
        { provider: "youtube", provider_track_id: YT, created_at: "2026-12-02T10:00:00Z" },
      ],
      "created_at",
    );
    expect(entries).toEqual([
      { provider: "spotify", providerId: SP, at: "2026-12-01T10:00:00Z" },
      { provider: "youtube", providerId: YT, at: "2026-12-02T10:00:00Z" },
    ]);
  });

  it("reads the play time for recently played", () => {
    expect(toEntries([{ provider: "youtube", provider_track_id: YT, played_at: "2026-12-05T08:00:00Z" }], "played_at")).toEqual([
      { provider: "youtube", providerId: YT, at: "2026-12-05T08:00:00Z" },
    ]);
  });
});
