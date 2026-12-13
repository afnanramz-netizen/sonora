import { NextResponse, type NextRequest } from "next/server";

import { getSpotifyConfig } from "@/config/env.server";
import { getAuthUser } from "@/lib/auth/session";
import { loginUrlWithNext, safeNextPath } from "@/lib/auth/redirect";
import { pendingCookie } from "@/lib/music/spotify/cookies";
import {
  buildAuthorizeUrl,
  checkSpotifyRedirectUri,
  codeChallengeFor,
  generateCodeVerifier,
  generateState,
} from "@/lib/music/spotify/pkce";
import { applyCookie, cookieContextFor } from "@/lib/music/spotify/route-guard";
import { withSpotifyStatus } from "@/lib/music/spotify/status";

/**
 * Step 1 of connecting Spotify (Authorization Code with PKCE):
 *   GET /auth/spotify/start?next=/rooms/<id>
 *
 * Only a signed-in SONORA member can start. A fresh one-time verifier and
 * `state` are made, kept in a short-lived HttpOnly cookie that is only ever
 * sent back to /auth/spotify/callback, and the member is sent to Spotify's
 * own approval page. SONORA never sees their Spotify password.
 */
export async function GET(request: NextRequest) {
  const next = safeNextPath(request.nextUrl.searchParams.get("next"), "/rooms");
  const go = (path: string) => NextResponse.redirect(new URL(path, request.url));

  const user = await getAuthUser();
  if (!user) return go(loginUrlWithNext(next));

  const config = getSpotifyConfig();
  const redirect = config ? checkSpotifyRedirectUri(config.redirectUri) : null;
  if (!config || !redirect || !redirect.ok) return go(withSpotifyStatus(next, "not_configured"));

  const verifier = generateCodeVerifier();
  const state = generateState();
  const authorizeUrl = buildAuthorizeUrl({
    clientId: config.clientId,
    redirectUri: redirect.uri,
    state,
    codeChallenge: codeChallengeFor(verifier),
  });

  const response = NextResponse.redirect(authorizeUrl);
  applyCookie(
    response,
    pendingCookie({ v: 1, uid: user.id, state, verifier, next, createdAt: Date.now() }, cookieContextFor(request)),
  );
  response.headers.set("Cache-Control", "no-store");
  return response;
}
