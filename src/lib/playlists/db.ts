import "server-only";

import { PLAYLIST_PAGE_SIZE, MAX_PLAYLISTS, MAX_PLAYLIST_TRACKS, type PlaylistDetail, type PlaylistSummary, type PlaylistTrackEntry, type PlaylistVisibility } from "./schema";
import { playlistFailure, toDetail, toSummaries, toTrackEntries, type DetailRow, type SummaryRow, type TrackRow } from "./failure";
import { trackKey, type LibraryProvider, type TrackRef } from "@/lib/library/track-ref";
import type { createSupabaseServerClient } from "@/lib/supabase/server";
import type { ActionFailure } from "@/types/result";

export { PLAYLIST_STORAGE_MISSING_MESSAGE, playlistFailure } from "./failure";

/**
 * Playlists, read and written with the member's OWN login, so the database's Row
 * Level Security and the checks inside its functions decide as well (migration 4,
 * supabase/migrations/20261213210000_playlists.sql). Every query about "my"
 * playlists also names the owner explicitly: other members' PUBLIC playlists are
 * visible to the same login, so this is not optional.
 *
 * Only ids are stored. Nothing here knows a title, artist or cover.
 */
export type Db = Awaited<ReturnType<typeof createSupabaseServerClient>>;

export type PlaylistResult<T> = { readonly ok: true; readonly data: T } | { readonly ok: false; readonly failure: ActionFailure };

const bad = <T>(error: { code?: string; message?: string }, fallback?: string): PlaylistResult<T> => ({
  ok: false,
  failure: playlistFailure(error, fallback),
});
const good = <T>(data: T): PlaylistResult<T> => ({ ok: true, data });

/** The member's own playlists, most recently changed first. At most 100, so there is one page. */
export async function listMyPlaylists(db: Db, userId: string): Promise<PlaylistResult<PlaylistSummary[]>> {
  const { data, error } = await db
    .from("playlists")
    .select("id, name, description, visibility, updated_at, playlist_tracks(count)")
    .eq("owner_id", userId)
    .order("updated_at", { ascending: false })
    .order("id")
    .limit(MAX_PLAYLISTS);
  if (error) return bad(error);
  return good(toSummaries((data ?? []) as unknown as SummaryRow[]));
}

/** Which of the given playlists already hold this song. The caller passes only the member's own playlists' ids. */
export async function playlistsContaining(db: Db, ref: TrackRef, playlistIds: readonly string[]): Promise<PlaylistResult<Set<string>>> {
  if (playlistIds.length === 0) return good(new Set());
  const { data, error } = await db
    .from("playlist_tracks")
    .select("playlist_id")
    .eq("provider", ref.provider)
    .eq("provider_track_id", ref.providerId)
    .in("playlist_id", [...playlistIds]);
  if (error) return bad(error);
  return good(new Set((data ?? []).map((row: { playlist_id: string }) => row.playlist_id)));
}

/** One playlist the caller may read (own, link-only or public), or null. A private one of someone else's looks the same as none. */
export async function getPlaylist(db: Db, playlistId: string): Promise<PlaylistResult<PlaylistDetail | null>> {
  const { data, error } = await db.rpc("get_playlist", { p_id: playlistId });
  if (error) return bad(error);
  return good(toDetail(((data ?? []) as DetailRow[])[0]));
}

export interface PlaylistTracksPage {
  readonly entries: readonly PlaylistTrackEntry[];
  readonly nextOffset: number | null;
  readonly total: number;
}

export async function listPlaylistTracks(db: Db, playlistId: string, offset: number): Promise<PlaylistResult<PlaylistTracksPage>> {
  const safeOffset = Math.max(0, Math.min(offset, MAX_PLAYLIST_TRACKS));
  const { data, error } = await db.rpc("list_playlist_tracks", { p_id: playlistId, p_offset: safeOffset, p_limit: PLAYLIST_PAGE_SIZE });
  if (error) return bad(error);
  const rows = (data ?? []) as TrackRow[];
  const total = rows.length > 0 ? Number(rows[0]!.total) || 0 : 0;
  const next = safeOffset + PLAYLIST_PAGE_SIZE;
  return good({ entries: toTrackEntries(rows), nextOffset: next < total ? next : null, total });
}

export async function createPlaylist(
  db: Db,
  userId: string,
  input: { name: string; description: string | null; visibility: PlaylistVisibility },
): Promise<PlaylistResult<{ id: string }>> {
  const { data, error } = await db
    .from("playlists")
    .insert({ owner_id: userId, name: input.name, description: input.description, visibility: input.visibility })
    .select("id")
    .single();
  if (error || !data) return bad(error ?? {}, "SONORA could not create that playlist. Try again.");
  return good({ id: (data as { id: string }).id });
}

export async function updatePlaylist(
  db: Db,
  userId: string,
  playlistId: string,
  input: { name: string; description: string | null; visibility: PlaylistVisibility },
): Promise<PlaylistResult<void>> {
  const { data, error } = await db
    .from("playlists")
    .update({ name: input.name, description: input.description, visibility: input.visibility })
    .eq("id", playlistId)
    .eq("owner_id", userId)
    .select("id");
  if (error) return bad(error, "SONORA could not save those changes. Try again.");
  if (!data || data.length === 0) return bad({ message: "playlist_not_found" });
  return good(undefined);
}

export async function deletePlaylist(db: Db, userId: string, playlistId: string): Promise<PlaylistResult<void>> {
  const { data, error } = await db.from("playlists").delete().eq("id", playlistId).eq("owner_id", userId).select("id");
  if (error) return bad(error, "SONORA could not delete that playlist. Try again.");
  if (!data || data.length === 0) return bad({ message: "playlist_not_found" });
  return good(undefined);
}

/** Adds songs to the end. Returns how many were new (songs already there are skipped). */
export async function addTracks(db: Db, playlistId: string, refs: readonly TrackRef[]): Promise<PlaylistResult<number>> {
  // Repeats inside one request count once; the database also skips them.
  const seen = new Set<string>();
  const unique = refs.filter((ref) => {
    const key = trackKey(ref);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const { data, error } = await db.rpc("add_playlist_tracks", {
    p_playlist: playlistId,
    p_providers: unique.map((ref) => ref.provider),
    p_ids: unique.map((ref) => ref.providerId),
  });
  if (error) return bad(error, "SONORA could not add that song. Try again.");
  return good(typeof data === "number" ? data : 0);
}

export async function moveTrack(db: Db, playlistId: string, trackId: string, targetId: string): Promise<PlaylistResult<void>> {
  const { error } = await db.rpc("move_playlist_track", { p_playlist: playlistId, p_track: trackId, p_target: targetId });
  if (error) return bad(error, "SONORA could not move that song. Try again.");
  return good(undefined);
}

export async function removeTrack(db: Db, playlistId: string, trackId: string): Promise<PlaylistResult<boolean>> {
  const { data, error } = await db.rpc("remove_playlist_track", { p_playlist: playlistId, p_track: trackId });
  if (error) return bad(error, "SONORA could not remove that song. Try again.");
  return good(data === true);
}

export interface LikedCopyResult {
  readonly added: number;
  /** Some liked songs did not fit under the playlist limit. */
  readonly truncated: boolean;
}

function readLikedCopy(data: unknown): LikedCopyResult & { id?: string } {
  const value = (data ?? {}) as { added?: unknown; truncated?: unknown; id?: unknown };
  return {
    added: typeof value.added === "number" ? value.added : 0,
    truncated: value.truncated === true,
    ...(typeof value.id === "string" ? { id: value.id } : {}),
  };
}

export async function addLikedToPlaylist(db: Db, playlistId: string, provider: LibraryProvider | null): Promise<PlaylistResult<LikedCopyResult>> {
  const { data, error } = await db.rpc("add_liked_to_playlist", { p_playlist: playlistId, p_provider: provider });
  if (error) return bad(error, "SONORA could not add your liked songs. Try again.");
  const { added, truncated } = readLikedCopy(data);
  return good({ added, truncated });
}

export async function createPlaylistFromLiked(
  db: Db,
  input: { name: string; visibility: PlaylistVisibility; provider: LibraryProvider | null },
): Promise<PlaylistResult<LikedCopyResult & { id: string }>> {
  const { data, error } = await db.rpc("create_playlist_from_liked", {
    p_name: input.name,
    p_visibility: input.visibility,
    p_provider: input.provider,
  });
  if (error) return bad(error, "SONORA could not share your liked songs. Try again.");
  const result = readLikedCopy(data);
  if (!result.id) return bad({}, "SONORA could not share your liked songs. Try again.");
  return good({ id: result.id, added: result.added, truncated: result.truncated });
}

export async function duplicatePlaylist(db: Db, playlistId: string, name: string): Promise<PlaylistResult<{ id: string }>> {
  const { data, error } = await db.rpc("duplicate_playlist", { p_source: playlistId, p_name: name });
  if (error || typeof data !== "string") return bad(error ?? {}, "SONORA could not copy that playlist. Try again.");
  return good({ id: data });
}
