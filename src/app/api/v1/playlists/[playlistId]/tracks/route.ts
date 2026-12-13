import type { NextRequest } from "next/server";

import { listPlaylistTracks } from "@/lib/playlists/db";
import { isUuid } from "@/lib/playlists/schema";
import { guardLibraryRequest } from "@/lib/music/search/route-guard";
import { respond } from "@/lib/music/spotify/route-guard";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, ok } from "@/lib/utils/result";

/**
 * GET /api/v1/playlists/<id>/tracks?cursor=
 *
 * A page (20) of the songs of a playlist the member may read, in playlist order:
 * only provider, provider id, place and date added. Details (title, artist,
 * cover) come from /api/v1/library/resolve. `cursor` is the offset of the next page.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ playlistId: string }> }) {
  const guard = await guardLibraryRequest(request);
  if (!guard.ok) return guard.response;

  const { playlistId } = await context.params;
  const id = playlistId.toLowerCase();
  const cursor = request.nextUrl.searchParams.get("cursor");
  if (!isUuid(id) || (cursor !== null && !/^\d{1,4}$/.test(cursor))) {
    return respond(fail("validation_failed", "That request was not understood."));
  }

  const db = await createSupabaseServerClient();
  const result = await listPlaylistTracks(db, id, cursor ? Number(cursor) : 0);
  if (!result.ok) return respond(result.failure);
  const { entries, nextOffset, total } = result.data;
  return respond(ok({ items: entries, nextCursor: nextOffset === null ? null : String(nextOffset), total }));
}
