import "server-only";

import type { NextRequest } from "next/server";

import { guardLibraryRequest, resolveSpotifyAccess } from "@/lib/music/search/route-guard";
import { resolveCatalog } from "@/lib/music/catalog/resolve";
import type { SpotifyCookie } from "@/lib/music/spotify/cookies";
import { respond } from "@/lib/music/spotify/route-guard";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, ok } from "@/lib/utils/result";

import { catalogAmong, listCatalog } from "./catalog-db";
import {
  CATALOG_ORDERS,
  CATALOG_PAGE_SIZE,
  parseCatalogIds,
  type CatalogKind,
  type CatalogOrder,
} from "./catalog-ref";

/**
 * The three reads behind the Library's Albums and Artists tabs and the Save /
 * Follow buttons. Albums and artists share them; each route file is only a
 * line that names the kind.
 */

/** GET .../library/albums|artists?order=newest|oldest&cursor= : the member's OWN saved ids, 20 at a time. */
export async function handleCatalogList(request: NextRequest, kind: CatalogKind) {
  const guard = await guardLibraryRequest(request);
  if (!guard.ok) return guard.response;

  const params = request.nextUrl.searchParams;
  const orderParam = params.get("order") ?? "newest";
  const cursor = params.get("cursor");
  if (!(CATALOG_ORDERS as readonly string[]).includes(orderParam) || (cursor !== null && !/^\d{1,4}$/.test(cursor))) {
    return respond(fail("validation_failed", "That request was not understood."));
  }

  const db = await createSupabaseServerClient();
  const result = await listCatalog(db, guard.user.id, kind, { order: orderParam as CatalogOrder, offset: cursor ? Number(cursor) : 0 });
  if (!result.ok) return respond(result.failure);
  const { entries, nextOffset, total } = result.data;
  return respond(ok({ items: entries, nextCursor: nextOffset === null ? null : String(nextOffset), total }));
}

/** GET .../status?items=ID,ID,... (up to 50): which of these the member has saved / follows. Only their own. */
export async function handleCatalogStatus(request: NextRequest, kind: CatalogKind) {
  const guard = await guardLibraryRequest(request);
  if (!guard.ok) return guard.response;

  const ids = parseCatalogIds(request.nextUrl.searchParams.get("items") ?? "");
  if (!ids) return respond(fail("validation_failed", "That request was not understood."));
  if (ids.length === 0) return respond(ok({ marked: [] as string[] }));

  const db = await createSupabaseServerClient();
  const result = await catalogAmong(db, guard.user.id, kind, ids);
  if (!result.ok) return respond(result.failure);
  return respond(ok({ marked: ids.filter((id) => result.data.has(id)) }));
}

/** GET .../resolve?items=ID,ID,... (up to 20): the CURRENT name, cover and artists, read from Spotify now. */
export async function handleCatalogResolve(request: NextRequest, kind: CatalogKind) {
  const guard = await guardLibraryRequest(request);
  if (!guard.ok) return guard.response;

  const ids = parseCatalogIds(request.nextUrl.searchParams.get("items") ?? "", CATALOG_PAGE_SIZE);
  if (!ids) return respond(fail("validation_failed", "That request was not understood."));
  if (ids.length === 0) return respond(ok({ results: [] }));

  let cookie: SpotifyCookie | undefined;
  const results = await resolveCatalog(kind, ids, {
    spotifyAccess: async () => {
      const resolved = await resolveSpotifyAccess(request, guard.user);
      cookie = resolved.cookie;
      return resolved.access;
    },
  });
  return respond(ok({ results }), cookie);
}
