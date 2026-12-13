import type { NextRequest } from "next/server";

import { getYouTubeConfig } from "@/config/env.server";
import { parseSearchRequest } from "@/lib/music/search/query";
import { guardMusicRequest, resolveSpotifyAccess } from "@/lib/music/search/route-guard";
import { searchProvider } from "@/lib/music/search/service";
import type { SpotifyCookie } from "@/lib/music/spotify/cookies";
import { respond } from "@/lib/music/spotify/route-guard";
import { fail, ok } from "@/lib/utils/result";

/**
 * GET /api/v1/music/search?source=spotify|youtube|sonora&type=track|artist|album|playlist&q=...&cursor=...
 *
 * One provider per request, so each source loads, fails and pages on its own.
 * Signed-in members only. Spotify is searched with the member's OWN Spotify
 * connection (read from their HttpOnly cookie on the server; the token never
 * reaches the page). YouTube uses SONORA's server-side key. Answers are passed
 * back and not stored. Expected situations (not connected, allowance used up,
 * coming soon) come back as 200 with a `status`, not as errors.
 */
export async function GET(request: NextRequest) {
  const parsed = parseSearchRequest(request.nextUrl.searchParams);
  if (!parsed.ok) return respond(fail("validation_failed", parsed.message));

  const guard = await guardMusicRequest(request);
  if (!guard.ok) return guard.response;

  let cookie: SpotifyCookie | undefined;
  const page = await searchProvider(parsed.request, {
    youtubeApiKey: getYouTubeConfig()?.apiKey ?? null,
    spotifyAccess: async () => {
      const resolved = await resolveSpotifyAccess(request, guard.user);
      cookie = resolved.cookie;
      return resolved.access;
    },
  });
  return respond(ok({ page }), cookie);
}
