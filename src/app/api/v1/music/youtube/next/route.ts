import type { NextRequest } from "next/server";

import { getYouTubeConfig } from "@/config/env.server";
import { fetchUpNext } from "@/lib/music/providers/youtube/up-next";
import { emptyPage } from "@/lib/music/search/types";
import { guardMusicRequest } from "@/lib/music/search/route-guard";
import { respond } from "@/lib/music/spotify/route-guard";
import { ok } from "@/lib/utils/result";

/**
 * GET /api/v1/music/youtube/next?videoId=…
 *
 * Songs to suggest after that one (see up-next.ts). Signed-in members only,
 * and counted against the same small per-minute allowance as searching.
 */
export async function GET(request: NextRequest) {
  const guard = await guardMusicRequest(request);
  if (!guard.ok) return guard.response;

  const config = getYouTubeConfig();
  if (!config) {
    return respond(ok({ page: emptyPage("youtube", "track", "not_configured", "YouTube is not switched on yet.") }));
  }
  const page = await fetchUpNext({ apiKey: config.apiKey, regionCode: config.regionCode, videoId: request.nextUrl.searchParams.get("videoId") ?? "" });
  return respond(ok({ page }));
}
