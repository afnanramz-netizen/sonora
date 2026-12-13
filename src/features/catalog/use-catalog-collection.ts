"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";

import { Problem, getJson } from "@/features/library/api-client";
import type { CatalogEntry } from "@/lib/library/catalog-failure";
import type { CatalogKind, CatalogOrder } from "@/lib/library/catalog-ref";
import type { ResolvedCatalogItem } from "@/lib/music/catalog/types";

import {
  catalogCollectionKey,
  catalogCollectionReducer,
  createCatalogCollectionState,
  type CatalogCollectionState,
} from "./collection-state";

interface ListData {
  items: CatalogEntry[];
  nextCursor: string | null;
  total: number;
}

const ROUTE: Record<CatalogKind, string> = { album: "albums", artist: "artists" };

function listUrl(kind: CatalogKind, order: CatalogOrder, cursor: string | null): string {
  const params = new URLSearchParams({ order });
  if (cursor) params.set("cursor", cursor);
  return `/api/v1/library/${ROUTE[kind]}?${params.toString()}`;
}

/**
 * Loads one Library list of saved albums or followed artists: a page of saved
 * ids (20 at a time) from SONORA's database, then their current details from
 * Spotify. The ids appear first and the details fill in as they arrive. Changing
 * the list, or leaving the page, cancels what is still on its way.
 */
export function useCatalogCollection(input: { kind: CatalogKind; order: CatalogOrder }) {
  const { kind, order } = input;
  const key = catalogCollectionKey(kind, order);

  const [state, dispatch] = useReducer(catalogCollectionReducer, key, createCatalogCollectionState);
  const stateRef = useRef<CatalogCollectionState>(state);
  const controllers = useRef(new Set<AbortController>());

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const resolve = useCallback(
    async (entries: readonly CatalogEntry[], signal: AbortSignal) => {
      if (entries.length === 0) return;
      try {
        const ids = entries.map((entry) => entry.providerId).join(",");
        const data = await getJson<{ results: ResolvedCatalogItem[] }>(`/api/v1/library/${ROUTE[kind]}/resolve?items=${encodeURIComponent(ids)}`, signal);
        dispatch({ type: "resolved", key, results: data.results });
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        // The ids are still shown; each row says its details could not be read.
        const message = error instanceof Problem ? error.message : "Spotify did not answer.";
        dispatch({
          type: "resolved",
          key,
          results: entries.map((entry) => ({ providerId: entry.providerId, status: "unavailable", item: null, message, retryAfterSec: null })),
        });
      }
    },
    [key, kind],
  );

  const load = useCallback(
    async (cursor: string | null) => {
      const controller = new AbortController();
      controllers.current.add(controller);
      const append = cursor !== null;
      dispatch({ type: append ? "moreLoading" : "loading", key });
      try {
        const data = await getJson<ListData>(listUrl(kind, order, cursor), controller.signal);
        dispatch({ type: "loaded", key, entries: data.items, nextCursor: data.nextCursor, total: data.total, append, nowMs: Date.now() });
        await resolve(data.items, controller.signal);
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        const problem = error instanceof Problem ? error : new Problem("SONORA could not load your library.");
        dispatch({ type: "failed", key, message: problem.message, append, storageMissing: problem.unavailable });
      } finally {
        controllers.current.delete(controller);
      }
    },
    [key, kind, order, resolve],
  );

  useEffect(() => {
    const open = controllers.current;
    void load(null);
    return () => {
      for (const controller of open) controller.abort();
      open.clear();
    };
  }, [load]);

  /**
   * `removedAbove`: how many items the member took out of the saved list since it
   * loaded. Each one moved the rest of the saved list up by one place, so the next
   * page starts one place earlier.
   */
  const loadMore = useCallback(
    (removedAbove = 0) => {
      const current = stateRef.current;
      if (current.key !== key || !current.nextCursor || current.loadingMore) return;
      const offset = Math.max(0, Number(current.nextCursor) - Math.max(0, removedAbove));
      void load(String(offset));
    },
    [key, load],
  );

  /** Asks again for the entries whose details could not be read (not the ones that no longer exist). */
  const retryDetails = useCallback(() => {
    const current = stateRef.current;
    const again = current.entries.filter((entry) => {
      const result = current.resolved[entry.providerId];
      return !result || (result.status !== "ok" && result.status !== "not_found");
    });
    if (again.length === 0) return;
    const controller = new AbortController();
    controllers.current.add(controller);
    dispatch({ type: "resolving", key });
    void resolve(again.slice(0, 20), controller.signal).finally(() => controllers.current.delete(controller));
  }, [key, resolve]);

  const retry = useCallback(() => {
    const current = stateRef.current;
    if (current.entries.length > 0 && current.nextCursor) loadMore();
    else void load(null);
  }, [loadMore, load]);

  // Until the new list's first answer is dispatched, show nothing from the old one.
  const view = state.key === key ? state : createCatalogCollectionState(key);
  return { state: view, loadMore, retry, retryDetails };
}
