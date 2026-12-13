import type { NextRequest } from "next/server";

import { getYouTubeConfig } from "@/config/env.server";
import { emptyPage } from "@/lib/music/search/types";
import { guardMusicRequest } from "@/lib/music/search/route-guard";
import { fetchPopularMusic } from "@/lib/music/providers/youtube/popular";
import { respond } from "@/lib/music/spotify/route-guard";
import { ok } from "@/lib/utils/result";

/**
 * GET /api/v1/music/youtube/popular
 *
 * YouTube's own "most popular" chart for the Music category in one country
 * (YOUTUBE_REGION_CODE, default US), through the official Data API. Real data
 * from YouTube, kept in memory for an hour. Signed-in members only.
 */
export async function GET(request: NextRequest) {
  const guard = await guardMusicRequest(request);
  if (!guard.ok) return guard.response;

  const config = getYouTubeConfig();
  if (!config) {
    return respond(
      ok({
        page: emptyPage("youtube", "track", "not_configured", "YouTube is not switched on yet. It needs a YouTube Data API key on the server."),
        regionCode: null,
      }),
    );
  }
  const page = await fetchPopularMusic({ apiKey: config.apiKey, regionCode: config.regionCode });
  return respond(ok({ page, regionCode: config.regionCode }));
}
