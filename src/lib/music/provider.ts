import type {
  ListenerContext,
  MusicProviderId,
  PlaybackSession,
  TrackAvailability,
  TrackMetadata,
  TrackRef,
} from "./types";

export interface TrackSearchQuery {
  readonly text: string;
  readonly limit: number;
  readonly cursor?: string;
}

export interface TrackSearchPage {
  readonly tracks: readonly TrackMetadata[];
  readonly nextCursor?: string;
}

/**
 * The only thing SONORA's music features depend on. A licensed provider is
 * integrated by writing one adapter that implements this interface and
 * registering it; the player, rooms and sync engine do not change.
 *
 * Adapters run on the server (they hold provider credentials). They report
 * what the provider's terms allow; SONORA decides with evaluatePlaybackRights()
 * and only then asks for a playback session.
 */
export interface MusicCatalogProvider {
  readonly id: MusicProviderId;
  readonly displayName: string;

  searchTracks(
    query: TrackSearchQuery,
    signal?: AbortSignal,
  ): Promise<TrackSearchPage>;

  getTrack(ref: TrackRef, signal?: AbortSignal): Promise<TrackMetadata | null>;

  /** What the provider's terms allow for this track, for this listener. */
  getAvailability(
    ref: TrackRef,
    listener: ListenerContext,
    signal?: AbortSignal,
  ): Promise<TrackAvailability>;

  /**
   * Creates the means for one listener to play one track. Callers must have
   * an allowed PlaybackDecision first; adapters should refuse otherwise.
   */
  createPlaybackSession(
    ref: TrackRef,
    listener: ListenerContext,
    signal?: AbortSignal,
  ): Promise<PlaybackSession>;
}
