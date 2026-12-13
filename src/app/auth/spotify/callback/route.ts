import { timingSafeEqual } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import { getSpotifyConfig } from "@/config/env.server";
import { loginUrlWithNext, safeNextPath } from "@/lib/auth/redirect";
import { getAuthUser } from "@/lib/auth/session";
import { exchangeCodeForTokens } from "@/lib/music/spotify/api";
import { SPOTIFY_PENDING_COOKIE, applyTokenResponse, parsePending } from "@/lib/music/spotify/connection";
import { connectionCookie, expiredPendingCookie } from "@/lib/music/spotify/cookies";
import { checkSpotifyRedirectUri } from "@/lib/music/spotify/pkce";
import { applyCookie, cookieContextFor } from "@/lib/music/spotify/route-guard";
import { withSpotifyStatus, type SpotifyStatus } from "@/lib/music/spotify/status";

function sameText(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Step 2 of connecting Spotify: Spotify sends the member back here with a
 * one-time `code` and our `state`.
 *
 *   /auth/spotify/callback?code=...&state=...
 *   /auth/spotify/callback?error=access_denied&state=...
 *
 * The code is accepted only if: the member is signed in, the attempt was
 * started by THIS member in THIS browser (the pending cookie), the `state`
 * matches exactly, and the attempt is under ten minutes old. The code is then
 * swapped for tokens using the secret verifier (no client secret exists), and
 * the tokens go into an HttpOnly cookie. Nothing is stored on SONORA's servers.
 */
export async function GET(request: NextRequest) {
  const context = cookieContextFor(request);
  const finish = (path: string, connection?: Parameters<typeof connectionCookie>[0]) => {
    const response = NextResponse.redirect(new URL(path, request.url));
    // The one-time attempt is used up whatever happened.
    applyCookie(response, expiredPendingCookie(context));
    if (connection) applyCookie(response, connectionCookie(connection, context));
    response.headers.set("Cache-Control", "no-store");
    return response;
  };
  const failed = (next: string, status: SpotifyStatus = "error") => finish(withSpotifyStatus(next, status));

  const user = await getAuthUser();
  if (!user) return finish(loginUrlWithNext("/rooms"));

  const pending = parsePending(request.cookies.get(SPOTIFY_PENDING_COOKIE)?.value, Date.now());
  if (!pending || pending.uid !== user.id) return failed("/rooms");

  const next = safeNextPath(pending.next, "/rooms");
  const params = request.nextUrl.searchParams;

  // State first: nothing else in the address is trusted until it matches.
  if (!sameText(params.get("state") ?? "", pending.state)) return failed(next);

  const oauthError = params.get("error");
  if (oauthError) return failed(next, oauthError === "access_denied" ? "denied" : "error");

  const code = params.get("code");
  if (!code || code.length > 2048) return failed(next);

  const config = getSpotifyConfig();
  const redirect = config ? checkSpotifyRedirectUri(config.redirectUri) : null;
  if (!config || !redirect || !redirect.ok) return failed(next, "not_configured");

  let tokens;
  try {
    tokens = await exchangeCodeForTokens({
      clientId: config.clientId,
      redirectUri: redirect.uri,
      code,
      verifier: pending.verifier,
    });
  } catch {
    return failed(next);
  }

  const connection = applyTokenResponse(null, user.id, tokens, Date.now());
  if (!connection) return failed(next);
  return finish(withSpotifyStatus(next, "connected"), connection);
}
