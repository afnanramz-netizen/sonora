import type { NextRequest } from "next/server";

import { handleCatalogList } from "@/lib/library/catalog-handlers";

/**
 * GET /api/v1/library/albums?order=newest|oldest&cursor=
 *
 * The signed-in member's OWN saved albums, 20 at a time: only the
 * provider id and the date. Details (name, cover) come from /api/v1/library/albums/resolve.
 */
export function GET(request: NextRequest) {
  return handleCatalogList(request, "album");
}
