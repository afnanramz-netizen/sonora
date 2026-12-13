import type { NextRequest } from "next/server";

import { getUsableAccessToken, guardSpotifyRequest, respond } from "@/lib/music/spotify/route-guard";
import { ok } from "@/lib/utils/result";

/**
 * GET /api/v1/music/spotify/token
 *
 * Gives the member's own browser a short-lived (about one hour) Spotify access
 * token, because Spotify's web player needs one to run on the member's own
 * Spotify account. Only the access token is returned: the long-lived refresh
 * token never leaves the HttpOnly cookie. Same-site requests from signed-in
 * members only, never cached.
 */
export async function GET(request: NextRequest) {
  const guard = await guardSpotifyRequest(request);
  if (!guard.ok) return guard.response;

  const token = await getUsableAccessToken(request, guard);
  if (!token.ok) return respond(token.failure, token.cookie);
  return respond(ok({ accessToken: token.accessToken, expiresAt: token.expiresAt }), token.cookie);
}
