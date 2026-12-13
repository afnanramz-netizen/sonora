import type { NextRequest } from "next/server";

import { handleCatalogStatus } from "@/lib/library/catalog-handlers";

/** GET /api/v1/library/artists/status?items=ID,ID,... : which of these the signed-in member has marked. Only their own. */
export function GET(request: NextRequest) {
  return handleCatalogStatus(request, "artist");
}
