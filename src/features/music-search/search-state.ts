/**
 * The page's search results, as pure functions so they can be tested without a
 * browser. One section per music source; each keeps its own results, paging
 * marker and status, so a slow or failing source never blocks the others.
 */
import type { MusicResult, ProviderSearchPage, SearchSource, SearchType } from "@/lib/music/search/types";
import { SEARCH_SOURCES } from "@/lib/music/search/types";

export interface Section {
  /** idle: not asked yet. loading: first page on its way. ready: the page (or failure) arrived. */
  readonly phase: "idle" | "loading" | "ready";
  /** The latest page's status and message. null until a page arrives. */
  readonly page: ProviderSearchPage | null;
  /** Every result so far, first page then each "load more", without duplicates. */
  readonly items: readonly MusicResult[];
  readonly nextCursor: string | null;
  readonly loadingMore: boolean;
  /** SONORA could not reach its own server (network, signed out). */
  readonly failure: string | null;
}

export interface SearchState {
  /** The search these sections belong to. Answers for any other key are ignored. */
  readonly key: string;
  readonly sections: Readonly<Record<SearchSource, Section>>;
}

const emptySection: Section = { phase: "idle", page: null, items: [], nextCursor: null, loadingMore: false, failure: null };

export const searchKey = (query: string, type: SearchType) => `${type}|${query}`;

export function createSearchState(key: string): SearchState {
  return {
    key,
    sections: { sonora: emptySection, spotify: emptySection, youtube: emptySection },
  };
}

export type SearchAction =
  | { type: "loading"; key: string; source: SearchSource }
  | { type: "moreLoading"; key: string; source: SearchSource }
  | { type: "loaded"; key: string; source: SearchSource; page: ProviderSearchPage; append: boolean }
  | { type: "failed"; key: string; source: SearchSource; message: string; append: boolean };

/** Same item from the same provider (and kind) is the same result. */
export const resultKey = (result: Pick<MusicResult, "provider" | "kind" | "providerId">) =>
  `${result.provider}:${result.kind}:${result.providerId}`;

/** Adds `incoming` after `existing`, dropping anything already there. */
export function mergeResults(existing: readonly MusicResult[], incoming: readonly MusicResult[]): MusicResult[] {
  const seen = new Set(existing.map(resultKey));
  const merged = [...existing];
  for (const item of incoming) {
    const key = resultKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  return merged;
}

function withSection(state: SearchState, source: SearchSource, section: Section): SearchState {
  return { ...state, sections: { ...state.sections, [source]: section } };
}

export function searchReducer(state: SearchState, action: SearchAction): SearchState {
  // A new search starts clean. A late answer for an old search is dropped.
  if (action.key !== state.key) {
    if (action.type !== "loading") return state;
    state = createSearchState(action.key);
  }
  const current = state.sections[action.source];

  switch (action.type) {
    case "loading":
      return withSection(state, action.source, { ...emptySection, phase: "loading" });
    case "moreLoading":
      return withSection(state, action.source, { ...current, loadingMore: true, failure: null });
    case "loaded": {
      const items = action.append ? mergeResults(current.items, action.page.items) : mergeResults([], action.page.items);
      return withSection(state, action.source, {
        phase: "ready",
        page: action.page,
        items,
        nextCursor: action.page.status === "ok" ? action.page.nextCursor : null,
        loadingMore: false,
        failure: null,
      });
    }
    case "failed":
      // A failed "load more" keeps the results already on screen.
      return withSection(
        state,
        action.source,
        action.append
          ? { ...current, loadingMore: false, failure: action.message }
          : { ...emptySection, phase: "ready", failure: action.message },
      );
  }
}

/** Which sources a filter shows. */
export type SourceFilter = "all" | SearchSource;
export const FILTERS: readonly SourceFilter[] = ["all", ...SEARCH_SOURCES];

/**
 * Real catalogues first. SONORA Music has nothing to show yet ("coming soon"), so in the
 * "All" view it comes last instead of pushing the results below the fold.
 */
const ALL_ORDER: readonly SearchSource[] = ["spotify", "youtube", "sonora"];

export function sourcesFor(filter: SourceFilter): readonly SearchSource[] {
  return filter === "all" ? ALL_ORDER : [filter];
}

/** The request address for one provider search. */
export function searchUrl(input: { source: SearchSource; type: SearchType; q: string; cursor?: string | null }): string {
  const params = new URLSearchParams({ source: input.source, type: input.type, q: input.q });
  if (input.cursor) params.set("cursor", input.cursor);
  return `/api/v1/music/search?${params.toString()}`;
}
