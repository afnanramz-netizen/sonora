import type { NextRequest } from "next/server";

import { parseTrackKey } from "@/lib/library/track-ref";
import { listMyPlaylists, playlistsContaining } from "@/lib/playlists/db";
import { guardLibraryRequest } from "@/lib/music/search/route-guard";
import { respond } from "@/lib/music/spotify/route-guard";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, ok } from "@/lib/utils/result";

/**
 * GET /api/v1/playlists[?containing=spotify:ID]
 *
 * The signed-in member's OWN playlists (never anyone else's, even public ones),
 * most recently changed first: id, name, description, visibility, number of songs.
 * With `containing`, also `containing`: the ids of those playlists that already
 * hold that song, so "add to playlist" can show what is already there.
 */
export async function GET(request: NextRequest) {
  const guard = await guardLibraryRequest(request);
  if (!guard.ok) return guard.response;

  const containingParam = request.nextUrl.searchParams.get("containing");
  const ref = containingParam === null ? null : parseTrackKey(containingParam);
  if (containingParam !== null && !ref) return respond(fail("validation_failed", "That request was not understood."));

  const db = await createSupabaseServerClient();
  const mine = await listMyPlaylists(db, guard.user.id);
  if (!mine.ok) return respond(mine.failure);

  if (!ref) return respond(ok({ items: mine.data }));
  const holding = await playlistsContaining(db, ref, mine.data.map((playlist) => playlist.id));
  if (!holding.ok) return respond(holding.failure);
  return respond(ok({ items: mine.data, containing: [...holding.data] }));
}
