import "server-only";

import type { NextRequest, NextResponse } from "next/server";

import { isSupabaseConfigured } from "@/config/env.public";
import { getSpotifyConfig } from "@/config/env.server";
import { isSameOriginRequest } from "@/lib/auth/csrf";
import { getAuthUser, type AuthUser } from "@/lib/auth/session";
import { checkSpotifyRedirectUri } from "@/lib/music/spotify/pkce";
import { cookieContextFor, getUsableAccessToken, respond } from "@/lib/music/spotify/route-guard";
import type { SpotifyCookie } from "@/lib/music/spotify/cookies";
import { fail } from "@/lib/utils/result";

import { takeShared, type ApiBucket } from "@/lib/rate-limit/shared";

import { createRateLimiter } from "./rate-limit";
import type { SpotifyAccess } from "./service";

/** At most this many searches a minute per member (YouTube's daily allowance is small). */
const searchLimiter = createRateLimiter({ windowMs: 60_000, max: 40 });
/** Library reads are cheaper (the database) but each page may ask Spotify for up to 20 tracks. */
const libraryLimiter = createRateLimiter({ windowMs: 60_000, max: 120 });

export type MusicGuard =
  | { readonly ok: true; readonly user: AuthUser }
  | { readonly ok: false; readonly response: NextResponse };

async function guardWith(request: NextRequest, limiter: ReturnType<typeof createRateLimiter>, bucket: ApiBucket, tooFast: string): Promise<MusicGuard> {
  const refuse = (response: NextResponse) => ({ ok: false as const, response });

  if (!isSupabaseConfigured()) return refuse(respond(fail("unavailable", "Accounts are not set up on this server yet.")));
  if (!isSameOriginRequest(request.headers, request.nextUrl.host)) {
    return refuse(respond(fail("forbidden", "This request did not come from SONORA.")));
  }
  const user = await getAuthUser();
  if (!user) return refuse(respond(fail("unauthenticated", "Your session has ended. Sign in again to continue.")));

  const taken = await takeShared(bucket, user.id, limiter);
  if (!taken.allowed) {
    const response = respond(fail("rate_limited", tooFast));
    response.headers.set("Retry-After", String(taken.retryAfterSec));
    return refuse(response);
  }
  return { ok: true, user };
}

/** Same-site, signed in, and not hammering. Order matters: the cheap refusals come first. */
export function guardMusicRequest(request: NextRequest): Promise<MusicGuard> {
  return guardWith(request, searchLimiter, "music_search", "You are searching very fast. Wait a moment and try again.");
}

/** The same checks for the member's own library routes, with their own allowance. */
export function guardLibraryRequest(request: NextRequest): Promise<MusicGuard> {
  return guardWith(request, libraryLimiter, "library_read", "You are opening your library very fast. Wait a moment and try again.");
}

/** The member's Spotify access for a search, plus any cookie change to send back. */
export async function resolveSpotifyAccess(
  request: NextRequest,
  user: AuthUser,
): Promise<{ access: SpotifyAccess; cookie?: SpotifyCookie }> {
  const config = getSpotifyConfig();
  if (!config || !checkSpotifyRedirectUri(config.redirectUri).ok) return { access: { kind: "not_configured" } };

  const token = await getUsableAccessToken(request, {
    ok: true,
    user,
    config,
    context: cookieContextFor(request),
  });
  if (token.ok) return { access: { kind: "ok", accessToken: token.accessToken }, cookie: token.cookie };

  return { access: { kind: token.reason }, cookie: token.cookie };
}
