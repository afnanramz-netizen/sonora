import type { NextRequest } from "next/server";

import { SPOTIFY_TRACK_ID } from "@/lib/music/sources/queue-input";
import {
  failureForTrackLookup,
  fetchSpotifyTrack,
  getUsableAccessToken,
  guardSpotifyRequest,
  respond,
} from "@/lib/music/spotify/route-guard";
import { fail, ok } from "@/lib/utils/result";

/**
 * GET /api/v1/music/spotify/track?id=<22-character track id>
 *
 * Reads one track's name, artists and cover from Spotify, using the member's
 * own connection, so the shared queue (which stores only the id) can show it.
 * The answer is passed straight back to that member and is not stored.
 */
export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id") ?? "";
  if (!SPOTIFY_TRACK_ID.test(id)) return respond(fail("validation_failed", "That is not a Spotify track id."));

  const guard = await guardSpotifyRequest(request);
  if (!guard.ok) return guard.response;

  const token = await getUsableAccessToken(request, guard);
  if (!token.ok) return respond(token.failure, token.cookie);

  const lookup = await fetchSpotifyTrack(token.accessToken, id);
  if (!lookup.ok) return respond(failureForTrackLookup(lookup), token.cookie);
  return respond(ok({ track: lookup.track }), token.cookie);
}
