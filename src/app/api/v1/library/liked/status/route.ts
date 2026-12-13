import type { NextRequest } from "next/server";

import { likedAmong } from "@/lib/library/db";
import { parseTrackKeys, trackKey } from "@/lib/library/track-ref";
import { guardLibraryRequest } from "@/lib/music/search/route-guard";
import { respond } from "@/lib/music/spotify/route-guard";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, ok } from "@/lib/utils/result";

/**
 * GET /api/v1/library/liked/status?items=spotify:ID,youtube:ID,...  (up to 50)
 *
 * Which of these tracks the signed-in member has liked, so a heart can show the
 * right state on a search result. Answers only about the member's own likes.
 */
export async function GET(request: NextRequest) {
  const guard = await guardLibraryRequest(request);
  if (!guard.ok) return guard.response;

  const refs = parseTrackKeys(request.nextUrl.searchParams.get("items") ?? "");
  if (!refs) return respond(fail("validation_failed", "That request was not understood."));
  if (refs.length === 0) return respond(ok({ liked: [] as string[] }));

  const db = await createSupabaseServerClient();
  const result = await likedAmong(db, guard.user.id, refs);
  if (!result.ok) return respond(result.failure);
  return respond(ok({ liked: refs.map(trackKey).filter((key) => result.data.has(key)) }));
}
