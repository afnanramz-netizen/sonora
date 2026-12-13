"use server";

import { revalidatePath } from "next/cache";

import { getSupabasePublicConfig, isSupabaseConfigured } from "@/config/env.public";
import { getAuthUser } from "@/lib/auth/session";
import { PROFILE_COLUMNS, toProfile, type ProfileRow } from "@/lib/profiles/profile";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, ok } from "@/lib/utils/result";
import { editProfileFormSchema } from "@/lib/validation/forms";
import { parseInput } from "@/lib/validation/parse";
import type { ActionResult } from "@/types/result";
import type { Profile } from "@/types/profile";

/**
 * Saves the signed-in person's own profile. Server-only: it re-checks who is
 * asking, re-validates every field, and writes with the visitor's own login, so
 * the database's Row Level Security makes it impossible to change anyone else's
 * row even if this code had a bug. The id of the row to change comes from the
 * verified login, never from anything the browser sends.
 */
export async function updateProfileAction(input: unknown): Promise<ActionResult<Profile>> {
  if (!isSupabaseConfigured()) {
    return fail("unavailable", "Accounts are not set up on this server yet.");
  }

  const user = await getAuthUser();
  if (!user) return fail("unauthenticated", "Your session has ended. Sign in again to continue.");

  const parsed = parseInput(editProfileFormSchema, input);
  if (!parsed.ok) return parsed;
  const { name, username, bio, favoriteGenres, listeningInterests } = parsed.data;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("profiles")
    .update({
      username,
      display_name: name,
      bio: bio === "" ? null : bio,
      favorite_genres: favoriteGenres,
      listening_interests: listeningInterests,
    })
    .eq("id", user.id)
    .select(PROFILE_COLUMNS)
    .maybeSingle<ProfileRow>();

  if (error) {
    // 23505 = unique violation: someone already has this username.
    if (error.code === "23505") {
      return fail("conflict", "That username is already taken.", {
        username: ["That username is already taken. Try another."],
      });
    }
    // 23514 = a database rule refused the value (the schema above should have caught it).
    if (error.code === "23514") {
      return fail("validation_failed", "One of the values is not allowed.");
    }
    return fail("internal", "Your profile could not be saved. Try again in a moment.");
  }
  if (!data) {
    // No row matched: the profile does not exist yet, or the policy hid it.
    return fail("not_found", "Your profile could not be found. Reload the page and try again.");
  }

  // Every page that shows the name or picture re-renders with the new values.
  revalidatePath("/", "layout");

  const { url } = getSupabasePublicConfig();
  return ok(toProfile(data, url));
}
