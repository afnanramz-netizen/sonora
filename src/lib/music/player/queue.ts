/**
 * The personal queue: what is playing, what came before, and what is coming up.
 *
 * Pure, so every rule is tested without a browser. A queue holds only a provider
 * and the provider's track id for each song (never a title, artist or artwork),
 * because Spotify forbids keeping copies of its content. The same song may be in
 * the queue twice; each place has its own `key`.
 *
 * Words used here:
 *  - current:  the entry at `index`, the one the player is on.
 *  - history:  entries before it (kept, so "previous" works; the oldest are dropped).
 *  - upcoming: entries after it, the part the member can reorder, remove or clear.
 */
import { isValidTrackRef, type LibraryProvider } from "@/lib/library/track-ref";

/** Songs the member can have waiting after the current one. */
export const MAX_UPCOMING = 200;
/** Songs already played that are kept for "previous". */
export const MAX_HISTORY = 20;
/** "Previous" restarts the song instead when it has played longer than this. */
export const RESTART_AFTER_SEC = 3;

export const REPEAT_MODES = ["off", "all", "one"] as const;
export type RepeatMode = (typeof REPEAT_MODES)[number];

export interface QueueEntry {
  readonly key: string;
  readonly provider: LibraryProvider;
  readonly providerId: string;
}

export interface TrackInput {
  readonly provider: LibraryProvider;
  readonly providerId: string;
}

export interface QueueState {
  readonly entries: readonly QueueEntry[];
  /** Index of the current entry; -1 when nothing has been chosen. */
  readonly index: number;
  readonly repeat: RepeatMode;
  /** Numbers the next `key`; part of the state so keys are never reused. */
  readonly counter: number;
  /** Goes up every time the current entry must be (re)started, so the player can tell a restart from a re-render. */
  readonly startToken: number;
}

export type QueueAction =
  | { type: "playNow"; track: TrackInput }
  | { type: "playAll"; tracks: readonly TrackInput[]; startIndex?: number }
  | { type: "playNext"; tracks: readonly TrackInput[] }
  | { type: "enqueue"; tracks: readonly TrackInput[] }
  | { type: "jump"; index: number }
  | { type: "restart" }
  | { type: "remove"; key: string }
  | { type: "move"; key: string; toIndex: number }
  | { type: "clearUpcoming" }
  | { type: "clearAll" }
  | { type: "shuffleUpcoming"; seed: number }
  | { type: "setRepeat"; repeat: RepeatMode }
  | { type: "hydrate"; state: QueueState };

export const EMPTY_QUEUE: QueueState = { entries: [], index: -1, repeat: "off", counter: 0, startToken: 0 };

// ---------------------------------------------------------------- reading

export function currentEntry(state: QueueState): QueueEntry | null {
  return state.entries[state.index] ?? null;
}

export function upcomingEntries(state: QueueState): readonly QueueEntry[] {
  return state.index < 0 ? [] : state.entries.slice(state.index + 1);
}

export function historyEntries(state: QueueState): readonly QueueEntry[] {
  return state.index <= 0 ? [] : state.entries.slice(0, state.index);
}

/** How many more songs can be added after the current one. */
export function upcomingRoom(state: QueueState): number {
  return Math.max(0, MAX_UPCOMING - upcomingEntries(state).length);
}

/**
 * Where to go when a song finishes by itself ("ended") or the member presses
 * next ("skip"). null means there is nowhere to go: the queue is over.
 */
export function nextIndex(state: QueueState, reason: "ended" | "skip"): number | null {
  if (state.index < 0) return null;
  if (reason === "ended" && state.repeat === "one") return state.index;
  if (state.index + 1 < state.entries.length) return state.index + 1;
  if (state.repeat === "all" && state.entries.length > 0) return 0;
  return null;
}

/** The entry "previous" goes back to (when the song has just started), or null at the beginning. */
export function previousIndex(state: QueueState): number | null {
  return state.index > 0 ? state.index - 1 : null;
}

// ---------------------------------------------------------------- reducing

function fresh(state: QueueState, tracks: readonly TrackInput[]): { entries: QueueEntry[]; counter: number } {
  let counter = state.counter;
  const entries: QueueEntry[] = [];
  for (const track of tracks) {
    if (!isValidTrackRef(track)) continue;
    counter += 1;
    entries.push({ key: `q${counter}`, provider: track.provider, providerId: track.providerId });
  }
  return { entries, counter };
}

/** Drops the oldest history so no more than MAX_HISTORY entries stay before the current one. */
function trimHistory(entries: readonly QueueEntry[], index: number): { entries: readonly QueueEntry[]; index: number } {
  const extra = index - MAX_HISTORY;
  return extra > 0 ? { entries: entries.slice(extra), index: index - extra } : { entries, index };
}

/** Keeps the current entry and at most MAX_UPCOMING after it. */
function capUpcoming(entries: readonly QueueEntry[], index: number): readonly QueueEntry[] {
  return index < 0 ? entries.slice(0, MAX_UPCOMING) : entries.slice(0, index + 1 + MAX_UPCOMING);
}

/** A small deterministic random generator, so a shuffle can be repeated in a test. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function queueReducer(state: QueueState, action: QueueAction): QueueState {
  switch (action.type) {
    case "playNow": {
      const added = fresh(state, [action.track]);
      if (added.entries.length === 0) return state;
      const at = state.index + 1;
      const entries = [...state.entries.slice(0, at), ...added.entries, ...state.entries.slice(at)];
      const trimmed = trimHistory(entries, at);
      return {
        ...state,
        entries: capUpcoming(trimmed.entries, trimmed.index),
        index: trimmed.index,
        counter: added.counter,
        startToken: state.startToken + 1,
      };
    }

    case "playAll": {
      const added = fresh(state, action.tracks.slice(0, MAX_UPCOMING + 1));
      if (added.entries.length === 0) return state;
      const start = Math.min(Math.max(0, Math.trunc(action.startIndex ?? 0)), added.entries.length - 1);
      const trimmed = trimHistory(added.entries, start);
      return {
        ...state,
        entries: capUpcoming(trimmed.entries, trimmed.index),
        index: trimmed.index,
        counter: added.counter,
        startToken: state.startToken + 1,
      };
    }

    case "playNext":
    case "enqueue": {
      const room = upcomingRoom(state);
      const added = fresh(state, action.tracks.slice(0, Math.max(room, 0)));
      if (added.entries.length === 0) return state;
      // An empty queue has no "current" yet: the first song added becomes it (not started).
      if (state.index < 0) {
        return { ...state, entries: added.entries, index: 0, counter: added.counter };
      }
      const at = action.type === "playNext" ? state.index + 1 : state.entries.length;
      return {
        ...state,
        entries: [...state.entries.slice(0, at), ...added.entries, ...state.entries.slice(at)],
        counter: added.counter,
      };
    }

    case "jump": {
      if (!Number.isInteger(action.index) || action.index < 0 || action.index >= state.entries.length) return state;
      return { ...state, index: action.index, startToken: state.startToken + 1 };
    }

    case "restart":
      return state.index < 0 ? state : { ...state, startToken: state.startToken + 1 };

    case "remove": {
      const at = state.entries.findIndex((entry) => entry.key === action.key);
      // The song that is playing is skipped, never removed from under the player.
      if (at < 0 || at === state.index) return state;
      return {
        ...state,
        entries: state.entries.filter((_, i) => i !== at),
        index: at < state.index ? state.index - 1 : state.index,
      };
    }

    case "move": {
      const from = state.entries.findIndex((entry) => entry.key === action.key);
      if (from <= state.index || state.index < 0) return state; // only upcoming songs can be moved
      const to = Math.min(Math.max(Math.trunc(action.toIndex), state.index + 1), state.entries.length - 1);
      if (to === from || !Number.isFinite(to)) return state;
      const entries = [...state.entries];
      const [moved] = entries.splice(from, 1);
      entries.splice(to, 0, moved!);
      return { ...state, entries };
    }

    case "clearUpcoming":
      return state.index < 0 ? state : { ...state, entries: state.entries.slice(0, state.index + 1) };

    case "clearAll":
      return { ...EMPTY_QUEUE, repeat: state.repeat, counter: state.counter, startToken: state.startToken + 1 };

    case "shuffleUpcoming": {
      if (state.index < 0) return state;
      const head = state.entries.slice(0, state.index + 1);
      const tail = state.entries.slice(state.index + 1);
      if (tail.length < 2) return state;
      const random = mulberry32(action.seed);
      for (let i = tail.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [tail[i], tail[j]] = [tail[j]!, tail[i]!];
      }
      return { ...state, entries: [...head, ...tail] };
    }

    case "setRepeat":
      return (REPEAT_MODES as readonly string[]).includes(action.repeat) ? { ...state, repeat: action.repeat } : state;

    case "hydrate":
      return action.state;
  }
}

/** off -> all -> one -> off */
export function nextRepeatMode(mode: RepeatMode): RepeatMode {
  return mode === "off" ? "all" : mode === "all" ? "one" : "off";
}
