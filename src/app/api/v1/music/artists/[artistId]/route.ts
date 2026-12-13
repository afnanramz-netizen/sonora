import type { NextRequest } from "next/server";

import { handleArtist } from "@/lib/music/catalog/handlers";

/**
 * GET /api/v1/music/artists/<spotify artist id>
 *
 * An artist's name and picture, read from Spotify with the member's own
 * connection. Spotify offers no biography or popular songs, so none are sent.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ artistId: string }> }) {
  const { artistId } = await context.params;
  return handleArtist(request, artistId);
}
