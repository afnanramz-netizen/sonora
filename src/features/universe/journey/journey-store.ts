import { activeStation, journeyT, LAST_STATION } from "./stations";

/**
 * How the journey is driven:
 *  - "scroll": a wide, tall-enough screen. The page's scroll position moves the camera.
 *  - "select": a phone or a short window. The page scrolls normally; tapping a place moves the camera.
 *  - "list":   no 3D here at all. The places are an ordinary list of links.
 */
export type JourneyMode = "scroll" | "select" | "list";

export interface JourneyState {
  readonly mode: JourneyMode;
  /** The station whose words are showing (0 to 6). */
  readonly active: number;
  /** True once the visitor has moved off the entrance: the far places are built from then on. */
  readonly started: boolean;
}

export interface JourneyStore {
  /**
   * Read every frame by the camera and written by scrolling. Changing it never re-renders React: only a change of
   * station, mode or `started` does.
   */
  readonly now: { raw: number; t: number; shown: number };
  get(): JourneyState;
  subscribe(listener: () => void): () => void;
  /** The page scrolled: `raw` is how far through the journey it is (0 to 6). */
  progress(raw: number): void;
  /** A place was chosen directly (phones). */
  go(station: number): void;
  mode(mode: JourneyMode): void;
}

export function createJourneyStore(): JourneyStore {
  let state: JourneyState = { mode: "scroll", active: 0, started: false };
  const now = { raw: 0, t: 0, shown: 0 };
  const listeners = new Set<() => void>();
  const set = (next: Partial<JourneyState>) => {
    const merged = { ...state, ...next };
    if (merged.mode === state.mode && merged.active === state.active && merged.started === state.started) return;
    state = merged;
    for (const listener of listeners) listener();
  };
  const place = (raw: number, t: number, active: number) => {
    now.raw = raw;
    now.t = t;
    set({ active, started: state.started || raw > 0.02 });
  };
  return {
    now,
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    progress(raw) {
      if (state.mode !== "scroll") return;
      const bounded = Math.min(Math.max(raw, 0), LAST_STATION);
      place(bounded, journeyT(bounded), activeStation(bounded));
    },
    go(station) {
      const index = Math.min(Math.max(Math.round(station), 0), LAST_STATION);
      place(index, index, index);
    },
    mode(mode) {
      if (mode === state.mode) return;
      // Leaving scroll-driven travel returns to the entrance; the page's own position no longer means anything.
      if (mode !== "scroll") {
        now.raw = 0;
        now.t = 0;
      }
      set({ mode, active: mode === "scroll" ? state.active : 0 });
    },
  };
}
