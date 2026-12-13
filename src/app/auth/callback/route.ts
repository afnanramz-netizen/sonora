import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";

import { isSupabaseConfigured } from "@/config/env.public";
import { safeNextPath } from "@/lib/auth/redirect";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * The second kind of email link: Supabase's own address checks the token, then
 * sends the person here with a one-time `code`. The code is exchanged for a
 * session on the server. This only works in the SAME browser that asked for the
 * email (the browser holds the matching secret), which is why the token-hash
 * route in /auth/confirm is the recommended setup.
 *
 *   /auth/callback?code=...&next=/dashboard
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const next = safeNextPath(searchParams.get("next"));
  const isRecovery = next === "/reset-password";
  const failure = isRecovery ? "/forgot-password?error=link_expired" : "/login?error=link_expired";

  const code = searchParams.get("code");
  // Supabase reports a used or expired link as ?error_code=otp_expired.
  if (!isSupabaseConfigured() || !code || searchParams.get("error_code")) {
    redirect(failure);
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) redirect(failure);

  redirect(next);
}
