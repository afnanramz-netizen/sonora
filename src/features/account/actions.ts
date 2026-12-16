"use server";

import { createClient } from "@supabase/supabase-js";
import { redirect } from "next/navigation";

import { getSupabasePublicConfig, isSupabaseConfigured } from "@/config/env.public";
import { errorState, type FormState } from "@/features/auth/form-state";
import { AUTH_MESSAGES, classifyAuthError } from "@/lib/auth/errors";
import { getAuthUser } from "@/lib/auth/session";
import { deleteAccountFailure } from "@/lib/account/failures";
import { removeAccountFiles, type FileCleanupClient } from "@/lib/account/files";
import { deleteAccountFormSchema } from "@/lib/account/schemas";
import { createRateLimiter } from "@/lib/music/search/rate-limit";
import { logEvent } from "@/lib/observability/log";
import { takeShared } from "@/lib/rate-limit/shared";
import { clearAuthCookies, createSupabaseServerClient } from "@/lib/supabase/server";
import { firstErrors } from "@/lib/validation/forms";
import { parseInput } from "@/lib/validation/parse";

/**
 * Deleting your own account (Phase 12B). The order matters and each step can stop the whole thing:
 *
 *   1. configured, signed in (checked here, never trusted from the browser), allowance;
 *   2. the form checked again: password, typed username, the tick;
 *   3. the typed username must be the signed-in person's own (BEFORE anything is removed);
 *   4. the password is checked with a throw-away client (so a stolen open session is not enough);
 *   5. the person's files are removed through Storage, with their own login. If any removal fails
 *      the account is NOT deleted and they are told;
 *   6. the database function public.delete_my_account runs (it asks for the username again and for a
 *      sign-in in the last 10 minutes, which step 4 just caused) and removes everything that depends
 *      on the account;
 *   7. this browser's cookies are cleared and the person lands on a plain confirmation page.
 *
 * Passwords are used once and never returned, logged or stored.
 */

const NOT_CONFIGURED = "Accounts are not set up on this server yet.";
/** Five attempts a minute: each one checks a password, so this must not be a way to guess one. */
const attemptLimiter = createRateLimiter({ windowMs: 60_000, max: 5 });

export async function deleteAccountAction(_previous: FormState | null, formData: FormData): Promise<FormState> {
  if (!isSupabaseConfigured()) return errorState(NOT_CONFIGURED);

  const user = await getAuthUser();
  if (!user) return errorState(AUTH_MESSAGES.unauthenticated);

  const taken = await takeShared("member_action", user.id, attemptLimiter);
  if (!taken.allowed) return errorState("Too many tries. Wait a minute and try again. Nothing was deleted.");

  const field = (name: string) => {
    const value = formData.get(name);
    return typeof value === "string" ? value : "";
  };
  const parsed = parseInput(deleteAccountFormSchema, {
    currentPassword: field("currentPassword"),
    confirmUsername: field("confirmUsername"),
    acknowledge: formData.get("acknowledge") === "on",
  });
  if (!parsed.ok) return errorState("Check the highlighted fields.", { fieldErrors: firstErrors(parsed.error.fieldErrors) });

  const supabase = await createSupabaseServerClient();

  // The typed username must be this person's own, before anything is touched.
  const { data: profile, error: profileError } = await supabase.from("profiles").select("username").eq("id", user.id).maybeSingle<{ username: string }>();
  if (profileError || !profile) return errorState("Your account could not be checked. Nothing was deleted. Try again in a moment.");
  if (parsed.data.confirmUsername.trim().replace(/^@/, "").toLowerCase() !== profile.username.toLowerCase()) {
    return errorState("That is not your username.", { fieldErrors: { confirmUsername: "That is not your username." } });
  }

  // The password, checked with a client that keeps nothing (it does not touch this browser's session).
  const { url, publishableKey } = getSupabasePublicConfig();
  const verifier = createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { error: verifyError } = await verifier.auth.signInWithPassword({ email: user.email, password: parsed.data.currentPassword });
  if (verifyError) {
    const kind = classifyAuthError(verifyError);
    if (kind === "invalid_credentials") {
      return errorState("That is not your password.", { fieldErrors: { currentPassword: "That is not your password." } });
    }
    return errorState(AUTH_MESSAGES[kind]);
  }
  await verifier.auth.signOut({ scope: "local" });

  // Files first: Storage cannot be emptied from the database. A failure here stops everything.
  const files = await removeAccountFiles(supabase as unknown as FileCleanupClient, user.id);
  if (!files.ok) {
    logEvent("warn", "account_delete_stopped", { step: "files", reason: files.reason });
    return errorState(
      files.reason === "not_set_up"
        ? "Deleting an account is not available yet on this server."
        : "Your files could not all be removed, so your account was not deleted. Try again in a moment.",
    );
  }

  const { error } = await supabase.rpc("delete_my_account", { p_username: profile.username });
  if (error) {
    const failure = deleteAccountFailure(error);
    logEvent("warn", "account_delete_stopped", { step: "database", code: error.code ?? "unknown" });
    const note = files.removed > 0 ? " Some of your files may already have been removed." : "";
    return errorState(failure.error.message + note, failure.error.fieldErrors ? { fieldErrors: firstErrors(failure.error.fieldErrors) } : undefined);
  }

  // Done: the account no longer exists. End this browser's session (Supabase may already refuse; the cookies go either way).
  try {
    await supabase.auth.signOut({ scope: "local" });
  } catch {
    // The session is already gone with the account.
  }
  await clearAuthCookies();
  logEvent("info", "account_deleted", {});
  redirect("/account-deleted");
}
