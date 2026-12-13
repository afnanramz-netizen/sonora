/**
 * What SONORA's own player can honestly do for each provider.
 *
 * The player only ever draws a control when this table says the provider allows
 * it, so a button can never look functional and do nothing. The reasons are in
 * docs/MUSIC_DISCOVERY.md (section 10) and docs/MUSIC_SOURCES.md.
 *
 *  - Spotify plays in the member's own browser through Spotify's Web Playback SDK,
 *    on their own Premium account. Nothing is shared with anyone else.
 *  - YouTube plays in YouTube's own IFrame player, which must stay visible, full
 *    size and uncovered while it plays (at least 200 by 200 pixels).
 */
import type { LibraryProvider } from "@/lib/library/track-ref";

export interface PlayerCapabilities {
  readonly label: string;
  readonly canSeek: boolean;
  readonly canSetVolume: boolean;
  /** The provider's own player must be on screen while the song plays. */
  readonly needsVisibleVideo: boolean;
  /** The member needs their own connected Spotify Premium account to play here. */
  readonly needsSpotifyAccount: boolean;
  /** The link back to the provider (Spotify requires one wherever its content is shown). */
  readonly openLabel: string;
}

const CAPABILITIES: Readonly<Record<LibraryProvider, PlayerCapabilities>> = {
  spotify: {
    label: "Spotify",
    canSeek: true,
    canSetVolume: true,
    needsVisibleVideo: false,
    needsSpotifyAccount: true,
    openLabel: "Play on Spotify",
  },
  youtube: {
    label: "YouTube",
    canSeek: true,
    canSetVolume: true,
    needsVisibleVideo: true,
    needsSpotifyAccount: false,
    openLabel: "Watch on YouTube",
  },
};

export function playerCapabilities(provider: LibraryProvider): PlayerCapabilities {
  return CAPABILITIES[provider];
}

/** The page of the song on its own provider, built from the id (nothing is stored). */
export function providerUrl(provider: LibraryProvider, providerId: string): string {
  return provider === "spotify"
    ? `https://open.spotify.com/track/${encodeURIComponent(providerId)}`
    : `https://www.youtube.com/watch?v=${encodeURIComponent(providerId)}`;
}

/** YouTube's rule: the embedded player's viewport must be at least this many pixels each way. */
export const YOUTUBE_MIN_VIEWPORT_PX = 200;
