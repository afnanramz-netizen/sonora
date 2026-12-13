import type { NextRequest } from "next/server";

import { handleCatalogResolve } from "@/lib/library/catalog-handlers";

/**
 * GET /api/v1/library/artists/resolve?items=ID,ID,... (up to 20)
 *
 * Reads the CURRENT details from Spotify with the member's own connection.
 * SONORA stores only ids; answers go straight to the member and are not stored.
 */
export function GET(request: NextRequest) {
  return handleCatalogResolve(request, "artist");
}
