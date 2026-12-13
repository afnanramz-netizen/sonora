import type { NextRequest } from "next/server";

import { getYouTubeConfig } from "@/config/env.server";
import { LIBRARY_PAGE_SIZE, parseTrackKeys } from "@/lib/library/track-ref";
import { resolveTracks } from "@/lib/music/library/resolve";
import { guardLibraryRequest, resolveSpotifyAccess } from "@/lib/music/search/route-guard";
import type { SpotifyCookie } from "@/lib/music/spotify/cookies";
import { respond } from "@/lib/music/spotify/route-guard";
import { fail, ok } from "@/lib/utils/result";

/**
 * GET /api/v1/library/resolve?items=spotify:ID,youtube:ID,...  (up to 20)
 *
 * Reads the CURRENT title, artists, cover and length of saved tracks from
 * Spotify (with the member's own connection) and YouTube (with the server's key).
 * SONORA stores only ids, so this is how a saved song becomes something to show.
 * Answers go straight to the member and are not stored. One entry per id asked,
 * in order, each with a status and, when it could not be read, a plain sentence.
 */
export async function GET(request: NextRequest) {
  const guard = await guardLibraryRequest(request);
  if (!guard.ok) return guard.response;

  const refs = parseTrackKeys(request.nextUrl.searchParams.get("items") ?? "", LIBRARY_PAGE_SIZE);
  if (!refs) return respond(fail("validation_failed", "That request was not understood."));
  if (refs.length === 0) return respond(ok({ results: [] }));

  let cookie: SpotifyCookie | undefined;
  const results = await resolveTracks(refs, {
    youtubeApiKey: getYouTubeConfig()?.apiKey ?? null,
    spotifyAccess: async () => {
      const resolved = await resolveSpotifyAccess(request, guard.user);
      cookie = resolved.cookie;
      return resolved.access;
    },
  });
  return respond(ok({ results }), cookie);
}
