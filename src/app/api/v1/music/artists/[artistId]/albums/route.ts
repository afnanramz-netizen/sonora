import type { NextRequest } from "next/server";

import { handleArtistAlbums } from "@/lib/music/catalog/handlers";

/** GET /api/v1/music/artists/<spotify artist id>/albums?cursor= : the artist's albums, singles and EPs, 10 at a time. */
export async function GET(request: NextRequest, context: { params: Promise<{ artistId: string }> }) {
  const { artistId } = await context.params;
  return handleArtistAlbums(request, artistId);
}
