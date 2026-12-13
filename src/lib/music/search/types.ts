/**
 * One search result shape for every music source.
 *
 * A result is a REFERENCE to something a provider owns, plus the little the
 * provider lets SONORA show. It always keeps the provider's own id, so a result
 * from Spotify or YouTube is never mistaken for a SONORA-owned track, and it
 * says how (and whether) it can be played inside SONORA.
 *
 * Nothing here is saved by Phase A: results are passed to the member's browser
 * and forgotten. See docs/MUSIC_DISCOVERY.md for the storage rules.
 */

export const SEARCH_SOURCES = ["sonora", "spotify", "youtube"] as const;
export type SearchSource = (typeof SEARCH_SOURCES)[number];

export const SEARCH_TYPES = ["track", "artist", "album", "playlist"] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];

export const SOURCE_LABEL: Readonly<Record<SearchSource, string>> = {
  sonora: "SONORA",
  spotify: "Spotify",
  youtube: "YouTube",
};

export const TYPE_LABEL: Readonly<Record<SearchType, string>> = {
  track: "Songs",
  artist: "Artists",
  album: "Albums",
  playlist: "Playlists",
};

/**
 * How a track result can be played in SONORA (later phases act on this):
 *  - embed: YouTube says it can be played in an embedded player.
 *  - embed_unverified: YouTube video whose embedding status could not be read.
 *  - external_only: YouTube video whose owner turned embedding off: open on YouTube.
 *  - spotify_individual: plays only in the member's own Spotify player (Premium).
 */
export type PlaybackHint = "embed" | "embed_unverified" | "external_only" | "spotify_individual";

interface ResultBase {
  readonly provider: SearchSource;
  /** The provider's own id for this item. Opaque to SONORA. */
  readonly providerId: string;
  readonly title: string;
  /** One line under the title: artists, channel, owner. */
  readonly subtitle: string | null;
  /** The provider's own image, shown unaltered. https only. */
  readonly artworkUrl: string | null;
  /** Where to open this item on the provider's own site or app. https only. */
  readonly externalUrl: string | null;
}

export type SpotifyMeta = {
  readonly provider: "spotify";
  readonly uri: string;
  readonly artistIds: readonly string[];
  readonly albumId: string | null;
};

export type YouTubeMeta = {
  readonly provider: "youtube";
  readonly channelId: string | null;
  readonly channelTitle: string | null;
  readonly publishedAt: string | null;
  /** The channel is one YouTube generates for an artist ("<Artist> - Topic"). */
  readonly topicChannel: boolean;
  /** The video's owner allows embedding. null = could not be read. */
  readonly embeddable: boolean | null;
};

export type ProviderMeta = SpotifyMeta | YouTubeMeta;

export interface TrackResult extends ResultBase {
  readonly kind: "track";
  readonly artists: readonly string[];
  readonly album: string | null;
  readonly durationMs: number | null;
  readonly explicit: boolean;
  readonly playback: PlaybackHint;
  readonly providerMeta: ProviderMeta;
}

export interface ArtistResult extends ResultBase {
  readonly kind: "artist";
  readonly genres: readonly string[];
  readonly providerMeta: ProviderMeta;
}

export interface AlbumResult extends ResultBase {
  readonly kind: "album";
  readonly artists: readonly string[];
  /** As the provider gives it (a year, or a full date). */
  readonly releaseDate: string | null;
  readonly totalTracks: number | null;
  /** "album", "single" (singles and EPs) or "compilation", only when the provider said so. */
  readonly albumType?: "album" | "single" | "compilation";
  /** The album's artists with the id that opens their page (null when the provider gave none). */
  readonly artistRefs?: readonly { readonly id: string | null; readonly name: string }[];
  readonly providerMeta: ProviderMeta;
}

export interface PlaylistResult extends ResultBase {
  readonly kind: "playlist";
  readonly ownerName: string | null;
  readonly providerMeta: ProviderMeta;
}

export type MusicResult = TrackResult | ArtistResult | AlbumResult | PlaylistResult;

/**
 * What a provider answered for one search. Everything other than "ok" is an
 * expected situation that the page explains in plain words, not an error.
 */
export type ProviderStatus =
  | "ok"
  /** SONORA Music has no licensed catalogue yet. */
  | "coming_soon"
  /** The server has no credentials for this provider. */
  | "not_configured"
  /** The member has not connected their own account (Spotify). */
  | "not_connected"
  /** The member's connection ended or was refused: connect again. */
  | "reconnect"
  /** The provider refused this member (for example not on Spotify's tester list). */
  | "not_allowed"
  /** The provider's allowance is used up for now. */
  | "rate_limited"
  /** The provider has no such kind of item (YouTube has no albums). */
  | "unsupported"
  /** The provider did not answer. */
  | "unavailable";

export interface ProviderSearchPage {
  readonly source: SearchSource;
  readonly type: SearchType;
  readonly status: ProviderStatus;
  readonly items: readonly MusicResult[];
  /** Pass back as `cursor` for the next page. null = no more. */
  readonly nextCursor: string | null;
  /** A plain sentence for the member when status is not "ok". */
  readonly message: string | null;
  readonly retryAfterSec: number | null;
}

/** A page with no items and a reason. */
export function emptyPage(
  source: SearchSource,
  type: SearchType,
  status: Exclude<ProviderStatus, "ok">,
  message: string,
  retryAfterSec: number | null = null,
): ProviderSearchPage {
  return { source, type, status, items: [], nextCursor: null, message, retryAfterSec };
}
