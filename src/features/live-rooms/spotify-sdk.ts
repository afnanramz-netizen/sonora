/**
 * Spotify's official Web Playback SDK, loaded straight from Spotify
 * (https://developer.spotify.com/documentation/web-playback-sdk). It turns the
 * member's own browser into a Spotify Connect device on THEIR Premium account.
 * The audio goes from Spotify to that browser; SONORA never touches it.
 */
export interface SpotifyPlayerState {
  paused: boolean;
  position: number;
  duration: number;
  track_window: {
    current_track: {
      uri: string;
      name: string;
      artists: { name: string }[];
      album: { name: string; images: { url: string }[] };
    };
    /** Songs this player has already finished, newest first. */
    previous_tracks?: { uri: string }[];
  };
}

type SpotifyErrorEvent = "initialization_error" | "authentication_error" | "account_error" | "playback_error";

export interface SpotifyWebPlayer {
  connect(): Promise<boolean>;
  disconnect(): void;
  togglePlay(): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  /** Moves within the song that is playing. */
  seek(positionMs: number): Promise<void>;
  /** 0 to 1. */
  setVolume(volume: number): Promise<void>;
  activateElement(): Promise<void>;
  addListener(event: "ready" | "not_ready", callback: (data: { device_id: string }) => void): void;
  addListener(event: SpotifyErrorEvent, callback: (data: { message: string }) => void): void;
  addListener(event: "player_state_changed", callback: (state: SpotifyPlayerState | null) => void): void;
  addListener(event: "autoplay_failed", callback: () => void): void;
}

export interface SpotifyNamespace {
  Player: new (options: {
    name: string;
    getOAuthToken: (callback: (token: string) => void) => void;
    volume?: number;
  }) => SpotifyWebPlayer;
}

declare global {
  interface Window {
    Spotify?: SpotifyNamespace;
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

let loading: Promise<SpotifyNamespace> | null = null;

export function loadSpotifySdk(): Promise<SpotifyNamespace> {
  if (typeof window === "undefined") return Promise.reject(new Error("no window"));
  if (window.Spotify?.Player) return Promise.resolve(window.Spotify);
  if (loading) return loading;

  loading = new Promise<SpotifyNamespace>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      loading = null;
      reject(new Error("Spotify's player did not load."));
    }, 15_000);

    window.onSpotifyWebPlaybackSDKReady = () => {
      window.clearTimeout(timeout);
      if (window.Spotify?.Player) resolve(window.Spotify);
      else {
        loading = null;
        reject(new Error("Spotify's player did not load."));
      }
    };

    const script = document.createElement("script");
    script.src = "https://sdk.scdn.co/spotify-player.js";
    script.async = true;
    script.onerror = () => {
      window.clearTimeout(timeout);
      loading = null;
      reject(new Error("Spotify's player could not be reached. A privacy or ad-blocking extension can cause this."));
    };
    document.head.appendChild(script);
  });
  return loading;
}

/** What each Spotify player error means for this member. */
export function spotifyPlayerErrorMessage(kind: SpotifyErrorEvent): string {
  switch (kind) {
    case "account_error":
      return "Spotify says this account cannot play here. The web player needs Spotify Premium (not a free or mobile-only plan).";
    case "authentication_error":
      return "Spotify did not accept the sign-in. Disconnect and connect Spotify again.";
    case "initialization_error":
      return "This browser cannot run Spotify's player (it needs protected-media support). Try a current Chrome, Edge, Firefox or Safari, or open tracks in Spotify instead.";
    case "playback_error":
      return "Spotify could not play that track here. Try again, or open it in Spotify.";
  }
}

/** How long a start-up sign-in complaint from Spotify's player is held back, waiting for "ready". */
export const PLAYER_STARTUP_GRACE_MS = 8000;

/**
 * Spotify's player can report an authentication_error while it is still starting up and then become
 * ready and play normally (seen in Chrome, 2026-12-13). That one complaint is held back until the
 * start-up window is over; every other error, and any error after the window, is shown at once.
 * Returns how many milliseconds to wait before showing it (0 = now).
 */
export function playerErrorDelayMs(kind: SpotifyErrorEvent, msSinceStart: number): number {
  if (kind !== "authentication_error") return 0;
  return Math.max(0, PLAYER_STARTUP_GRACE_MS - Math.max(0, msSinceStart));
}

/** The track id inside a spotify:track:<id> address. */
export function trackIdFromUri(uri: string): string | null {
  const match = /^spotify:track:([A-Za-z0-9]{22})$/.exec(uri);
  return match?.[1] ?? null;
}
