import type { NextRequest } from "next/server";

import { handleAlbum } from "@/lib/music/catalog/handlers";

/** GET /api/v1/music/albums/<spotify album id> : cover, name, artists, release date and the song list, read from Spotify now. */
export async function GET(request: NextRequest, context: { params: Promise<{ albumId: string }> }) {
  const { albumId } = await context.params;
  return handleAlbum(request, albumId);
}
