/**
 * Turns saved album and artist ids back into something to show, by asking
 * Spotify NOW, with the member's own connection. Used by the Library's Albums
 * and Artists tabs. One entry comes back for every id asked about, in the same
 * order, so the page can always show a row (with a plain sentence when the
 * details could not be read) and the member can still remove it.
 */
import type { CatalogKind } from "@/lib/library/catalog-ref";
import { lookupSpotifyAlbums, lookupSpotifyArtists } from "@/lib/music/providers/spotify/catalog";
import type { SpotifyAccess } from "@/lib/music/search/service";
import type { FetchLike } from "@/lib/music/spotify/api";

import type { CatalogResolveStatus, ResolvedCatalogItem } from "./types";

export interface ResolveCatalogDeps {
  readonly spotifyAccess: () => Promise<SpotifyAccess>;
  readonly fetchImpl?: FetchLike;
}

export function catalogMessage(kind: CatalogKind, status: Exclude<CatalogResolveStatus, "ok">): string {
  const what = kind === "album" ? "this album" : "this artist";
  switch (status) {
    case "not_connected":
      return `Connect your Spotify account to see ${what}'s details.`;
    case "reconnect":
      return `Your Spotify connection has ended. Connect Spotify again to see ${what}'s details.`;
    case "not_allowed":
      return "Spotify did not allow this lookup. The account may not be on the app's tester list.";
    case "rate_limited":
      return "Spotify asked SONORA to slow down. Try again in a moment.";
    case "not_found":
      return `${kind === "album" ? "This album is" : "This artist is"} no longer available from Spotify.`;
    case "unavailable":
      return "Spotify did not answer. Try again in a moment.";
  }
}

function unresolved(kind: CatalogKind, id: string, status: Exclude<CatalogResolveStatus, "ok">, retryAfterSec: number | null = null): ResolvedCatalogItem {
  return { providerId: id, status, item: null, message: catalogMessage(kind, status), retryAfterSec };
}

export async function resolveCatalog(kind: CatalogKind, ids: readonly string[], deps: ResolveCatalogDeps): Promise<ResolvedCatalogItem[]> {
  if (ids.length === 0) return [];
  const access = await deps.spotifyAccess();
  if (access.kind !== "ok") {
    // not_configured on the server is, for the member, the same as "Spotify is not available".
    const status = access.kind === "not_configured" ? "unavailable" : access.kind;
    return ids.map((id) => unresolved(kind, id, status));
  }

  const outcomes =
    kind === "album"
      ? await lookupSpotifyAlbums(access.accessToken, ids, deps.fetchImpl)
      : await lookupSpotifyArtists(access.accessToken, ids, deps.fetchImpl);

  return ids.map((id): ResolvedCatalogItem => {
    const outcome = outcomes.get(id);
    if (!outcome) return unresolved(kind, id, "unavailable");
    if (outcome.status === "ok") return { providerId: id, status: "ok", item: outcome.value, message: null, retryAfterSec: null };
    return unresolved(kind, id, outcome.status, outcome.retryAfterSec ?? null);
  });
}
