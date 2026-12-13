/**
 * Reading Spotify's player state, as pure functions so the tricky part (knowing
 * that a song has finished by itself) can be tested without Spotify.
 */
export interface SpotifyStateLike {
  readonly paused: boolean;
  /** Milliseconds. */
  readonly position: number;
  /** Milliseconds. */
  readonly duration: number;
  readonly track_window: {
    readonly current_track: { readonly uri: string };
    readonly previous_tracks?: readonly { readonly uri: string }[];
  };
}

/** How close to the end (in milliseconds) a paused song counts as finished. */
const END_MARGIN_MS = 500;

/**
 * Spotify's web player does not announce "the song ended". What it does is go
 * to a paused state: either back at position 0 with the song now listed among
 * the ones it has already played, or sitting at the very end. Both only count
 * once this song has actually played in this session (`hasPlayed`), so the
 * paused state that exists before playback starts is never mistaken for an end.
 */
export function spotifyTrackEnded(state: SpotifyStateLike, hasPlayed: boolean): boolean {
  if (!hasPlayed || !state.paused) return false;
  const uri = state.track_window.current_track.uri;
  const backAtStart = state.position === 0 && (state.track_window.previous_tracks ?? []).some((track) => track.uri === uri);
  const atEnd = state.duration > 0 && state.position >= state.duration - END_MARGIN_MS;
  return backAtStart || atEnd;
}

/** The Spotify address of a track id. */
export function spotifyUri(trackId: string): string {
  return `spotify:track:${trackId}`;
}
