"use server";

import { createClient } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getSupabasePublicConfig, isSupabaseConfigured } from "@/config/env.public";
import { changePasswordAction } from "@/features/auth/actions";
import { errorState, type FormState } from "@/features/auth/form-state";
import { AUTH_MESSAGES, classifyAuthError } from "@/lib/auth/errors";
import { getEmailRedirectOrigin } from "@/lib/auth/origin";
import { createRateLimiter } from "@/lib/music/search/rate-limit";
import { logEvent } from "@/lib/observability/log";
import { clearAuthCookies, createSupabaseServerClient } from "@/lib/supabase/server";
import { firstErrors, loginFormSchema, forgotPasswordFormSchema } from "@/lib/validation/forms";
import { parseInput } from "@/lib/validation/parse";

import { ADMIN_LOGIN, adminLoginUrl, safeAdminNext } from "./access";
import { recordAdminAction } from "./audit";
import { getAdminVisitor } from "./guard";
import { isAdminRole } from "./roles";

/**
 * The Control Room's own actions. Sign-in is the same Supabase sign-in SONORA
 * uses (there is one account and one password per person); what makes someone
 * an administrator is their row in admin_roles, asked of the database.
 */

const NOT_CONFIGURED = "Accounts are not set up on this server yet.";
const NOT_SET_UP = "The Control Room is not set up on this server yet: database migration 24 has not been run.";

/** Tries from one address for one email. Kept in this server's memory, on top of Supabase's own limits. */
const signInLimiter = createRateLimiter({ windowMs: 10 * 60_000, max: 8 });
/** Every email change checks the current password, so it is limited like a password change. */
const emailChangeLimiter = createRateLimiter({ windowMs: 60_000, max: 5 });

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

export async function adminSignInAction(_previous: FormState | null, formData: FormData): Promise<FormState> {
  if (!isSupabaseConfigured()) return errorState(NOT_CONFIGURED);

  const values = { email: text(formData, "email") };
  const parsed = parseInput(loginFormSchema, { ...values, password: text(formData, "password"), remember: formData.get("remember") === "on" });
  if (!parsed.ok) return errorState("Check the highlighted fields.", { fieldErrors: firstErrors(parsed.error.fieldErrors), values });
  const { email, password, remember } = parsed.data;

  const address = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!signInLimiter.take(`${address}|${email.toLowerCase()}`, Date.now()).allowed) {
    return errorState("Too many tries. Wait ten minutes, then try again.", { values });
  }

  const supabase = await createSupabaseServerClient({ persistent: remember });
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  // Wrong password and unknown address get the same words on purpose. The log says which kind, never who.
  if (error) {
    logEvent("warn", "admin_sign_in_failed", { step: "password", code: error.code ?? "unknown" });
    return errorState(AUTH_MESSAGES[classifyAuthError(error)], { values });
  }

  const { data: role, error: roleError } = await supabase.rpc("admin_my_role");
  if (roleError) {
    logEvent("warn", "admin_sign_in_failed", { step: "role", code: roleError.code ?? "unknown" });
    return errorState(NOT_SET_UP, { values });
  }
  // A normal member who signs in here stays on this page, which then says their account has no admin access.
  if (!isAdminRole(role)) redirect(adminLoginUrl(safeAdminNext(text(formData, "next"))));

  await recordAdminAction(supabase, { action: "admin.sign_in" });
  redirect(safeAdminNext(text(formData, "next")));
}

export async function adminSignOutAction(): Promise<void> {
  if (isSupabaseConfigured()) {
    try {
      const supabase = await createSupabaseServerClient();
      await recordAdminAction(supabase, { action: "admin.sign_out" });
      await supabase.auth.signOut({ scope: "local" });
    } catch {
      // Fall through: the cookies are removed below either way.
    }
  }
  await clearAuthCookies();
  redirect(ADMIN_LOGIN);
}

/** The same password change as in SONORA's settings (it asks for the current one), noted in the audit log. */
export async function adminChangePasswordAction(previous: FormState | null, formData: FormData): Promise<FormState> {
  const { visitor } = await getAdminVisitor();
  if (visitor.kind !== "admin") return errorState(AUTH_MESSAGES.unauthenticated);
  const result = await changePasswordAction(previous, formData);
  if (result.status === "success") await recordAdminAction(await createSupabaseServerClient(), { action: "admin.password_changed" });
  return result;
}

/**
 * Asks Supabase to move the account to a new email address. Nothing changes
 * until the link(s) it emails are clicked. The administrator's role stays: it
 * belongs to the account, not to the address.
 */
export async function adminChangeEmailAction(_previous: FormState | null, formData: FormData): Promise<FormState> {
  if (!isSupabaseConfigured()) return errorState(NOT_CONFIGURED);
  const { visitor, user } = await getAdminVisitor();
  if (visitor.kind !== "admin" || !user) return errorState(AUTH_MESSAGES.unauthenticated);
  if (!emailChangeLimiter.take(user.id, Date.now()).allowed) return errorState("Too many tries. Wait a minute and try again. Your email was not changed.");

  const values = { email: text(formData, "email") };
  const parsed = parseInput(forgotPasswordFormSchema, values);
  if (!parsed.ok) return errorState("Enter a valid email address.", { fieldErrors: firstErrors(parsed.error.fieldErrors), values });
  const email = parsed.data.email;
  if (email.toLowerCase() === user.email.toLowerCase()) return errorState("That is already your email address.", { values });

  // Prove the person at the keyboard knows the password: an open session alone must not be able to move the account.
  const { url, publishableKey } = getSupabasePublicConfig();
  const verifier = createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { error: wrong } = await verifier.auth.signInWithPassword({ email: user.email, password: text(formData, "currentPassword") });
  if (wrong) {
    const kind = classifyAuthError(wrong);
    const message = kind === "invalid_credentials" ? "That is not your current password." : AUTH_MESSAGES[kind];
    return errorState(message, { fieldErrors: kind === "invalid_credentials" ? { currentPassword: message } : {}, values });
  }
  await verifier.auth.signOut({ scope: "local" });

  const supabase = await createSupabaseServerClient();
  const origin = await getEmailRedirectOrigin();
  const { error } = await supabase.auth.updateUser({ email }, { emailRedirectTo: `${origin}/auth/callback?next=/admin/settings` });
  if (error) {
    // An address that belongs to someone else is not announced.
    const taken = error.code === "email_exists" || error.code === "user_already_exists";
    return errorState(taken ? "That address cannot be used. Try another one." : AUTH_MESSAGES[classifyAuthError(error)], { values });
  }
  await recordAdminAction(supabase, { action: "admin.email_change_requested" });
  return {
    status: "success",
    message: "Check the inbox of your new address, and of your current one, and click the link in each. Your email changes only after that.",
  };
}
