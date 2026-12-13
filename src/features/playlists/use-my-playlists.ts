"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";

import { Problem, getJson } from "@/features/library/api-client";
import type { PlaylistSummary } from "@/lib/playlists/schema";

export interface MyPlaylistsState {
  readonly phase: "loading" | "ready" | "failed";
  readonly items: readonly PlaylistSummary[];
  /** With `containing`: the ids of the playlists that already hold that song. */
  readonly containing: ReadonlySet<string>;
  readonly failure: string | null;
  /** The database update (migration 4) has not been run. */
  readonly storageMissing: boolean;
}

const INITIAL: MyPlaylistsState = { phase: "loading", items: [], containing: new Set(), failure: null, storageMissing: false };

type Action =
  | { type: "loading" }
  | { type: "loaded"; items: readonly PlaylistSummary[]; containing: readonly string[] }
  | { type: "failed"; message: string; storageMissing: boolean }
  | { type: "added"; playlistId: string; count: number };

function reducer(state: MyPlaylistsState, action: Action): MyPlaylistsState {
  switch (action.type) {
    case "loading":
      return INITIAL;
    case "loaded":
      return { phase: "ready", items: action.items, containing: new Set(action.containing), failure: null, storageMissing: false };
    case "failed":
      return { phase: "failed", items: [], containing: new Set(), failure: action.message, storageMissing: action.storageMissing };
    case "added":
      return {
        ...state,
        containing: new Set([...state.containing, action.playlistId]),
        items: state.items.map((playlist) => (playlist.id === action.playlistId ? { ...playlist, trackCount: playlist.trackCount + action.count } : playlist)),
      };
  }
}

/**
 * The signed-in member's own playlists (at most 100, so one page). With
 * `containing` ("spotify:ID"), also which of them already hold that song.
 * `enabled: false` waits (a dialog that is not open asks for nothing).
 */
export function useMyPlaylists({ containing = null, enabled = true }: { containing?: string | null; enabled?: boolean } = {}) {
  const [state, dispatch] = useReducer(reducer, INITIAL);
  const controller = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    controller.current?.abort();
    const mine = new AbortController();
    controller.current = mine;
    dispatch({ type: "loading" });
    try {
      const url = containing ? `/api/v1/playlists?containing=${encodeURIComponent(containing)}` : "/api/v1/playlists";
      const data = await getJson<{ items: PlaylistSummary[]; containing?: string[] }>(url, mine.signal);
      dispatch({ type: "loaded", items: data.items, containing: data.containing ?? [] });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      const problem = error instanceof Problem ? error : new Problem("SONORA could not load your playlists.");
      dispatch({ type: "failed", message: problem.message, storageMissing: problem.unavailable });
    }
  }, [containing]);

  useEffect(() => {
    if (!enabled) return;
    void load();
    return () => controller.current?.abort();
  }, [enabled, load]);

  /** A song was added to this playlist: remember it, and count it. */
  const markAdded = useCallback((playlistId: string, count: number) => dispatch({ type: "added", playlistId, count }), []);

  return { state, reload: load, markAdded };
}
