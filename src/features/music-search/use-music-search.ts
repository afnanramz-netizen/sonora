"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";

import { MIN_QUERY_LENGTH } from "@/lib/music/search/query";
import type { ProviderSearchPage, SearchSource, SearchType } from "@/lib/music/search/types";

import {
  createSearchState,
  searchKey,
  searchReducer,
  searchUrl,
  sourcesFor,
  type SearchState,
  type SourceFilter,
} from "./search-state";

type Fetched = { ok: true; page: ProviderSearchPage } | { ok: false; message: string };

async function fetchPage(
  input: { source: SearchSource; type: SearchType; q: string; cursor?: string | null },
  signal: AbortSignal,
): Promise<Fetched> {
  try {
    const response = await fetch(searchUrl(input), { signal, cache: "no-store" });
    const body = (await response.json()) as
      | { ok: true; data: { page: ProviderSearchPage } }
      | { ok: false; error: { code: string; message: string } };
    if (body.ok) return { ok: true, page: body.data.page };
    if (body.error.code === "unauthenticated") {
      return { ok: false, message: "Your session has ended. Sign in again to keep searching." };
    }
    if (body.error.code === "rate_limited") {
      return { ok: false, message: "You are searching very fast. Wait a moment, then try again." };
    }
    return { ok: false, message: body.error.message };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    return { ok: false, message: "SONORA could not reach its server. Check your connection and try again." };
  }
}

/**
 * Loads the first page for every source the filter shows (once per search and
 * source: switching filters back and forth never repeats a request), and the
 * next page of one source on demand. A search that changes, or a page that
 * closes, cancels what is still on its way.
 */
export function useMusicSearch(input: { query: string; type: SearchType; filter: SourceFilter }) {
  const { query, type, filter } = input;
  const active = query.length >= MIN_QUERY_LENGTH;
  const key = searchKey(query, type);

  const [state, dispatch] = useReducer(searchReducer, key, createSearchState);
  const stateRef = useRef<SearchState>(state);
  const asked = useRef(new Set<string>());
  const controllers = useRef(new Map<string, AbortController>());

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const run = useCallback(
    async (source: SearchSource, cursor: string | null) => {
      const append = cursor !== null;
      const controllerKey = `${key}|${source}`;
      controllers.current.get(controllerKey)?.abort();
      const controller = new AbortController();
      controllers.current.set(controllerKey, controller);

      dispatch({ type: append ? "moreLoading" : "loading", key, source });
      try {
        const result = await fetchPage({ source, type, q: query, cursor }, controller.signal);
        if (result.ok) dispatch({ type: "loaded", key, source, page: result.page, append });
        else dispatch({ type: "failed", key, source, message: result.message, append });
      } catch {
        // Aborted: a newer request or a closed page replaced this one.
      }
    },
    [key, query, type],
  );

  // First page of every source the filter shows, once per search.
  const wanted = active ? sourcesFor(filter).join(",") : "";
  useEffect(() => {
    if (!wanted) return;
    for (const source of wanted.split(",") as SearchSource[]) {
      const id = `${key}|${source}`;
      if (asked.current.has(id)) continue;
      asked.current.add(id);
      void run(source, null);
    }
  }, [key, wanted, run]);

  // Cancel everything still on its way when the search changes or the page closes.
  useEffect(() => {
    const open = controllers.current;
    const requested = asked.current;
    return () => {
      for (const controller of open.values()) controller.abort();
      open.clear();
      // The same search typed again later must be asked again.
      requested.clear();
    };
  }, [key]);

  const loadMore = useCallback(
    (source: SearchSource) => {
      const section = stateRef.current.sections[source];
      if (stateRef.current.key === key && section.nextCursor && !section.loadingMore) void run(source, section.nextCursor);
    },
    [key, run],
  );

  const retry = useCallback(
    (source: SearchSource) => {
      const section = stateRef.current.sections[source];
      // A failed "load more" tries the same page again; anything else starts over.
      if (section.items.length > 0 && section.nextCursor) void run(source, section.nextCursor);
      else void run(source, null);
    },
    [run],
  );

  // Results belong to one search: until the new search's first answer is dispatched, show nothing stale.
  const view = state.key === key ? state : createSearchState(key);
  return { state: view, active, loadMore, retry };
}
