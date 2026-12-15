import "server-only";

import { NextResponse, type NextRequest } from "next/server";

import { isSupabaseConfigured } from "@/config/env.public";
import { getCookieSecret, getSpotifyConfig } from "@/config/env.server";
import { getAppUrl } from "@/config/site";
import { SESSION_ONLY_COOKIE, shouldUseSecureCookies } from "@/lib/auth/cookie-policy";
import { isSameOriginRequest } from "@/lib/auth/csrf";
import { getAuthUser, type AuthUser } from "@/lib/auth/session";
import { fail, httpStatusFor } from "@/lib/utils/result";
import type { ActionFailure, ActionResult } from "@/types/result";

import { fetchSpotifyTrack, type SpotifyTrackLookup } from "./api";
import { SPOTIFY_CONNECTION_COOKIE, parseConnection, type SpotifyConnection } from "./connection";
import {
  connectionCookie,
  expiredConnectionCookie,
  type CookieContext,
  type SpotifyCookie,
} from "./cookies";
import { checkSpotifyRedirectUri } from "./pkce";
import { ensureFreshConnection } from "./token-service";

/** Cookie settings for this request. */
export function cookieContextFor(request: NextRequest): CookieContext {
  return {
    secure: shouldUseSecureCookies(getAppUrl(), process.env.NODE_ENV),
    sessionOnly: request.cookies.has(SESSION_ONLY_COOKIE),
    secret: getCookieSecret(),
  };
}

/** Sets a Spotify cookie on a response. */
export function applyCookie(response: NextResponse, cookie: SpotifyCookie): void {
  const { name, value, ...options } = cookie;
  response.cookies.set(name, value, options);
}

/** JSON in the project's usual shape, never cached, with an optional cookie change. */
export function respond<T>(result: ActionResult<T>, cookie?: SpotifyCookie): NextResponse {
  const status = result.ok ? 200 : httpStatusFor(result.error.code);
  const response = NextResponse.json(result, { status, headers: { "Cache-Control": "no-store" } });
  if (cookie) applyCookie(response, cookie);
  return response;
}

export type SpotifyGuard =
  | {
      readonly ok: true;
      readonly user: AuthUser;
      readonly config: { clientId: string; redirectUri: string };
      readonly context: CookieContext;
    }
  | { readonly ok: false; readonly response: NextResponse };

/** Order of checks for every Spotify API route: same-site, signed in, set up. */
export async function guardSpotifyRequest(request: NextRequest): Promise<SpotifyGuard> {
  const refuse = (failure: ActionFailure) => ({ ok: false as const, response: respond(failure) });

  if (!isSupabaseConfigured()) return refuse(fail("unavailable", "Accounts are not set up on this server yet."));
  if (!isSameOriginRequest(request.headers, request.nextUrl.host)) {
    return refuse(fail("forbidden", "This request did not come from SONORA."));
  }
  const user = await getAuthUser();
  if (!user) return refuse(fail("unauthenticated", "Your session has ended. Sign in again to continue."));

  const config = getSpotifyConfig();
  if (!config || !checkSpotifyRedirectUri(config.redirectUri).ok) {
    return refuse(fail("unavailable", "Spotify is not set up on this server yet."));
  }
  return { ok: true, user, config, context: cookieContextFor(request) };
}

export type UsableToken =
  | { readonly ok: true; readonly accessToken: string; readonly expiresAt: number; readonly cookie?: SpotifyCookie }
  | {
      readonly ok: false;
      readonly failure: ActionFailure;
      /** Why, as a code (the search page tells these apart without reading sentences). */
      readonly reason: "not_connected" | "reconnect" | "unavailable";
      readonly cookie?: SpotifyCookie;
    };

/**
 * A working Spotify access token for this member, refreshing it if needed.
 * The caller must apply the returned `cookie` (a rewritten connection, or the
 * removal of one Spotify no longer accepts) to its response.
 */
export async function getUsableAccessToken(
  request: NextRequest,
  guard: Extract<SpotifyGuard, { ok: true }>,
): Promise<UsableToken> {
  const connection: SpotifyConnection | null = parseConnection(
    request.cookies.get(SPOTIFY_CONNECTION_COOKIE)?.value,
    guard.user.id,
    guard.context.secret,
  );
  if (!connection) {
    return {
      ok: false,
      failure: fail("not_found", "Spotify is not connected. Connect your account first."),
      reason: "not_connected",
    };
  }

  const fresh = await ensureFreshConnection({ connection, clientId: guard.config.clientId, nowMs: Date.now() });

  if (fresh.kind === "reconnect") {
    return {
      ok: false,
      failure: fail("not_found", "Your Spotify connection has ended. Connect again."),
      reason: "reconnect",
      cookie: expiredConnectionCookie(guard.context),
    };
  }
  if (fresh.kind === "temporary") {
    if (fresh.connection) {
      return { ok: true, accessToken: fresh.connection.accessToken, expiresAt: fresh.connection.accessExpiresAt };
    }
    return { ok: false, failure: fail("unavailable", "Spotify did not answer. Try again in a moment."), reason: "unavailable" };
  }
  return {
    ok: true,
    accessToken: fresh.connection.accessToken,
    expiresAt: fresh.connection.accessExpiresAt,
    cookie: fresh.changed ? connectionCookie(fresh.connection, guard.context) : undefined,
  };
}

/** The failure a track lookup should be reported as. */
export function failureForTrackLookup(lookup: Extract<SpotifyTrackLookup, { ok: false }>): ActionFailure {
  switch (lookup.reason) {
    case "invalid_id":
      return fail("validation_failed", "That is not a Spotify track id.");
    case "unauthorized":
      return fail("not_found", "Your Spotify connection has ended. Connect again.");
    case "forbidden":
      return fail(
        "forbidden",
        "Spotify did not allow this. The Spotify account may not be on the app's tester list, or may not have Premium.",
      );
    case "not_found":
      return fail("not_found", "Spotify could not find this track.");
    case "rate_limited":
      return fail("rate_limited", "Spotify asked SONORA to slow down. Try again in a moment.");
    case "unavailable":
      return fail("unavailable", "Spotify did not answer. Try again in a moment.");
  }
}

export { fetchSpotifyTrack };
