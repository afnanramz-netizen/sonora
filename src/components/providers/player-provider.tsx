"use client";

import { useReducedMotion } from "motion/react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useState,
  type ReactNode,
} from "react";

import { getTrack } from "@/lib/mock-data/lookup";
import {
  createInitialPlayerState,
  createPlayerReducer,
  currentTrackId,
  type PlayerAction,
  type PlayerState,
} from "@/lib/player/player-state";

/**
 * Shares one DEMO player across the signed-in pages, so the track keeps
 * "playing" while you move between Dashboard, Rooms and Library. It produces
 * no sound: there is no licensed music provider yet (Phase 10).
 */

const DEFAULT_QUEUE = [
  "t-midnight-dreams",
  "t-cosmic-echoes",
  "t-neon-nights",
  "t-lost-in-sound",
  "t-glass-skyline",
  "t-ocean-hours",
  "t-arctic-pulse",
] as const;

/** A few songs that start out liked, so the Library page is not empty on first visit (demo). */
const DEFAULT_LIKED = ["t-midnight-dreams", "t-glass-skyline", "t-arctic-pulse", "t-ocean-hours"];

const durationOf = (trackId: string) => getTrack(trackId)?.durationSec ?? 180;
const reducer = createPlayerReducer(durationOf);

interface PlayerContextValue {
  state: PlayerState;
  dispatch: (action: PlayerAction) => void;
  /** The visitor has pressed something on a demo song, so the demo bar may show. */
  touched: boolean;
  /** The track now loaded, or undefined for an empty queue. */
  trackId: string | undefined;
  durationSec: number;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

export function PlayerProvider({ children }: { children: ReactNode }) {
  const [state, rawDispatch] = useReducer(
    reducer,
    DEFAULT_QUEUE,
    (queue) => createInitialPlayerState(queue, { positionSec: 74, liked: DEFAULT_LIKED }),
  );
  const reduceMotion = useReducedMotion();
  const [touched, setTouched] = useState(false);
  const dispatch = useCallback((action: PlayerAction) => {
    setTouched(true);
    rawDispatch(action);
  }, []);

  // Start the demo moving, unless the visitor asked for less motion.
  useEffect(() => {
    if (!reduceMotion) rawDispatch({ type: "play" });
  }, [reduceMotion]);

  // The demo clock: one tick a second while "playing".
  useEffect(() => {
    if (!state.playing) return;
    const timer = window.setInterval(() => rawDispatch({ type: "tick", deltaSec: 1 }), 1000);
    return () => window.clearInterval(timer);
  }, [state.playing]);

  const trackId = currentTrackId(state);
  const value = useMemo<PlayerContextValue>(
    () => ({
      state,
      dispatch,
      touched,
      trackId,
      durationSec: trackId ? durationOf(trackId) : 0,
    }),
    [state, dispatch, touched, trackId],
  );

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}

export function usePlayer(): PlayerContextValue {
  const context = useContext(PlayerContext);
  if (!context) throw new Error("usePlayer must be used inside <PlayerProvider>.");
  return context;
}
