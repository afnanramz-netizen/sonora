"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";

import { Problem, getJson } from "@/features/library/api-client";
import { discoverSearch, type DiscoverParams } from "@/lib/rooms/discover-params";
import type { DiscoverPage } from "@/lib/rooms/types";

export interface DiscoverState {
  readonly phase: "ready" | "loading" | "failed";
  readonly page: DiscoverPage | null;
  readonly failure: string | null;
}

type Action = { type: "loading" } | { type: "loaded"; page: DiscoverPage } | { type: "failed"; message: string };

function reducer(state: DiscoverState, action: Action): DiscoverState {
  switch (action.type) {
    case "loading":
      return { ...state, phase: "loading", failure: null };
    case "loaded":
      return { phase: "ready", page: action.page, failure: null };
    case "failed":
      return { phase: "failed", page: state.page, failure: action.message };
  }
}

/**
 * The public room list for one search. The first page comes from the server with
 * the page; every change of search words, source, sort or page asks the discovery
 * route again (an older answer that arrives late is thrown away).
 */
export function useDiscover(initial: DiscoverPage | null, initialParams: DiscoverParams, params: DiscoverParams) {
  const [state, dispatch] = useReducer(reducer, { phase: initial ? "ready" : "loading", page: initial, failure: null });
  const controller = useRef<AbortController | null>(null);
  const skipFirst = useRef(initial !== null);
  const key = discoverSearch(params);
  const initialKey = discoverSearch(initialParams);

  const load = useCallback(async (search: string) => {
    controller.current?.abort();
    const mine = new AbortController();
    controller.current = mine;
    dispatch({ type: "loading" });
    try {
      const page = await getJson<DiscoverPage>(`/api/v1/rooms/discover${search}`, mine.signal);
      dispatch({ type: "loaded", page });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      dispatch({ type: "failed", message: error instanceof Problem ? error.message : "SONORA could not load the rooms." });
    }
  }, []);

  useEffect(() => {
    if (skipFirst.current && key === initialKey) {
      skipFirst.current = false;
      return;
    }
    skipFirst.current = false;
    void load(key);
    return () => controller.current?.abort();
  }, [key, initialKey, load]);

  const reload = useCallback(() => void load(key), [key, load]);
  return { state, reload };
}
