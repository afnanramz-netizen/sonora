/**
 * The pure parts of the playlists database layer: the plain-language wording for
 * a database refusal, and cleaning of the rows that come back. No database and no
 * server-only code, so both can be tested directly.
 */
import { isValidTrackRef } from "@/lib/library/track-ref";
import { reportUnexpectedFailure } from "@/lib/observability/failure";
import { fail } from "@/lib/utils/result";
import type { ActionFailure } from "@/types/result";

import {
  MAX_PLAYLISTS,
  MAX_PLAYLIST_TRACKS,
  isPlaylistVisibility,
  isUuid,
  type PlaylistDetail,
  type PlaylistSummary,
  type PlaylistTrackEntry,
} from "./schema";

export const PLAYLIST_STORAGE_MISSING_MESSAGE =
  "Playlists are not set up on this server yet: the database update (migration 4) has not been run.";

export interface DbError {
  readonly code?: string;
  readonly message?: string;
}

/** Turns a database refusal into the plain-language failure the interface shows. */
export function playlistFailure(error: DbError, fallback = "SONORA could not reach your playlists. Try again."): ActionFailure {
  const code = error.code ?? "";
  const text = error.message ?? "";
  // 42P01: table missing. PGRST205 / PGRST202: table or function not in PostgREST's schema cache.
  if (code === "42P01" || code === "PGRST205" || code === "PGRST202" || text.includes("schema cache")) {
    return fail("unavailable", PLAYLIST_STORAGE_MISSING_MESSAGE);
  }
  if (text.includes("too_many_playlists")) {
    return fail("conflict", `You have reached the limit of ${MAX_PLAYLISTS} playlists. Delete one to make another.`);
  }
  if (text.includes("too_many_playlist_tracks")) {
    return fail("conflict", `A playlist can hold up to ${MAX_PLAYLIST_TRACKS.toLocaleString("en-US")} songs. Remove some to add more.`);
  }
  if (text.includes("playlist_track_not_found")) return fail("not_found", "That song is no longer in the playlist.");
  if (text.includes("playlist_not_found")) return fail("not_found", "That playlist was not found, or it is not yours to change.");
  if (text.includes("no_liked_tracks")) return fail("conflict", "You have no liked songs to use yet. Like a song first.");
  if (text.includes("invalid_tracks")) return fail("validation_failed", "Those songs could not be added.");
  if (text.includes("playlists_name_valid")) return fail("validation_failed", "That name cannot be used. Use 1 to 60 plain characters.");
  if (text.includes("playlists_description_valid")) return fail("validation_failed", "That description cannot be used. Use up to 280 plain characters.");
  if (text.includes("playlists_visibility_valid")) return fail("validation_failed", "That visibility is not allowed.");
  if (text.includes("playlist_tracks_id_format") || text.includes("playlist_tracks_provider_valid")) {
    return fail("validation_failed", "That is not a valid song.");
  }
  if (code === "42501" || text.includes("row-level security")) return fail("forbidden", "SONORA is not allowed to do that.");
  if (code === "28000" || text.includes("not_signed_in")) return fail("unauthenticated", "Your session has ended. Sign in again to continue.");
  reportUnexpectedFailure("playlists", error, fallback);
  return fail("internal", fallback);
}

// --- Rows -> what the browser gets -----------------------------------------

function whole(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
}

/** Anything unrecognised is treated as private: a mistake must never widen who can see it. */
function visibilityOf(value: unknown) {
  return isPlaylistVisibility(value) ? value : "private";
}

export interface SummaryRow {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly visibility: string;
  readonly updated_at: string;
  /** PostgREST's embedded count: [{ count: 3 }]. */
  readonly playlist_tracks?: readonly { count: number }[] | null;
}

export function toSummaries(rows: readonly SummaryRow[]): PlaylistSummary[] {
  const summaries: PlaylistSummary[] = [];
  for (const row of rows) {
    if (!isUuid(row.id)) continue;
    summaries.push({
      id: row.id,
      name: row.name,
      description: row.description ?? null,
      visibility: visibilityOf(row.visibility),
      trackCount: whole(row.playlist_tracks?.[0]?.count),
      updatedAt: row.updated_at,
    });
  }
  return summaries;
}

export interface DetailRow {
  readonly id: string;
  readonly owner_name: string | null;
  readonly name: string;
  readonly description: string | null;
  readonly visibility: string;
  readonly track_count: number;
  readonly created_at: string;
  readonly updated_at: string;
  readonly is_owner: boolean;
}

export function toDetail(row: DetailRow | undefined): PlaylistDetail | null {
  if (!row || !isUuid(row.id)) return null;
  const visibility = visibilityOf(row.visibility);
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? null,
    visibility,
    trackCount: whole(row.track_count),
    updatedAt: row.updated_at,
    createdAt: row.created_at,
    // A private playlist never shows a name, even to a caller who somehow got one.
    ownerName: visibility === "private" ? null : (row.owner_name ?? null),
    isOwner: row.is_owner === true,
  };
}

export interface TrackRow {
  readonly track_id: string;
  readonly provider: string;
  readonly provider_track_id: string;
  readonly position: number;
  readonly added_at: string;
  readonly total: number | string;
}

/** A row that does not look right is skipped, never passed on. */
export function toTrackEntries(rows: readonly TrackRow[]): PlaylistTrackEntry[] {
  const entries: PlaylistTrackEntry[] = [];
  for (const row of rows) {
    const ref = { provider: row.provider, providerId: row.provider_track_id };
    if (!isUuid(row.track_id) || !isValidTrackRef(ref)) continue;
    entries.push({ trackId: row.track_id, provider: ref.provider, providerId: ref.providerId, position: whole(row.position), at: row.added_at });
  }
  return entries;
}
