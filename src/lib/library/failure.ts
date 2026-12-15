/**
 * The pure parts of the library's database layer: the plain-language wording for
 * a database refusal, and cleaning of stored rows. No database, no server-only
 * code, so both can be tested directly.
 */
import { reportUnexpectedFailure } from "@/lib/observability/failure";
import { fail } from "@/lib/utils/result";
import type { ActionFailure } from "@/types/result";

import { MAX_LIKED_TRACKS, isValidTrackRef, type TrackRef } from "./track-ref";

export interface LibraryEntry extends TrackRef {
  /** When it was liked, or last played. ISO 8601. */
  readonly at: string;
}

export interface LibraryPage {
  readonly entries: readonly LibraryEntry[];
  /** Offset of the next page, or null when this was the last. */
  readonly nextOffset: number | null;
  /** Total in the whole (filtered) list. */
  readonly total: number;
}

export interface DbError {
  readonly code?: string;
  readonly message?: string;
}

/** The sentence for "the database update has not been run", shared by routes and actions. */
export const STORAGE_MISSING_MESSAGE =
  "Your library is not set up on this server yet: the database update (migration 3) has not been run.";

/** Turns a database refusal into the plain-language failure the interface shows. */
export function libraryFailure(error: DbError, fallback = "SONORA could not reach your library. Try again."): ActionFailure {
  const code = error.code ?? "";
  const text = error.message ?? "";
  // 42P01: table does not exist. PGRST205/PGRST202: not in PostgREST's schema cache (table / function missing).
  if (code === "42P01" || code === "PGRST205" || code === "PGRST202" || text.includes("schema cache")) {
    return fail("unavailable", STORAGE_MISSING_MESSAGE);
  }
  if (text.includes("too_many_liked_tracks")) {
    return fail("conflict", `You have reached the limit of ${MAX_LIKED_TRACKS.toLocaleString("en-US")} liked songs. Remove some to like more.`);
  }
  if (code === "42501" || text.includes("row-level security")) return fail("forbidden", "SONORA is not allowed to do that.");
  if (code === "28000" || text.includes("not_signed_in")) return fail("unauthenticated", "Your session has ended. Sign in again to continue.");
  reportUnexpectedFailure("library", error, fallback);
  return fail("internal", fallback);
}

export interface Row {
  readonly provider: string;
  readonly provider_track_id: string;
  readonly created_at?: string;
  readonly played_at?: string;
}

export function toEntries(rows: readonly Row[], timeColumn: "created_at" | "played_at"): LibraryEntry[] {
  const entries: LibraryEntry[] = [];
  for (const row of rows) {
    const ref = { provider: row.provider, providerId: row.provider_track_id };
    // A row that does not look right is skipped, never passed on.
    if (isValidTrackRef(ref)) entries.push({ provider: ref.provider, providerId: ref.providerId, at: row[timeColumn] ?? "" });
  }
  return entries;
}

