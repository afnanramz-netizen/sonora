"use server";

import { setCatalogMark } from "@/lib/library/catalog-db";
import { setAlbumSavedSchema, setArtistFollowedSchema } from "@/lib/library/catalog-ref";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, ok } from "@/lib/utils/result";
import type { ActionResult } from "@/types/result";

import { requireMember } from "./require-member";

/**
 * Saving an album and following an artist. Each action: (1) is the service set
 * up, (2) who is asking (checked here, never trusted from the browser), (3) check
 * the input again, (4) act with the member's OWN login, so the database's Row
 * Level Security decides as well. Only the Spotify id is saved
 * (docs/MUSIC_DISCOVERY.md; supabase/migrations/20261213230000_saved_albums_followed_artists.sql).
 * This changes SONORA's own lists only, never the member's Spotify account.
 */

/** Saves or removes one album. Repeating either is safe. */
export async function setAlbumSavedAction(input: unknown): Promise<ActionResult<{ saved: boolean }>> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;

  const parsed = setAlbumSavedSchema.safeParse(input);
  if (!parsed.success) return fail("validation_failed", "That is not a valid album.");

  const db = await createSupabaseServerClient();
  const result = await setCatalogMark(db, who.userId, "album", parsed.data.albumId, parsed.data.saved);
  if (!result.ok) return result.failure;
  return ok({ saved: parsed.data.saved });
}

/** Follows or unfollows one artist. Repeating either is safe. */
export async function setArtistFollowedAction(input: unknown): Promise<ActionResult<{ followed: boolean }>> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;

  const parsed = setArtistFollowedSchema.safeParse(input);
  if (!parsed.success) return fail("validation_failed", "That is not a valid artist.");

  const db = await createSupabaseServerClient();
  const result = await setCatalogMark(db, who.userId, "artist", parsed.data.artistId, parsed.data.followed);
  if (!result.ok) return result.failure;
  return ok({ followed: parsed.data.followed });
}
