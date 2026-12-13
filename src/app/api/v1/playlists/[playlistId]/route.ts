import type { NextRequest } from "next/server";

import { getPlaylist } from "@/lib/playlists/db";
import { isUuid } from "@/lib/playlists/schema";
import { guardLibraryRequest } from "@/lib/music/search/route-guard";
import { respond } from "@/lib/music/spotify/route-guard";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, ok } from "@/lib/utils/result";

/**
 * GET /api/v1/playlists/<id>
 *
 * One playlist the signed-in member may read: their own, a public one, or a
 * link-only one (the id is the link). A private playlist of someone else's gives
 * the same answer as one that does not exist.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ playlistId: string }> }) {
  const guard = await guardLibraryRequest(request);
  if (!guard.ok) return guard.response;

  const { playlistId } = await context.params;
  const id = playlistId.toLowerCase();
  if (!isUuid(id)) return respond(fail("not_found", "That playlist was not found."));

  const db = await createSupabaseServerClient();
  const result = await getPlaylist(db, id);
  if (!result.ok) return respond(result.failure);
  if (!result.data) return respond(fail("not_found", "That playlist was not found, or it is private."));
  return respond(ok(result.data));
}
