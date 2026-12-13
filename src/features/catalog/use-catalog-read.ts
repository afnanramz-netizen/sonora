"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";

import { Problem, getJson } from "@/features/library/api-client";
import type { AlbumResult } from "@/lib/music/search/types";

import {
  albumsReducer,
  createAlbumsState,
  createReadState,
  readReducer,
  type AlbumsState,
  type CatalogReadBody,
  type ReadState,
} from "./read-state";

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

function messageOf(error: unknown): string {
  return error instanceof Problem ? error.message : "SONORA could not load this page. Try again.";
}

/**
 * Loads one artist or album from SONORA's server (which asks Spotify with the
 * member's own connection). Changing the address, or leaving the page, cancels
 * what is still on its way.
 */
export function useCatalogRead<T>(url: string) {
  const [state, dispatch] = useReducer(readReducer<T>, url, createReadState<T>);
  const controller = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    controller.current?.abort();
    const mine = new AbortController();
    controller.current = mine;
    dispatch({ type: "loading", key: url });
    try {
      const body = await getJson<CatalogReadBody<T>>(url, mine.signal);
      dispatch({ type: "loaded", key: url, body });
    } catch (error) {
      if (isAbort(error)) return;
      dispatch({ type: "failed", key: url, message: messageOf(error) });
    }
  }, [url]);

  useEffect(() => {
    void load();
    return () => controller.current?.abort();
  }, [load]);

  // Until the new address's first answer is dispatched, show nothing from the old one.
  const view: ReadState<T> = state.key === url ? state : createReadState<T>(url);
  return { state: view, retry: load };
}

interface AlbumsBody {
  items: AlbumResult[];
  nextCursor: string | null;
}

/** An artist's albums, singles and EPs, 10 at a time, with "show more". */
export function useArtistAlbums(artistId: string) {
  const base = `/api/v1/music/artists/${artistId}/albums`;
  const [state, dispatch] = useReducer(albumsReducer, base, createAlbumsState);
  const controllers = useRef(new Set<AbortController>());
  const stateRef = useRef<AlbumsState>(state);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const load = useCallback(
    async (cursor: string | null) => {
      const mine = new AbortController();
      controllers.current.add(mine);
      const append = cursor !== null;
      dispatch({ type: append ? "moreLoading" : "loading", key: base });
      try {
        const body = await getJson<CatalogReadBody<AlbumsBody>>(append ? `${base}?cursor=${encodeURIComponent(cursor)}` : base, mine.signal);
        dispatch({ type: "loaded", key: base, append, body });
      } catch (error) {
        if (isAbort(error)) return;
        dispatch({ type: "failed", key: base, append, message: messageOf(error) });
      } finally {
        controllers.current.delete(mine);
      }
    },
    [base],
  );

  useEffect(() => {
    const open = controllers.current;
    void load(null);
    return () => {
      for (const controller of open) controller.abort();
      open.clear();
    };
  }, [load]);

  const loadMore = useCallback(() => {
    const current = stateRef.current;
    if (current.key !== base || !current.nextCursor || current.loadingMore) return;
    void load(current.nextCursor);
  }, [base, load]);

  const retry = useCallback(() => void load(null), [load]);

  const view: AlbumsState = state.key === base ? state : createAlbumsState(base);
  return { state: view, loadMore, retry };
}

