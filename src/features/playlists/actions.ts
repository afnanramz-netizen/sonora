"use server";

import type { ZodError } from "zod";

import { requireMember } from "@/features/library/require-member";
import {
  addLikedToPlaylist,
  addTracks,
  createPlaylist,
  createPlaylistFromLiked,
  deletePlaylist,
  duplicatePlaylist,
  getPlaylist,
  moveTrack,
  removeTrack,
  updatePlaylist,
} from "@/lib/playlists/db";
import {
  addLikedSchema,
  addTracksSchema,
  copyName,
  createPlaylistSchema,
  moveTrackSchema,
  playlistRefSchema,
  removeTrackSchema,
  shareLikedSchema,
  updatePlaylistSchema,
} from "@/lib/playlists/schema";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, ok } from "@/lib/utils/result";
import type { ActionFailure, ActionResult, FieldErrors } from "@/types/result";

/**
 * Everything that changes a member's playlists. Each action: (1) is the service
 * set up and who is asking (checked here, never trusted from the browser),
 * (2) check the input again, (3) act with the member's OWN login, so the
 * database's Row Level Security and the checks inside its functions decide as
 * well. Only provider ids are saved
 * (docs/MUSIC_DISCOVERY.md; supabase/migrations/20261213210000_playlists.sql).
 */

function invalid(error: ZodError, message = "Check what you entered and try again."): ActionFailure {
  const fieldErrors: FieldErrors = {};
  for (const issue of error.issues) {
    const field = typeof issue.path[0] === "string" ? issue.path[0] : "_form";
    (fieldErrors[field] ??= []).push(issue.message);
  }
  const first = error.issues[0]?.message;
  return fail("validation_failed", first ?? message, fieldErrors);
}

/** Makes a new playlist. Private unless a visibility is chosen. */
export async function createPlaylistAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;

  const parsed = createPlaylistSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  const db = await createSupabaseServerClient();
  const result = await createPlaylist(db, who.userId, parsed.data);
  if (!result.ok) return result.failure;
  return ok({ id: result.data.id });
}

/** Renames a playlist, changes its description or who can open it. Owner only. */
export async function updatePlaylistAction(input: unknown): Promise<ActionResult> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;

  const parsed = updatePlaylistSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  const db = await createSupabaseServerClient();
  const { playlistId, ...changes } = parsed.data;
  const result = await updatePlaylist(db, who.userId, playlistId, changes);
  if (!result.ok) return result.failure;
  return ok();
}

/** Deletes a playlist and its song list (the songs themselves are not affected anywhere). Owner only. */
export async function deletePlaylistAction(input: unknown): Promise<ActionResult> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;

  const parsed = playlistRefSchema.safeParse(input);
  if (!parsed.success) return fail("validation_failed", "That is not a valid playlist.");

  const db = await createSupabaseServerClient();
  const result = await deletePlaylist(db, who.userId, parsed.data.playlistId);
  if (!result.ok) return result.failure;
  return ok();
}

/** Copies a playlist the member can read into a new private one of theirs. */
export async function duplicatePlaylistAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;

  const parsed = playlistRefSchema.safeParse(input);
  if (!parsed.success) return fail("validation_failed", "That is not a valid playlist.");

  const db = await createSupabaseServerClient();
  // Read first (with the member's own login), only to name the copy. The copy itself is checked again by the database.
  const source = await getPlaylist(db, parsed.data.playlistId);
  if (!source.ok) return source.failure;
  if (!source.data) return fail("not_found", "That playlist was not found, or it is private.");

  const result = await duplicatePlaylist(db, parsed.data.playlistId, copyName(source.data.name));
  if (!result.ok) return result.failure;
  return ok({ id: result.data.id });
}

/** Adds songs to the end of one of the member's playlists. Songs already in it are skipped. */
export async function addToPlaylistAction(input: unknown): Promise<ActionResult<{ added: number }>> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;

  const parsed = addTracksSchema.safeParse(input);
  if (!parsed.success) return fail("validation_failed", "Those are not valid songs.");

  const db = await createSupabaseServerClient();
  const result = await addTracks(db, parsed.data.playlistId, parsed.data.refs);
  if (!result.ok) return result.failure;
  return ok({ added: result.data });
}

/** Takes one song out of a playlist. Owner only. Repeating it is safe. */
export async function removeFromPlaylistAction(input: unknown): Promise<ActionResult> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;

  const parsed = removeTrackSchema.safeParse(input);
  if (!parsed.success) return fail("validation_failed", "That is not a valid song in the playlist.");

  const db = await createSupabaseServerClient();
  const result = await removeTrack(db, parsed.data.playlistId, parsed.data.trackId);
  if (!result.ok) return result.failure;
  return ok();
}

/** Moves one song to the place another song holds (drag and drop, or the arrow keys). Owner only. */
export async function moveInPlaylistAction(input: unknown): Promise<ActionResult> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;

  const parsed = moveTrackSchema.safeParse(input);
  if (!parsed.success) return fail("validation_failed", "That is not a valid move.");

  const db = await createSupabaseServerClient();
  const result = await moveTrack(db, parsed.data.playlistId, parsed.data.trackId, parsed.data.targetId);
  if (!result.ok) return result.failure;
  return ok();
}

/** Copies the member's liked songs (newest first) onto the end of one of their playlists. */
export async function addLikedToPlaylistAction(input: unknown): Promise<ActionResult<{ added: number; truncated: boolean }>> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;

  const parsed = addLikedSchema.safeParse(input);
  if (!parsed.success) return fail("validation_failed", "That is not a valid playlist.");

  const db = await createSupabaseServerClient();
  const result = await addLikedToPlaylist(db, parsed.data.playlistId, parsed.data.provider);
  if (!result.ok) return result.failure;
  return ok(result.data);
}

/** Shares Liked Songs: makes a NEW playlist from them (a copy as of now) that is link-only or public. */
export async function shareLikedSongsAction(input: unknown): Promise<ActionResult<{ id: string; added: number; truncated: boolean }>> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;

  const parsed = shareLikedSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  const db = await createSupabaseServerClient();
  const result = await createPlaylistFromLiked(db, parsed.data);
  if (!result.ok) return result.failure;
  return ok(result.data);
}
