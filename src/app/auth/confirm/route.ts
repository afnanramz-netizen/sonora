import type { EmailOtpType } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";

import { isSupabaseConfigured } from "@/config/env.public";
import { safeNextPath } from "@/lib/auth/redirect";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Where the links in SONORA's emails land (confirm your address, reset your
 * password). The link carries a one-time token; this route trades it for a
 * session ON THE SERVER with Supabase's verifyOtp, so nothing the browser says
 * is trusted and the token never touches page scripts.
 *
 *   /auth/confirm?token_hash=...&type=email&next=/dashboard
 *   /auth/confirm?token_hash=...&type=recovery
 *
 * It works from any device or browser (unlike the code-exchange link handled in
 * /auth/callback, which needs the browser that asked for the email). That needs
 * the email templates in docs/SUPABASE_SETUP.md.
 */
const ALLOWED_TYPES: readonly EmailOtpType[] = ["signup", "email", "recovery", "email_change"];

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;

  const isRecovery = type === "recovery";
  const failure = isRecovery ? "/forgot-password?error=link_expired" : "/login?error=link_expired";

  if (!isSupabaseConfigured() || !tokenHash || !type || !ALLOWED_TYPES.includes(type)) {
    redirect(failure);
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
  if (error) redirect(failure);

  // A password-reset link always leads to the new-password page, whatever ?next= says.
  redirect(isRecovery ? "/reset-password" : safeNextPath(searchParams.get("next")));
}
