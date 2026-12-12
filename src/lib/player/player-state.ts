/**
 * State machine of the DEMO music player.
 *
 * It only moves a position counter and a "playing" flag: no audio is produced
 * anywhere in Phase 2. Real playback needs a licensed provider (Phase 10) and
 * will use `src/lib/music/sync.ts` for rooms. The reducer is pure so it can be
 * tested without a browser.
 */

export type RepeatMode = "off" | "all" | "one";

export interface PlayerState {
  /** Track ids in play order. */
  readonly queue: readonly string[];
  /** Index into `queue` of the current track. */
  readonly index: number;
  readonly playing: boolean;
  readonly positionSec: number;
  /** 0 to 1. */
  readonly volume: number;
  readonly muted: boolean;
  readonly shuffle: boolean;
  readonly repeat: RepeatMode;
  /** Track ids the visitor has "liked" in this demo. */
  readonly liked: readonly string[];
  /** Counts shuffles so the pseudo-random choice is repeatable in tests. */
  readonly shuffleCounter: number;
}

export type PlayerAction =
  | { type: "play" }
  | { type: "pause" }
  | { type: "toggle" }
  | { type: "tick"; deltaSec: number }
  | { type: "seek"; positionSec: number }
  | { type: "next" }
  | { type: "previous" }
  | { type: "load"; trackId: string }
  | { type: "setVolume"; volume: number }
  | { type: "toggleMute" }
  | { type: "toggleShuffle" }
  | { type: "cycleRepeat" }
  | { type: "toggleLike"; trackId: string };

export type DurationLookup = (trackId: string) => number;

/** Pressing "previous" after this many seconds restarts the track instead. */
export const RESTART_THRESHOLD_SEC = 3;

export function createInitialPlayerState(
  queue: readonly string[],
  overrides: Partial<PlayerState> = {},
): PlayerState {
  return {
    queue,
    index: 0,
    playing: false,
    positionSec: 0,
    volume: 0.7,
    muted: false,
    shuffle: false,
    repeat: "off",
    liked: [],
    shuffleCounter: 0,
    ...overrides,
  };
}

export function currentTrackId(state: PlayerState): string | undefined {
  return state.queue[state.index];
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/** A repeatable pseudo-random index that is never the current one. */
function shuffledIndex(state: PlayerState): number {
  const length = state.queue.length;
  if (length <= 1) return 0;
  const step = 1 + ((state.shuffleCounter * 7 + 3) % (length - 1));
  return (state.index + step) % length;
}

function goToNext(state: PlayerState, fromEnd: boolean): PlayerState {
  const length = state.queue.length;
  if (length === 0) return state;

  if (state.shuffle) {
    return {
      ...state,
      index: shuffledIndex(state),
      positionSec: 0,
      shuffleCounter: state.shuffleCounter + 1,
    };
  }

  const isLast = state.index >= length - 1;
  if (isLast && state.repeat === "off" && fromEnd) {
    // End of the queue: stop on the first track, ready to start again.
    return { ...state, index: 0, positionSec: 0, playing: false };
  }
  return { ...state, index: isLast ? 0 : state.index + 1, positionSec: 0 };
}

export function createPlayerReducer(durationOf: DurationLookup) {
  return function playerReducer(state: PlayerState, action: PlayerAction): PlayerState {
    switch (action.type) {
      case "play":
        return state.queue.length === 0 ? state : { ...state, playing: true };
      case "pause":
        return { ...state, playing: false };
      case "toggle":
        return state.queue.length === 0 ? state : { ...state, playing: !state.playing };

      case "tick": {
        if (!state.playing) return state;
        const id = currentTrackId(state);
        if (id === undefined) return state;
        const duration = durationOf(id);
        const next = state.positionSec + Math.max(0, action.deltaSec);
        if (next < duration) return { ...state, positionSec: next };
        if (state.repeat === "one") return { ...state, positionSec: 0 };
        return goToNext(state, true);
      }

      case "seek": {
        const id = currentTrackId(state);
        if (id === undefined) return state;
        return { ...state, positionSec: clamp(action.positionSec, 0, durationOf(id)) };
      }

      case "next":
        return goToNext(state, false);

      case "previous": {
        if (state.queue.length === 0) return state;
        if (state.positionSec > RESTART_THRESHOLD_SEC) return { ...state, positionSec: 0 };
        const index = state.index === 0 ? state.queue.length - 1 : state.index - 1;
        return { ...state, index, positionSec: 0 };
      }

      case "load": {
        const existing = state.queue.indexOf(action.trackId);
        if (existing >= 0) {
          return { ...state, index: existing, positionSec: 0, playing: true };
        }
        return {
          ...state,
          queue: [action.trackId, ...state.queue],
          index: 0,
          positionSec: 0,
          playing: true,
        };
      }

      case "setVolume":
        return { ...state, volume: clamp(action.volume, 0, 1), muted: action.volume <= 0 };
      case "toggleMute":
        return { ...state, muted: !state.muted };
      case "toggleShuffle":
        return { ...state, shuffle: !state.shuffle };
      case "cycleRepeat":
        return {
          ...state,
          repeat: state.repeat === "off" ? "all" : state.repeat === "all" ? "one" : "off",
        };
      case "toggleLike":
        return {
          ...state,
          liked: state.liked.includes(action.trackId)
            ? state.liked.filter((id) => id !== action.trackId)
            : [...state.liked, action.trackId],
        };
    }
  };
}
