"use server";

import { createClient } from "@supabase/supabase-js";
import { redirect } from "next/navigation";

import { getSupabasePublicConfig, isSupabaseConfigured } from "@/config/env.public";
import { AUTH_MESSAGES, classifyAuthError } from "@/lib/auth/errors";
import { getEmailRedirectOrigin } from "@/lib/auth/origin";
import { safeNextPath } from "@/lib/auth/redirect";
import { getAuthUser } from "@/lib/auth/session";
import { createRateLimiter } from "@/lib/music/search/rate-limit";
import { logEvent } from "@/lib/observability/log";
import { takeShared } from "@/lib/rate-limit/shared";
import { clearAuthCookies, createSupabaseServerClient } from "@/lib/supabase/server";
import {
  changePasswordFormSchema,
  firstErrors,
  forgotPasswordFormSchema,
  loginFormSchema,
  resendVerificationSchema,
  resetPasswordFormSchema,
  signupFormSchema,
} from "@/lib/validation/forms";
import { parseInput } from "@/lib/validation/parse";

import { errorState, type FormState } from "./form-state";

/**
 * Every function here runs ONLY on the server, where the visitor cannot change
 * the code. Each one follows the same order (docs/SECURITY_PLAN.md):
 *   1. is the service configured?   2. validate the input again (never trust the
 *   browser)   3. check who is asking (when it needs a login)   4. act.
 * Passwords are used once and never returned, logged or stored by SONORA.
 *
 * Next.js also checks the Origin header of every Server Action call, which is
 * the protection against cross-site request forgery.
 */

const NOT_CONFIGURED =
  "Accounts are not set up on this server yet. The site owner needs to add the Supabase settings.";

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

function checkbox(formData: FormData, name: string): boolean {
  return formData.get(name) === "on";
}

// ---------------------------------------------------------------------------
// Sign up
// ---------------------------------------------------------------------------

export type SignUpOutcome = { kind: "verification_sent"; email: string };

export async function signUpAction(
  _previous: FormState<SignUpOutcome> | null,
  formData: FormData,
): Promise<FormState<SignUpOutcome>> {
  if (!isSupabaseConfigured()) return errorState(NOT_CONFIGURED);

  const values = { name: text(formData, "name"), email: text(formData, "email") };
  const parsed = parseInput(signupFormSchema, {
    ...values,
    password: text(formData, "password"),
    confirmPassword: text(formData, "confirmPassword"),
    acceptTerms: checkbox(formData, "acceptTerms"),
  });
  if (!parsed.ok) {
    return errorState("Check the highlighted fields.", {
      fieldErrors: firstErrors(parsed.error.fieldErrors),
      values,
    });
  }
  const { name, email, password } = parsed.data;

  const supabase = await createSupabaseServerClient();
  const origin = await getEmailRedirectOrigin();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      // Stored as account metadata; the database trigger turns it into the profile.
      data: { full_name: name },
      emailRedirectTo: `${origin}/auth/callback?next=/dashboard`,
    },
  });

  if (error) {
    const kind = classifyAuthError(error);
    // An address that already has an account must look the same as a new one
    // (otherwise sign-up reveals who is registered), so it gets the same screen.
    if (error.code === "user_already_exists" || error.code === "email_exists") {
      return { status: "success", outcome: { kind: "verification_sent", email } };
    }
    if (kind === "weak_password") {
      return errorState(AUTH_MESSAGES.weak_password, {
        fieldErrors: { password: AUTH_MESSAGES.weak_password },
        values,
      });
    }
    return errorState(AUTH_MESSAGES[kind], { values });
  }

  // The project is set to sign people in without confirming the address:
  // there is already a session. (The security plan requires confirmation on.)
  if (data.session) redirect("/dashboard");

  return { status: "success", outcome: { kind: "verification_sent", email } };
}

// ---------------------------------------------------------------------------
// Resend the verification email
// ---------------------------------------------------------------------------

export async function resendVerificationAction(
  _previous: FormState | null,
  formData: FormData,
): Promise<FormState> {
  if (!isSupabaseConfigured()) return errorState(NOT_CONFIGURED);

  const parsed = parseInput(resendVerificationSchema, { email: text(formData, "email") });
  if (!parsed.ok) return errorState("Enter a valid email address.");

  const supabase = await createSupabaseServerClient();
  const origin = await getEmailRedirectOrigin();
  const { error } = await supabase.auth.resend({
    type: "signup",
    email: parsed.data.email,
    options: { emailRedirectTo: `${origin}/auth/callback?next=/dashboard` },
  });

  if (error) {
    const kind = classifyAuthError(error);
    if (kind === "rate_limited" || kind === "email_rate_limited" || kind === "unavailable") {
      return errorState(AUTH_MESSAGES[kind]);
    }
    // Any other answer looks like success, so this cannot be used to probe for accounts.
    // The error CODE (never the address) is logged so the site owner can diagnose email setup.
    logEvent("warn", "auth_email_failed", { op: "resend_verification", code: error.code ?? error.status ?? "unknown" });
  }
  return {
    status: "success",
    message: "If that address is waiting for confirmation, a new link is on its way.",
  };
}

// ---------------------------------------------------------------------------
// Sign in
// ---------------------------------------------------------------------------

export type SignInOutcome = { kind: "unverified"; email: string };

export async function signInAction(
  _previous: FormState<SignInOutcome> | null,
  formData: FormData,
): Promise<FormState<SignInOutcome>> {
  if (!isSupabaseConfigured()) return errorState(NOT_CONFIGURED);

  const values = { email: text(formData, "email") };
  const parsed = parseInput(loginFormSchema, {
    ...values,
    password: text(formData, "password"),
    remember: checkbox(formData, "remember"),
  });
  if (!parsed.ok) {
    return errorState("Check the highlighted fields.", {
      fieldErrors: firstErrors(parsed.error.fieldErrors),
      values,
    });
  }
  const { email, password, remember } = parsed.data;

  // `persistent` records the "Remember me" choice for this browser.
  const supabase = await createSupabaseServerClient({ persistent: remember });
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    const kind = classifyAuthError(error);
    if (kind === "email_not_confirmed") {
      return {
        status: "error",
        message: AUTH_MESSAGES.email_not_confirmed,
        values,
        outcome: { kind: "unverified", email },
      };
    }
    // "No such account" and "wrong password" get the same words on purpose.
    return errorState(AUTH_MESSAGES[kind], { values });
  }

  // Only same-site paths are accepted, so a crafted ?next= cannot send people elsewhere.
  redirect(safeNextPath(text(formData, "next")));
}

// ---------------------------------------------------------------------------
// Sign out
// ---------------------------------------------------------------------------

/**
 * Ends the session. With `scope=all` in the form it signs out every device,
 * otherwise only this browser. Always finishes by clearing this browser's
 * cookies, even if Supabase could not be reached.
 */
export async function signOutAction(formData?: FormData): Promise<void> {
  if (isSupabaseConfigured()) {
    const everywhere = formData?.get("scope") === "all";
    try {
      const supabase = await createSupabaseServerClient();
      await supabase.auth.signOut({ scope: everywhere ? "global" : "local" });
    } catch {
      // Fall through: the cookies are removed below either way.
    }
  }
  await clearAuthCookies();
  redirect("/");
}

// ---------------------------------------------------------------------------
// Forgot password
// ---------------------------------------------------------------------------

export async function requestPasswordResetAction(
  _previous: FormState | null,
  formData: FormData,
): Promise<FormState> {
  if (!isSupabaseConfigured()) return errorState(NOT_CONFIGURED);

  const values = { email: text(formData, "email") };
  const parsed = parseInput(forgotPasswordFormSchema, values);
  if (!parsed.ok) {
    return errorState("Enter a valid email address.", {
      fieldErrors: firstErrors(parsed.error.fieldErrors),
      values,
    });
  }

  const supabase = await createSupabaseServerClient();
  const origin = await getEmailRedirectOrigin();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${origin}/auth/callback?next=/reset-password`,
  });

  if (error) {
    const kind = classifyAuthError(error);
    if (kind === "rate_limited" || kind === "email_rate_limited" || kind === "unavailable") {
      return errorState(AUTH_MESSAGES[kind], { values });
    }
    logEvent("warn", "auth_email_failed", { op: "password_reset", code: error.code ?? error.status ?? "unknown" });
  }
  // Same answer whether or not the address has an account.
  return {
    status: "success",
    message:
      "If there is an account for that address, a reset link is on its way. It works once and expires soon.",
    values: { email: parsed.data.email },
  };
}

// ---------------------------------------------------------------------------
// Reset password (after following the emailed link)
// ---------------------------------------------------------------------------

export type ResetOutcome = { kind: "password_updated" };

export async function resetPasswordAction(
  _previous: FormState<ResetOutcome> | null,
  formData: FormData,
): Promise<FormState<ResetOutcome>> {
  if (!isSupabaseConfigured()) return errorState(NOT_CONFIGURED);

  // The emailed link was verified by Supabase on the server (src/app/auth/confirm)
  // and turned into a session. Trust that, never anything the browser says.
  const user = await getAuthUser();
  if (!user) return errorState(AUTH_MESSAGES.link_expired);

  const parsed = parseInput(resetPasswordFormSchema, {
    password: text(formData, "password"),
    confirmPassword: text(formData, "confirmPassword"),
  });
  if (!parsed.ok) {
    return errorState("Check the highlighted fields.", {
      fieldErrors: firstErrors(parsed.error.fieldErrors),
    });
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    const kind = classifyAuthError(error);
    if (kind === "weak_password" || kind === "same_password") {
      return errorState(AUTH_MESSAGES[kind], { fieldErrors: { password: AUTH_MESSAGES[kind] } });
    }
    return errorState(AUTH_MESSAGES[kind]);
  }

  // A reset usually means "someone else might have my password": end every other session.
  await supabase.auth.signOut({ scope: "others" });
  return { status: "success", outcome: { kind: "password_updated" } };
}

// ---------------------------------------------------------------------------
// Change password (Settings, while signed in)
// ---------------------------------------------------------------------------

/**
 * Five tries a minute for each person: every try checks the current password, so an open session must not be a way
 * to guess it (the same limit as deleting the account).
 */
const passwordCheckLimiter = createRateLimiter({ windowMs: 60_000, max: 5 });

export async function changePasswordAction(
  _previous: FormState | null,
  formData: FormData,
): Promise<FormState> {
  if (!isSupabaseConfigured()) return errorState(NOT_CONFIGURED);

  const user = await getAuthUser();
  if (!user) return errorState(AUTH_MESSAGES.unauthenticated);

  const taken = await takeShared("member_action", user.id, passwordCheckLimiter);
  if (!taken.allowed) return errorState("Too many tries. Wait a minute and try again. Your password was not changed.");

  const parsed = parseInput(changePasswordFormSchema, {
    currentPassword: text(formData, "currentPassword"),
    password: text(formData, "password"),
    confirmPassword: text(formData, "confirmPassword"),
  });
  if (!parsed.ok) {
    return errorState("Check the highlighted fields.", {
      fieldErrors: firstErrors(parsed.error.fieldErrors),
    });
  }

  // Prove the person at the keyboard knows the current password (a stolen,
  // still-open session alone is not enough). This uses a throw-away client that
  // keeps nothing, so it does not touch the real session cookies.
  const { url, publishableKey } = getSupabasePublicConfig();
  const verifier = createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error: verifyError } = await verifier.auth.signInWithPassword({
    email: user.email,
    password: parsed.data.currentPassword,
  });
  if (verifyError) {
    const kind = classifyAuthError(verifyError);
    if (kind === "invalid_credentials") {
      return errorState("That is not your current password.", {
        fieldErrors: { currentPassword: "That is not your current password." },
      });
    }
    return errorState(AUTH_MESSAGES[kind]);
  }
  await verifier.auth.signOut({ scope: "local" });

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    const kind = classifyAuthError(error);
    if (kind === "weak_password" || kind === "same_password") {
      return errorState(AUTH_MESSAGES[kind], { fieldErrors: { password: AUTH_MESSAGES[kind] } });
    }
    return errorState(AUTH_MESSAGES[kind]);
  }

  // Other devices must sign in again with the new password; this one stays signed in.
  await supabase.auth.signOut({ scope: "others" });
  return {
    status: "success",
    message: "Password updated. Other devices have been signed out.",
  };
}
