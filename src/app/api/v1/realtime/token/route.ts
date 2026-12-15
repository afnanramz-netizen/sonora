import { NextResponse, type NextRequest } from "next/server";

import { isSupabaseConfigured } from "@/config/env.public";
import { isSameOriginRequest } from "@/lib/auth/csrf";
import { getAuthUser } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, httpStatusFor, ok } from "@/lib/utils/result";
import type { ActionResult } from "@/types/result";

function respond<T>(result: ActionResult<T>) {
  const status = result.ok ? 200 : httpStatusFor(result.error.code);
  return NextResponse.json(result, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * GET /api/v1/realtime/token
 *
 * Private live channels need the member's access token in the browser, while
 * SONORA keeps its session in HttpOnly cookies that page scripts cannot read.
 * This is the one place the access token is handed over. It is the member's OWN
 * short-lived token (about one hour), used only to join their rooms' private
 * channels, held in memory by the page and never written to storage. The
 * refresh token never leaves the cookie. See docs/MUSIC_SOURCES.md, section 5.
 *
 * Same-site requests from signed-in members only; never cached.
 */
export async function GET(request: NextRequest) {
  if (!isSupabaseConfigured()) return respond(fail("unavailable", "Accounts are not set up on this server yet."));
  if (!isSameOriginRequest(request.headers, request.nextUrl.host)) {
    return respond(fail("forbidden", "This request did not come from SONORA."));
  }
  // getUser() asks Supabase's auth server, so a revoked session gets no token.
  const user = await getAuthUser();
  if (!user) return respond(fail("unauthenticated", "Your session has ended. Sign in again to continue."));

  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  if (!session?.access_token || !session.expires_at) {
    return respond(fail("unauthenticated", "Your session has ended. Sign in again to continue."));
  }
  // `userId` lets the page check the token belongs to the person it is signed in as (it is their own id, which the page already has).
  return respond(ok({ accessToken: session.access_token, expiresAt: session.expires_at * 1000, userId: user.id }));
}
