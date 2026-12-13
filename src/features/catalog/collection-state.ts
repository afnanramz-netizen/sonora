/**
 * State of one Library list of saved albums or followed artists: a page of saved
 * ids from SONORA's database, then their LIVE details from Spotify. Pure, so it
 * can be tested without a browser.
 *
 * Answers belong to one list (kind + sort order). An answer for a list the
 * member has already left is ignored.
 */
import { appendUnique } from "@/lib/library/catalog-list";
import type { CatalogEntry } from "@/lib/library/catalog-failure";
import type { CatalogKind, CatalogOrder } from "@/lib/library/catalog-ref";
import type { ResolvedCatalogItem } from "@/lib/music/catalog/types";

export interface CatalogCollectionState {
  readonly key: string;
  readonly phase: "loading" | "ready" | "failed";
  readonly entries: readonly CatalogEntry[];
  readonly resolved: Readonly<Record<string, ResolvedCatalogItem>>;
  readonly nextCursor: string | null;
  readonly total: number;
  readonly loadingMore: boolean;
  /** True from the moment ids arrive until their details have been asked for. */
  readonly resolving: boolean;
  /** The time the latest page arrived, read when the data arrives and never while rendering. */
  readonly loadedAtMs: number;
  readonly failure: string | null;
  /** The database update (migration 5) has not been run. */
  readonly storageMissing: boolean;
}

export type CatalogCollectionAction =
  | { type: "loading"; key: string }
  | { type: "moreLoading"; key: string }
  | { type: "loaded"; key: string; entries: readonly CatalogEntry[]; nextCursor: string | null; total: number; append: boolean; nowMs: number }
  | { type: "resolving"; key: string }
  | { type: "resolved"; key: string; results: readonly ResolvedCatalogItem[] }
  | { type: "failed"; key: string; message: string; append: boolean; storageMissing?: boolean };

export function catalogCollectionKey(kind: CatalogKind, order: CatalogOrder): string {
  return `${kind}|${order}`;
}

export function createCatalogCollectionState(key: string): CatalogCollectionState {
  return {
    key,
    phase: "loading",
    entries: [],
    resolved: {},
    nextCursor: null,
    total: 0,
    loadingMore: false,
    resolving: false,
    loadedAtMs: 0,
    failure: null,
    storageMissing: false,
  };
}

export function catalogCollectionReducer(state: CatalogCollectionState, action: CatalogCollectionAction): CatalogCollectionState {
  if (action.type === "loading") return createCatalogCollectionState(action.key);
  if (action.key !== state.key) return state;

  switch (action.type) {
    case "moreLoading":
      return { ...state, loadingMore: true, failure: null };
    case "loaded":
      return {
        ...state,
        phase: "ready",
        entries: action.append ? appendUnique(state.entries, action.entries, (entry) => entry.providerId) : [...action.entries],
        nextCursor: action.nextCursor,
        total: action.total,
        loadingMore: false,
        resolving: action.entries.length > 0,
        loadedAtMs: action.nowMs,
        failure: null,
        storageMissing: false,
      };
    case "resolving":
      return { ...state, resolving: true };
    case "resolved": {
      const resolved = { ...state.resolved };
      for (const result of action.results) resolved[result.providerId] = result;
      return { ...state, resolved, resolving: false };
    }
    case "failed":
      // A failed "load more" keeps what is already on screen.
      if (action.append) return { ...state, loadingMore: false, failure: action.message };
      return { ...state, phase: "failed", loadingMore: false, resolving: false, failure: action.message, storageMissing: action.storageMissing === true };
  }
}

/** Statuses of entries whose live details could not be read, for the list's summary notice. */
export function unresolvedCatalogStatuses(state: CatalogCollectionState): ReadonlySet<ResolvedCatalogItem["status"]> {
  const statuses = new Set<ResolvedCatalogItem["status"]>();
  for (const entry of state.entries) {
    const result = state.resolved[entry.providerId];
    if (result && result.status !== "ok") statuses.add(result.status);
  }
  return statuses;
}

/** Whether an album (name, artists) or artist (name) matches the member's own filter text. */
export function matchesCatalogText(kind: CatalogKind, resolved: ResolvedCatalogItem | undefined, query: string): boolean {
  const text = query.trim().toLowerCase();
  if (text === "") return true;
  const item = resolved?.item;
  if (!item) return false;
  if (kind === "album" && item.kind === "album") return [item.title, ...item.artists].some((part) => part.toLowerCase().includes(text));
  if (kind === "artist" && item.kind === "artist") return item.title.toLowerCase().includes(text);
  return false;
}
