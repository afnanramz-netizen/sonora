/**
 * What the artist and album pages (and the Library's Albums and Artists tabs)
 * get back from Spotify. Like search results, these are shown to the member and
 * forgotten: SONORA stores only the provider's ids (docs/MUSIC_DISCOVERY.md).
 */
import type { AlbumResult, ArtistResult, TrackResult } from "@/lib/music/search/types";

/** Why one lookup did not give an answer. Each has its own plain sentence in the interface. */
export type FailureStatus = "reconnect" | "not_allowed" | "rate_limited" | "not_found" | "unavailable";

/** What one provider answered for one id. */
export type Outcome<T> =
  | { readonly status: "ok"; readonly value: T }
  | { readonly status: FailureStatus; readonly retryAfterSec?: number | null };

/** One album with its songs, in the order the album lists them. */
export interface AlbumDetail {
  readonly album: AlbumResult;
  readonly tracks: readonly TrackResult[];
  /** The album lists more songs than SONORA read (a very long album). */
  readonly tracksComplete: boolean;
}

/** One page of an artist's albums, singles and EPs. */
export interface ArtistAlbumsPage {
  readonly items: readonly AlbumResult[];
  /** Pass back as `cursor` for the next page. null = no more. */
  readonly nextCursor: string | null;
}

/** Statuses a saved album or followed artist can have when its details are read. */
export type CatalogResolveStatus = "ok" | "not_connected" | "reconnect" | "not_allowed" | "rate_limited" | "not_found" | "unavailable";

export interface ResolvedCatalogItem {
  readonly providerId: string;
  readonly status: CatalogResolveStatus;
  /** Present only when status is "ok". */
  readonly item: AlbumResult | ArtistResult | null;
  /** A plain sentence for any status other than "ok". */
  readonly message: string | null;
  readonly retryAfterSec: number | null;
}
