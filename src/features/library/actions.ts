"use server";

import { clearRecent, recordPlay, setLiked } from "@/lib/library/db";
import { setLikedSchema, trackRefSchema } from "@/lib/library/track-ref";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, ok } from "@/lib/utils/result";
import type { ActionResult } from "@/types/result";

import { requireMember } from "./require-member";

/**
 * Everything that changes a member's library. Each action: (1) is the service set
 * up, (2) who is asking (checked here, never trusted from the browser), (3) check
 * the input again, (4) act with the member's OWN login, so the database's Row
 * Level Security decides as well. Only provider ids are saved
 * (docs/MUSIC_DISCOVERY.md; supabase/migrations/20261213190000_liked_and_recent_tracks.sql).
 */

/** Likes or unlikes one track. Repeating either is safe. */
export async function setLikedAction(input: unknown): Promise<ActionResult<{ liked: boolean }>> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;

  const parsed = setLikedSchema.safeParse(input);
  if (!parsed.success) return fail("validation_failed", "That is not a valid track.");

  const db = await createSupabaseServerClient();
  const result = await setLiked(db, who.userId, parsed.data.ref, parsed.data.liked);
  if (!result.ok) return result.failure;
  return ok({ liked: parsed.data.liked });
}

/** Notes that the member started playing a track in SONORA. Never blocks playback: callers ignore the result. */
export async function recordPlayAction(input: unknown): Promise<ActionResult> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;

  const parsed = trackRefSchema.safeParse(input);
  if (!parsed.success) return fail("validation_failed", "That is not a valid track.");

  const db = await createSupabaseServerClient();
  const result = await recordPlay(db, parsed.data);
  if (!result.ok) return result.failure;
  return ok();
}

/** Empties the member's recently played list. */
export async function clearRecentAction(): Promise<ActionResult> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;

  const db = await createSupabaseServerClient();
  const result = await clearRecent(db, who.userId);
  if (!result.ok) return result.failure;
  return ok();
}
