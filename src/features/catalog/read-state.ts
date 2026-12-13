/**
 * State of one artist or album page: ONE read from SONORA's server (which asks
 * Spotify with the member's own connection). Pure, so it can be tested without
 * a browser.
 *
 * Answers belong to one address. An answer for a page the member has already
 * left is ignored, so moving quickly between two albums can never show one
 * album's songs under another's name.
 */
import { appendUnique } from "@/lib/library/catalog-list";
import type { CatalogResolveStatus } from "@/lib/music/catalog/types";
import type { AlbumResult } from "@/lib/music/search/types";

/** What the server sends for every artist / album read (always HTTP 200 for expected situations). */
export interface CatalogReadBody<T> {
  readonly status: CatalogResolveStatus;
  readonly message: string | null;
  readonly retryAfterSec: number | null;
  readonly data: T | null;
}

export interface ReadState<T> {
  readonly key: string;
  readonly phase: "loading" | "ready" | "failed";
  readonly status: CatalogResolveStatus | null;
  /** A plain sentence for any status other than "ok", or for a failed request. */
  readonly message: string | null;
  readonly retryAfterSec: number | null;
  readonly data: T | null;
}

export type ReadAction<T> =
  | { type: "loading"; key: string }
  | { type: "loaded"; key: string; body: CatalogReadBody<T> }
  | { type: "failed"; key: string; message: string };

export function createReadState<T>(key: string): ReadState<T> {
  return { key, phase: "loading", status: null, message: null, retryAfterSec: null, data: null };
}

export function readReducer<T>(state: ReadState<T>, action: ReadAction<T>): ReadState<T> {
  if (action.type === "loading") return createReadState<T>(action.key);
  if (action.key !== state.key) return state;
  switch (action.type) {
    case "loaded":
      return {
        ...state,
        phase: "ready",
        status: action.body.status,
        message: action.body.message,
        retryAfterSec: action.body.retryAfterSec,
        data: action.body.status === "ok" ? action.body.data : null,
      };
    case "failed":
      return { ...state, phase: "failed", status: null, message: action.message, retryAfterSec: null, data: null };
  }
}

/** One artist's albums, singles and EPs, loaded 10 at a time. */
export interface AlbumsState {
  readonly key: string;
  readonly phase: "loading" | "ready" | "failed";
  readonly status: CatalogResolveStatus | null;
  readonly message: string | null;
  readonly retryAfterSec: number | null;
  readonly items: readonly AlbumResult[];
  readonly nextCursor: string | null;
  readonly loadingMore: boolean;
}

export type AlbumsAction =
  | { type: "loading"; key: string }
  | { type: "moreLoading"; key: string }
  | {
      type: "loaded";
      key: string;
      append: boolean;
      body: CatalogReadBody<{ items: readonly AlbumResult[]; nextCursor: string | null }>;
    }
  | { type: "failed"; key: string; message: string; append: boolean };

export function createAlbumsState(key: string): AlbumsState {
  return { key, phase: "loading", status: null, message: null, retryAfterSec: null, items: [], nextCursor: null, loadingMore: false };
}

export function albumsReducer(state: AlbumsState, action: AlbumsAction): AlbumsState {
  if (action.type === "loading") return createAlbumsState(action.key);
  if (action.key !== state.key) return state;
  switch (action.type) {
    case "moreLoading":
      return { ...state, loadingMore: true, message: null };
    case "loaded": {
      const { body } = action;
      if (body.status !== "ok" || !body.data) {
        // A failed "show more" keeps the albums already on screen.
        if (action.append) return { ...state, loadingMore: false, message: body.message };
        return { ...state, phase: "ready", status: body.status, message: body.message, retryAfterSec: body.retryAfterSec, items: [], nextCursor: null, loadingMore: false };
      }
      return {
        ...state,
        phase: "ready",
        status: "ok",
        message: null,
        retryAfterSec: null,
        items: action.append ? appendUnique(state.items, body.data.items, (album) => album.providerId) : [...body.data.items],
        nextCursor: body.data.nextCursor,
        loadingMore: false,
      };
    }
    case "failed":
      if (action.append) return { ...state, loadingMore: false, message: action.message };
      return { ...state, phase: "failed", status: null, message: action.message, items: [], nextCursor: null, loadingMore: false };
  }
}

/** Albums first, then singles and EPs: the two groups an artist page shows. */
export function groupAlbums(items: readonly AlbumResult[]): { albums: AlbumResult[]; singles: AlbumResult[] } {
  const albums: AlbumResult[] = [];
  const singles: AlbumResult[] = [];
  for (const item of items) (item.albumType === "single" ? singles : albums).push(item);
  return { albums, singles };
}
