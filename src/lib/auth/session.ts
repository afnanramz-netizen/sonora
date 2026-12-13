import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";

import { getSupabasePublicConfig, isSupabaseConfigured } from "@/config/env.public";
import { loginUrlWithNext } from "@/lib/auth/redirect";
import {
  PROFILE_COLUMNS,
  fallbackDisplayName,
  fallbackUsername,
  toProfile,
  type ProfileRow,
} from "@/lib/profiles/profile";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { Viewer } from "@/types/profile";

export interface AuthUser {
  id: string;
  email: string;
  emailVerified: boolean;
  /** The name typed at sign-up (account metadata), used only to repair a missing profile. */
  signupName: unknown;
}

/**
 * The signed-in user for THIS request, confirmed by Supabase's auth server, or
 * null. getUser() asks the auth server, so a session that was revoked (signed
 * out on another device, account removed) stops working immediately, which
 * reading the cookie alone could not tell us.
 *
 * Wrapped in cache(): pages, layouts and actions can all ask during one request
 * and only one network call is made.
 */
export const getAuthUser = cache(async (): Promise<AuthUser | null> => {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return {
    id: data.user.id,
    email: data.user.email ?? "",
    emailVerified: Boolean(data.user.email_confirmed_at),
    signupName: data.user.user_metadata?.full_name,
  };
});

function viewerFrom(user: AuthUser, profile: Viewer["profile"]): Viewer {
  return { id: user.id, email: user.email, emailVerified: user.emailVerified, profile };
}

/**
 * The signed-in person with their profile, or null. If the account has no
 * profile row (the database trigger normally makes it; this repairs the rare
 * miss), one is created for the user themselves, under the same Row Level
 * Security rules as any other write.
 */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const user = await getAuthUser();
  if (!user) return null;

  const { url } = getSupabasePublicConfig();
  const supabase = await createSupabaseServerClient();

  const { data: existing } = await supabase
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("id", user.id)
    .maybeSingle<ProfileRow>();

  if (existing) {
    return viewerFrom(user, toProfile(existing, url));
  }

  // Self-heal: this user has no profile yet.
  const { data: created } = await supabase
    .from("profiles")
    .insert({
      id: user.id,
      username: fallbackUsername(user.id),
      display_name: fallbackDisplayName(user.signupName),
    })
    .select(PROFILE_COLUMNS)
    .maybeSingle<ProfileRow>();

  if (created) {
    return viewerFrom(user, toProfile(created, url));
  }

  // The insert lost a race with the trigger, or was refused: read once more.
  const { data: retry } = await supabase
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("id", user.id)
    .maybeSingle<ProfileRow>();
  return retry ? viewerFrom(user, toProfile(retry, url)) : null;
});

/**
 * For pages and layouts that need a signed-in person: returns the viewer or
 * sends the visitor to sign in (remembering where they were going).
 */
export async function requireViewer(returnTo?: string): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) redirect(loginUrlWithNext(returnTo ?? "/dashboard"));
  return viewer;
}
