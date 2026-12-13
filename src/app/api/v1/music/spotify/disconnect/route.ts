import type { NextRequest } from "next/server";

import { isSupabaseConfigured } from "@/config/env.public";
import { isSameOriginRequest } from "@/lib/auth/csrf";
import { getAuthUser } from "@/lib/auth/session";
import { expiredConnectionCookie } from "@/lib/music/spotify/cookies";
import { cookieContextFor, respond } from "@/lib/music/spotify/route-guard";
import { fail, ok } from "@/lib/utils/result";

/**
 * POST /api/v1/music/spotify/disconnect
 *
 * Removes the member's Spotify connection from their browser. SONORA keeps no
 * copy, so after this nothing about their Spotify account remains here. (They
 * can also remove SONORA's access from their Spotify account page.)
 */
export async function POST(request: NextRequest) {
  if (!isSupabaseConfigured()) return respond(fail("unavailable", "Accounts are not set up on this server yet."));
  if (!isSameOriginRequest(request.headers, request.nextUrl.host)) {
    return respond(fail("forbidden", "This request did not come from SONORA."));
  }
  if (!(await getAuthUser())) {
    return respond(fail("unauthenticated", "Your session has ended. Sign in again to continue."));
  }
  return respond(ok({ disconnected: true }), expiredConnectionCookie(cookieContextFor(request)));
}
