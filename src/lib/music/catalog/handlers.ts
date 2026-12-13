import "server-only";

import type { NextRequest } from "next/server";

import { isValidCatalogId, type CatalogKind } from "@/lib/library/catalog-ref";
import { getSpotifyAlbum, getSpotifyArtist, getSpotifyArtistAlbums } from "@/lib/music/providers/spotify/catalog";
import { guardLibraryRequest, resolveSpotifyAccess } from "@/lib/music/search/route-guard";
import type { SpotifyCookie } from "@/lib/music/spotify/cookies";
import { respond } from "@/lib/music/spotify/route-guard";
import { fail, ok } from "@/lib/utils/result";

import { catalogMessage } from "./resolve";
import type { CatalogResolveStatus, Outcome } from "./types";

/**
 * The reads behind the artist and album pages. Signed-in members only; Spotify
 * is asked with the member's OWN connection (read from their HttpOnly cookie on
 * the server: the token never reaches the page). Expected situations (not
 * connected, allowance used up, the item is gone) come back as 200 with a
 * `status` and a plain sentence, not as errors. Answers are not stored.
 */
async function readFromSpotify<T>(
  request: NextRequest,
  kind: CatalogKind,
  id: string,
  load: (accessToken: string) => Promise<Outcome<T>>,
) {
  if (!isValidCatalogId(id)) return respond(fail("not_found", `That ${kind} was not found.`));
  // Library reads have their own, larger allowance: opening a page is not a search.
  const guard = await guardLibraryRequest(request);
  if (!guard.ok) return guard.response;

  const resolved = await resolveSpotifyAccess(request, guard.user);
  const cookie: SpotifyCookie | undefined = resolved.cookie;
  const access = resolved.access;

  const answer = (status: CatalogResolveStatus, data: T | null, retryAfterSec: number | null = null) =>
    respond(ok({ status, message: status === "ok" ? null : catalogMessage(kind, status), retryAfterSec, data }), cookie);

  if (access.kind !== "ok") return answer(access.kind === "not_configured" ? "unavailable" : access.kind, null);

  const outcome = await load(access.accessToken);
  if (outcome.status === "ok") return answer("ok", outcome.value);
  return answer(outcome.status, null, outcome.retryAfterSec ?? null);
}

/** GET /api/v1/music/artists/<id> */
export function handleArtist(request: NextRequest, artistId: string) {
  return readFromSpotify(request, "artist", artistId, (token) => getSpotifyArtist(token, artistId));
}

/** GET /api/v1/music/artists/<id>/albums?cursor= */
export function handleArtistAlbums(request: NextRequest, artistId: string) {
  const cursor = request.nextUrl.searchParams.get("cursor");
  if (cursor !== null && !/^\d{1,4}$/.test(cursor)) return respond(fail("validation_failed", "That request was not understood."));
  return readFromSpotify(request, "artist", artistId, (token) => getSpotifyArtistAlbums(token, artistId, cursor ?? undefined));
}

/** GET /api/v1/music/albums/<id> */
export function handleAlbum(request: NextRequest, albumId: string) {
  return readFromSpotify(request, "album", albumId, (token) => getSpotifyAlbum(token, albumId));
}
