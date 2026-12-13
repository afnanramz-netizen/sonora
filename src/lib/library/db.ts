import "server-only";

import type { createSupabaseServerClient } from "@/lib/supabase/server";
import type { ActionFailure } from "@/types/result";

import { libraryFailure, toEntries, type LibraryPage, type Row } from "./failure";
import {
  LIBRARY_PAGE_SIZE,
  MAX_LIKED_TRACKS,
  MAX_RECENT_TRACKS,
  trackKey,
  type LibraryProvider,
  type LikedOrder,
  type TrackRef,
} from "./track-ref";

export { STORAGE_MISSING_MESSAGE, libraryFailure } from "./failure";
export type { LibraryEntry, LibraryPage } from "./failure";

/**
 * The member's own library, read and written with THEIR login, so the database's
 * Row Level Security decides as well (migration 3,
 * supabase/migrations/20261213190000_liked_and_recent_tracks.sql). Every query
 * also names the member explicitly, so a mistake in a policy could not widen it.
 *
 * Only ids are stored. Nothing here knows a title, artist or cover.
 */
export type Db = Awaited<ReturnType<typeof createSupabaseServerClient>>;

export type LibraryResult<T> = { readonly ok: true; readonly data: T } | { readonly ok: false; readonly failure: ActionFailure };

export async function listLiked(
  db: Db,
  userId: string,
  options: { provider?: LibraryProvider | null; order: LikedOrder; offset: number },
): Promise<LibraryResult<LibraryPage>> {
  const offset = Math.max(0, Math.min(options.offset, MAX_LIKED_TRACKS));
  let query = db
    .from("user_liked_tracks")
    .select("provider, provider_track_id, created_at", { count: "exact" })
    .eq("user_id", userId);
  if (options.provider) query = query.eq("provider", options.provider);
  const ascending = options.order === "oldest";
  const { data, error, count } = await query
    .order("created_at", { ascending })
    .order("id", { ascending })
    .range(offset, offset + LIBRARY_PAGE_SIZE - 1);
  if (error) return { ok: false, failure: libraryFailure(error) };

  const total = count ?? 0;
  const next = offset + LIBRARY_PAGE_SIZE;
  return {
    ok: true,
    data: { entries: toEntries(data as Row[], "created_at"), nextOffset: next < total ? next : null, total },
  };
}

export async function listRecent(db: Db, userId: string, options: { offset: number }): Promise<LibraryResult<LibraryPage>> {
  const offset = Math.max(0, Math.min(options.offset, MAX_RECENT_TRACKS));
  const { data, error, count } = await db
    .from("user_recently_played")
    .select("provider, provider_track_id, played_at", { count: "exact" })
    .eq("user_id", userId)
    .order("played_at", { ascending: false })
    .range(offset, offset + LIBRARY_PAGE_SIZE - 1);
  if (error) return { ok: false, failure: libraryFailure(error) };

  const total = count ?? 0;
  const next = offset + LIBRARY_PAGE_SIZE;
  return {
    ok: true,
    data: { entries: toEntries(data as Row[], "played_at"), nextOffset: next < total ? next : null, total },
  };
}

/** Which of these tracks the member has liked. Returns their keys (see trackKey). */
export async function likedAmong(db: Db, userId: string, refs: readonly TrackRef[]): Promise<LibraryResult<Set<string>>> {
  const liked = new Set<string>();
  for (const provider of ["spotify", "youtube"] as const) {
    const ids = refs.filter((ref) => ref.provider === provider).map((ref) => ref.providerId);
    if (ids.length === 0) continue;
    const { data, error } = await db
      .from("user_liked_tracks")
      .select("provider, provider_track_id")
      .eq("user_id", userId)
      .eq("provider", provider)
      .in("provider_track_id", ids);
    if (error) return { ok: false, failure: libraryFailure(error) };
    for (const entry of toEntries(data as Row[], "created_at")) liked.add(trackKey(entry));
  }
  return { ok: true, data: liked };
}

/** Likes or unlikes. Both are safe to repeat: liking twice is still one like. */
export async function setLiked(db: Db, userId: string, ref: TrackRef, liked: boolean): Promise<LibraryResult<void>> {
  if (liked) {
    const { error } = await db
      .from("user_liked_tracks")
      .insert({ user_id: userId, provider: ref.provider, provider_track_id: ref.providerId });
    // 23505: already liked. That is the state that was asked for.
    if (error && error.code !== "23505") return { ok: false, failure: libraryFailure(error, "SONORA could not save that like. Try again.") };
    return { ok: true, data: undefined };
  }
  const { error } = await db
    .from("user_liked_tracks")
    .delete()
    .eq("user_id", userId)
    .eq("provider", ref.provider)
    .eq("provider_track_id", ref.providerId);
  if (error) return { ok: false, failure: libraryFailure(error, "SONORA could not remove that like. Try again.") };
  return { ok: true, data: undefined };
}

export async function recordPlay(db: Db, ref: TrackRef): Promise<LibraryResult<void>> {
  const { error } = await db.rpc("record_recent_play", { p_provider: ref.provider, p_track_id: ref.providerId });
  if (error) return { ok: false, failure: libraryFailure(error) };
  return { ok: true, data: undefined };
}

export async function clearRecent(db: Db, userId: string): Promise<LibraryResult<void>> {
  const { error } = await db.from("user_recently_played").delete().eq("user_id", userId);
  if (error) return { ok: false, failure: libraryFailure(error) };
  return { ok: true, data: undefined };
}
