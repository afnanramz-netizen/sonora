"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";

import { trackKey, type LibraryProvider, type LikedOrder } from "@/lib/library/track-ref";
import type { ResolvedTrack } from "@/lib/music/library/types";

import { Problem, getJson } from "./api-client";
import {
  adjustCursor,
  collectionKey,
  collectionReducer,
  createCollectionState,
  type CollectionEntry,
  type CollectionKind,
  type CollectionState,
} from "./collection-state";

interface ListData {
  items: CollectionEntry[];
  nextCursor: string | null;
  total: number;
}

function listUrl(
  kind: CollectionKind,
  provider: LibraryProvider | null,
  order: LikedOrder,
  cursor: string | null,
  playlistId: string | undefined,
): string {
  if (kind === "playlist") return `/api/v1/playlists/${playlistId ?? ""}/tracks${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`;
  const params = new URLSearchParams();
  if (kind === "liked") {
    if (provider) params.set("provider", provider);
    params.set("order", order);
  }
  if (cursor) params.set("cursor", cursor);
  const text = params.toString();
  return `/api/v1/library/${kind === "liked" ? "liked" : "recent"}${text ? `?${text}` : ""}`;
}

/**
 * Loads one Library list: a page of saved ids (20 at a time) from SONORA's
 * database, then their current details from Spotify and YouTube. The ids appear
 * first and the details fill in as they arrive. Changing the list, or leaving
 * the page, cancels what is still on its way.
 */
export function useTrackCollection(input: {
  kind: CollectionKind;
  provider: LibraryProvider | null;
  order: LikedOrder;
  /** Only for kind "playlist". */
  playlistId?: string;
}) {
  const { kind, provider, order, playlistId } = input;
  const key = collectionKey(kind, provider, order, playlistId);

  const [state, dispatch] = useReducer(collectionReducer, key, createCollectionState);
  const stateRef = useRef<CollectionState>(state);
  const controllers = useRef(new Set<AbortController>());

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const resolve = useCallback(
    async (entries: readonly CollectionEntry[], signal: AbortSignal) => {
      if (entries.length === 0) return;
      try {
        const items = entries.map(trackKey).join(",");
        const data = await getJson<{ results: ResolvedTrack[] }>(`/api/v1/library/resolve?items=${encodeURIComponent(items)}`, signal);
        dispatch({ type: "resolved", key, results: data.results });
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        // The ids are still shown; each row says its details could not be read.
        const message = error instanceof Problem ? error.message : "The provider did not answer.";
        dispatch({
          type: "resolved",
          key,
          results: entries.map((entry) => ({
            provider: entry.provider,
            providerId: entry.providerId,
            status: "unavailable",
            track: null,
            message,
            retryAfterSec: null,
          })),
        });
      }
    },
    [key],
  );

  const load = useCallback(
    async (cursor: string | null) => {
      const controller = new AbortController();
      controllers.current.add(controller);
      const append = cursor !== null;
      dispatch({ type: append ? "moreLoading" : "loading", key });
      try {
        const data = await getJson<ListData>(listUrl(kind, provider, order, cursor, playlistId), controller.signal);
        dispatch({
          type: "loaded",
          key,
          entries: data.items,
          nextCursor: data.nextCursor,
          total: data.total,
          append,
          nowMs: Date.now(),
        });
        await resolve(data.items, controller.signal);
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        const problem = error instanceof Problem ? error : new Problem("SONORA could not load your library.");
        dispatch({ type: "failed", key, message: problem.message, append, storageMissing: problem.unavailable });
      } finally {
        controllers.current.delete(controller);
      }
    },
    [key, kind, provider, order, playlistId, resolve],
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
   * `removedAbove`: how many songs the member took out of the saved list since it
   * loaded (unliked on the Liked page). Each one moved the rest of the saved list up
   * by one place, so the next page starts one place earlier.
   */
  const loadMore = useCallback(
    (removedAbove = 0) => {
      const current = stateRef.current;
      if (current.key !== key || !current.nextCursor || current.loadingMore) return;
      void load(adjustCursor(current.nextCursor, removedAbove));
    },
    [key, load],
  );

  /** Asks again for the songs whose details could not be read (not the ones that no longer exist). */
  const retryDetails = useCallback(() => {
    const current = stateRef.current;
    const again = current.entries.filter((entry) => {
      const result = current.resolved[trackKey(entry)];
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

  /** Loads the list again from the start (after songs were added from somewhere else). */
  const reload = useCallback(() => {
    void load(null);
  }, [load]);

  /** A song leaves the list on screen (the caller has asked the server to remove it). */
  const removeEntry = useCallback((entryKey: string) => dispatch({ type: "removed", key, trackKey: entryKey }), [key]);
  /** A song takes the place of another on screen (the caller has asked the server to move it). */
  const moveEntryTo = useCallback((entryKey: string, targetKey: string) => dispatch({ type: "moved", key, trackKey: entryKey, targetKey }), [key]);
  /** The list as it is on screen right now, to put back if the server refuses a change. */
  const snapshot = useCallback(() => {
    const current = stateRef.current;
    return { entries: current.entries, total: current.total, nextCursor: current.nextCursor };
  }, []);
  const restore = useCallback(
    (saved: { entries: readonly CollectionEntry[]; total: number; nextCursor: string | null }) => dispatch({ type: "entriesReplaced", key, ...saved }),
    [key],
  );

  // Until the new list's first answer is dispatched, show nothing from the old one.
  const view = state.key === key ? state : createCollectionState(key);
  return { state: view, loadMore, retry, retryDetails, reload, removeEntry, moveEntryTo, snapshot, restore };
}
