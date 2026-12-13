import type { NextRequest } from "next/server";

import { handleCatalogList } from "@/lib/library/catalog-handlers";

/**
 * GET /api/v1/library/artists?order=newest|oldest&cursor=
 *
 * The signed-in member's OWN followed artists, 20 at a time: only the
 * provider id and the date. Details (name, cover) come from /api/v1/library/artists/resolve.
 */
export function GET(request: NextRequest) {
  return handleCatalogList(request, "artist");
}
