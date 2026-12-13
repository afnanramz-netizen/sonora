import type { NextRequest } from "next/server";

import { guardLibraryRequest } from "@/lib/music/search/route-guard";
import { respond } from "@/lib/music/spotify/route-guard";
import { parseDiscoverParams } from "@/lib/rooms/discover-params";
import { discoverRooms } from "@/lib/rooms/queries";
import { fail, ok } from "@/lib/utils/result";

/**
 * GET /api/v1/rooms/discover?q=&source=&sort=&page=
 *
 * Public rooms that are open and could be joined, twelve to a page. Private
 * and closed rooms are never returned: the database leaves them out, whatever is
 * asked. The search words, the source and the sort are checked first and fall
 * back to plain defaults when they are odd.
 */
export async function GET(request: NextRequest) {
  const guard = await guardLibraryRequest(request);
  if (!guard.ok) return guard.response;

  const page = await discoverRooms(parseDiscoverParams(request.nextUrl.searchParams));
  if (!page) return respond(fail("internal", "Rooms could not be loaded. Try again in a moment."));
  return respond(ok(page));
}
