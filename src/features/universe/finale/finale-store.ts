import { createJourneyStore, type JourneyStore } from "../journey/journey-store";
import { advance, type Power } from "./timeline";

export interface FinaleState {
  /** What the visitor last asked for. */
  readonly power: Power;
  /** true while the transformation is still on its way there. */
  readonly moving: boolean;
}

export interface FinaleStore {
  /**
   * Read every frame by the scene. `phase` is the transformation (0 = on, 1 = off); `pressed` is when the control
   * was last pressed (for its answering flash).
   */
  readonly now: { phase: number; pressed: number };
  /** The arrival: how far the final scene has scrolled into view, read by the shared camera exactly as a journey. */
  readonly camera: JourneyStore;
  get(): FinaleState;
  subscribe(listener: () => void): () => void;
  /** The power control was pressed. Safe at any moment: the transformation simply turns round. */
  set(power: Power): void;
  /** Moves the transformation on. Called once a frame by whatever is drawing; returns the new phase. */
  tick(seconds: number, instantly?: boolean): number;
}

export function createFinaleStore(): FinaleStore {
  let state: FinaleState = { power: "on", moving: false };
  const now = { phase: 0, pressed: 0 };
  const listeners = new Set<() => void>();
  const set = (next: Partial<FinaleState>) => {
    const merged = { ...state, ...next };
    if (merged.power === state.power && merged.moving === state.moving) return;
    state = merged;
    for (const listener of listeners) listener();
  };
  return {
    now,
    camera: createJourneyStore(),
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    set(power) {
      if (power === state.power) return;
      now.pressed = typeof performance === "undefined" ? 0 : performance.now();
      set({ power, moving: true });
    },
    tick(seconds, instantly = false) {
      const goal = state.power === "off" ? 1 : 0;
      if (now.phase !== goal) now.phase = advance(now.phase, state.power, seconds, instantly);
      if (now.phase === goal && state.moving) set({ moving: false });
      return now.phase;
    },
  };
}
