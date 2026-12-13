import type { NextRequest } from "next/server";

import { listLiked } from "@/lib/library/db";
import { LIKED_ORDERS, isLibraryProvider, type LikedOrder } from "@/lib/library/track-ref";
import { guardLibraryRequest } from "@/lib/music/search/route-guard";
import { respond } from "@/lib/music/spotify/route-guard";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, ok } from "@/lib/utils/result";

/**
 * GET /api/v1/library/liked?provider=&order=newest|oldest&cursor=
 *
 * The signed-in member's OWN liked songs, 20 at a time: only provider, track id
 * and the date added. Details (title, artist, cover) come from
 * /api/v1/library/resolve. `cursor` is the offset of the next page.
 */
export async function GET(request: NextRequest) {
  const guard = await guardLibraryRequest(request);
  if (!guard.ok) return guard.response;

  const params = request.nextUrl.searchParams;
  const providerParam = params.get("provider");
  const orderParam = params.get("order") ?? "newest";
  const cursor = params.get("cursor");
  if (
    (providerParam !== null && !isLibraryProvider(providerParam)) ||
    !(LIKED_ORDERS as readonly string[]).includes(orderParam) ||
    (cursor !== null && !/^\d{1,4}$/.test(cursor))
  ) {
    return respond(fail("validation_failed", "That request was not understood."));
  }

  const db = await createSupabaseServerClient();
  const result = await listLiked(db, guard.user.id, {
    provider: providerParam && isLibraryProvider(providerParam) ? providerParam : null,
    order: orderParam as LikedOrder,
    offset: cursor ? Number(cursor) : 0,
  });
  if (!result.ok) return respond(result.failure);
  const { entries, nextOffset, total } = result.data;
  return respond(ok({ items: entries, nextCursor: nextOffset === null ? null : String(nextOffset), total }));
}
