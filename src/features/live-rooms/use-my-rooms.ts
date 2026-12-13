"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";

import { Problem, getJson } from "@/features/library/api-client";
import type { RoomChoice } from "@/lib/rooms/add-songs";

export interface MyRoomsState {
  readonly phase: "loading" | "ready" | "failed";
  readonly rooms: readonly RoomChoice[];
  /** With an `item`: the ids of the rooms whose queue already holds that song. */
  readonly containing: ReadonlySet<string>;
  readonly failure: string | null;
}

const INITIAL: MyRoomsState = { phase: "loading", rooms: [], containing: new Set(), failure: null };

type Action =
  | { type: "loading" }
  | { type: "loaded"; rooms: readonly RoomChoice[]; containing: readonly string[] }
  | { type: "failed"; message: string }
  | { type: "held"; roomId: string };

function reducer(state: MyRoomsState, action: Action): MyRoomsState {
  switch (action.type) {
    case "loading":
      return INITIAL;
    case "loaded":
      return { phase: "ready", rooms: action.rooms, containing: new Set(action.containing), failure: null };
    case "failed":
      return { phase: "failed", rooms: [], containing: new Set(), failure: action.message };
    case "held":
      return { ...state, containing: new Set([...state.containing, action.roomId]) };
  }
}

/**
 * The signed-in member's own rooms (at most 50). With `item` ("spotify:ID"), also
 * which of them already hold that song. `enabled: false` waits: a dialog that is
 * not open asks for nothing.
 */
export function useMyRooms({ item = null, enabled = true }: { item?: string | null; enabled?: boolean } = {}) {
  const [state, dispatch] = useReducer(reducer, INITIAL);
  const controller = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    controller.current?.abort();
    const mine = new AbortController();
    controller.current = mine;
    dispatch({ type: "loading" });
    try {
      const url = item ? `/api/v1/rooms/mine?item=${encodeURIComponent(item)}` : "/api/v1/rooms/mine";
      const data = await getJson<{ rooms: RoomChoice[]; containing: string[] }>(url, mine.signal);
      dispatch({ type: "loaded", rooms: data.rooms, containing: data.containing });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      const problem = error instanceof Problem ? error : new Problem("SONORA could not load your rooms.");
      dispatch({ type: "failed", message: problem.message });
    }
  }, [item]);

  useEffect(() => {
    if (!enabled) return;
    void load();
    return () => controller.current?.abort();
  }, [enabled, load]);

  /** The song was added to this room: remember it, so its button says so. */
  const markHeld = useCallback((roomId: string) => dispatch({ type: "held", roomId }), []);

  return { state, reload: load, markHeld };
}
