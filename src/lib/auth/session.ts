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
const getIdentity = cache(async (): Promise<AuthUser | null> => {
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

/**
 * An administrator can suspend or deactivate an account (Control Room, user management). Such a person is still a
 * real, signed-in account to the auth server, but SONORA treats them as NOT signed in everywhere that matters: pages,
 * Server Actions and API routes all ask getAuthUser, so one check covers them. The sign-in page for the restricted
 * (/account-restricted) asks getRestriction instead, to say why.
 */
export interface AccountRestriction {
  readonly state: "suspended" | "deactivated";
  /** When a suspension ends; null for a deactivation. */
  readonly until: string | null;
}

const RESTRICTION_REMEMBERED_MS = 15_000;
const remembered = new Map<string, { at: number; restriction: AccountRestriction | null }>();

/**
 * The signed-in person's own restriction, or null. Asked of the database through my_account_state() (the person can only
 * ask about themselves). Remembered for 15 seconds per server so a busy page does not ask on every request: a suspension
 * therefore bites within 15 seconds. If the database cannot answer (or has not had migration 26 run yet) the person is
 * NOT locked out: the app would be failing in other ways at that moment anyway, and a gate that locks everyone out on a
 * hiccup is worse than one that lets a suspended person through for a moment. That choice is written down in
 * docs/USER_MANAGEMENT_ARCHITECTURE.md.
 */
export const getRestriction = cache(async (): Promise<AccountRestriction | null> => {
  const identity = await getIdentity();
  if (!identity) return null;
  const hit = remembered.get(identity.id);
  const now = Date.now();
  if (hit && now - hit.at < RESTRICTION_REMEMBERED_MS) return hit.restriction;
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("my_account_state");
    if (error) return null;
    const row = Array.isArray(data) ? (data[0] as { state?: unknown; until?: unknown } | undefined) : undefined;
    const state = row?.state;
    const restriction: AccountRestriction | null =
      state === "suspended" || state === "deactivated" ? { state, until: typeof row?.until === "string" ? row.until : null } : null;
    if (remembered.size > 2000) remembered.clear();
    remembered.set(identity.id, { at: now, restriction });
    return restriction;
  } catch {
    return null;
  }
});

export const getAuthUser = cache(async (): Promise<AuthUser | null> => {
  const identity = await getIdentity();
  if (!identity) return null;
  return (await getRestriction()) ? null : identity;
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
  if (!viewer) {
    // A suspended or deactivated person is sent to a page that says so, not to a sign-in page they would only bounce off.
    if (await getRestriction()) redirect("/account-restricted");
    redirect(loginUrlWithNext(returnTo ?? "/dashboard"));
  }
  return viewer;
}
