import type { NextRequest } from "next/server";

import { listRecent } from "@/lib/library/db";
import { guardLibraryRequest } from "@/lib/music/search/route-guard";
import { respond } from "@/lib/music/spotify/route-guard";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, ok } from "@/lib/utils/result";

/**
 * GET /api/v1/library/recent?cursor=
 *
 * The signed-in member's OWN recently played tracks (the newest 50 are kept),
 * 20 at a time, as provider, track id and time. Details come from
 * /api/v1/library/resolve.
 */
export async function GET(request: NextRequest) {
  const guard = await guardLibraryRequest(request);
  if (!guard.ok) return guard.response;

  const cursor = request.nextUrl.searchParams.get("cursor");
  if (cursor !== null && !/^\d{1,3}$/.test(cursor)) return respond(fail("validation_failed", "That request was not understood."));

  const db = await createSupabaseServerClient();
  const result = await listRecent(db, guard.user.id, { offset: cursor ? Number(cursor) : 0 });
  if (!result.ok) return respond(result.failure);
  const { entries, nextOffset, total } = result.data;
  return respond(ok({ items: entries, nextCursor: nextOffset === null ? null : String(nextOffset), total }));
}
