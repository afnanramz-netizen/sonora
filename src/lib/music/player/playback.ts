/**
 * What the player bar shows about the song it is on: loading, playing, paused,
 * stopped or failed (and why). Pure, so the rules are tested without a browser.
 */
export type EngineStatus = "loading" | "playing" | "paused" | "ended";

export type PlayerErrorKind =
  | "spotify_not_connected"
  | "spotify_account"
  | "spotify_auth"
  | "browser_unsupported"
  | "embedding_blocked"
  | "unavailable"
  | "other";

export interface PlayerError {
  readonly kind: PlayerErrorKind;
  /** A plain sentence that is safe to show. */
  readonly message: string;
}

export type PlaybackStatus = "idle" | "loading" | "playing" | "paused" | "error";

export interface PlaybackState {
  readonly status: PlaybackStatus;
  readonly error: PlayerError | null;
  /** 0 to 1. */
  readonly volume: number;
  readonly muted: boolean;
  /** The saved queue and volume have been read from this browser. */
  readonly hydrated: boolean;
  /** The member has not closed YouTube's video window. */
  readonly videoOpen: boolean;
}

export type PlaybackAction =
  | { type: "begin" }
  | { type: "engine"; status: EngineStatus }
  | { type: "error"; error: PlayerError }
  | { type: "finished" }
  | { type: "stop" }
  | { type: "closeVideo" }
  | { type: "setVolume"; volume: number }
  | { type: "toggleMute" }
  | { type: "hydrated"; volume: number | null; muted: boolean | null };

export const DEFAULT_VOLUME = 0.7;

export const INITIAL_PLAYBACK: PlaybackState = {
  status: "idle",
  error: null,
  volume: DEFAULT_VOLUME,
  muted: false,
  hydrated: false,
  videoOpen: true,
};

const clamp01 = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : DEFAULT_VOLUME);

export function playbackReducer(state: PlaybackState, action: PlaybackAction): PlaybackState {
  switch (action.type) {
    case "begin":
      return { ...state, status: "loading", error: null, videoOpen: true };

    case "engine": {
      // Late news from an engine that has been stopped must not wake the bar up again.
      if (state.status === "idle") return state;
      // After a failure only real playback clears the message; stray "paused"/"loading" from the same failure do not.
      if (state.status === "error" && action.status !== "playing") return state;
      if (action.status === "ended") return { ...state, status: "idle", error: null };
      return { ...state, status: action.status, error: null };
    }

    case "error":
      return { ...state, status: "error", error: action.error };

    case "finished":
    case "stop":
      return { ...state, status: "idle", error: null };

    case "closeVideo":
      return { ...state, status: "idle", error: null, videoOpen: false };

    case "setVolume": {
      const volume = clamp01(action.volume);
      return { ...state, volume, muted: volume === 0 ? state.muted : false };
    }

    case "toggleMute":
      return { ...state, muted: !state.muted };

    case "hydrated":
      return {
        ...state,
        volume: action.volume === null ? state.volume : clamp01(action.volume),
        muted: action.muted ?? state.muted,
        hydrated: true,
      };
  }
}

/** The volume the member hears: 0 while muted. */
export function effectiveVolume(state: Pick<PlaybackState, "volume" | "muted">): number {
  return state.muted ? 0 : state.volume;
}
