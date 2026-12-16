"use client";

import { SearchX, Sparkles } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterChips } from "@/components/ui/filter-chips";
import { FormAlert } from "@/components/ui/form-alert";
import { SearchBar } from "@/components/ui/search-bar";
import { Tabs, panelId, tabId } from "@/components/ui/tabs";
import { MAX_QUERY_LENGTH, MIN_QUERY_LENGTH, normalizeQuery } from "@/lib/music/search/query";
import { SEARCH_TYPES, SOURCE_LABEL, TYPE_LABEL, type SearchSource, type SearchType } from "@/lib/music/search/types";
import { spotifyStatusMessage, type SpotifyStatus } from "@/lib/music/spotify/status";

import { focusSearch, showResults } from "@/features/universe/destinations/destination-data";
import { DestinationStage } from "@/features/universe/destinations/destination-stage";

import { PopularMusic } from "./popular-music";
import { ProviderSection } from "./provider-section";
import { RecentSearches } from "./recent-searches";
import { recentSearchesStore, matchRecent } from "../recent-searches";
import { FILTERS, sourcesFor, type SourceFilter } from "../search-state";
import { useDebouncedValue } from "../use-debounced-value";
import { useMusicSearch } from "../use-music-search";

/** Waits this long after the last key press before searching (YouTube's daily allowance is small). */
const DEBOUNCE_MS = 600;
/** In the "All" view each source shows this many results, with a link to the rest. */
const PREVIEW_COUNT = 5;

const FILTER_LABEL: Record<SourceFilter, string> = { all: "All", ...SOURCE_LABEL };
const FILTER_BY_LABEL = Object.fromEntries(FILTERS.map((filter) => [FILTER_LABEL[filter], filter])) as Record<string, SourceFilter>;
const TYPE_TABS = SEARCH_TYPES.map((type) => ({ id: type, label: TYPE_LABEL[type] }));

export interface InitialSearch {
  readonly q: string;
  readonly type: SearchType;
  readonly source: SourceFilter;
  readonly spotifyStatus: SpotifyStatus | null;
}

/** Reads ?q=&type=&source= without trusting them. */
export function readInitialSearch(params: URLSearchParams, spotifyStatus: SpotifyStatus | null): InitialSearch {
  const type = params.get("type");
  const source = params.get("source");
  return {
    q: normalizeQuery(params.get("q") ?? "").slice(0, MAX_QUERY_LENGTH),
    type: (SEARCH_TYPES as readonly string[]).includes(type ?? "") ? (type as SearchType) : "track",
    source: (FILTERS as readonly string[]).includes(source ?? "") ? (source as SourceFilter) : "all",
    spotifyStatus,
  };
}

/**
 * Discover: one search box over SONORA, Spotify and YouTube. The filter and the
 * song/artist/album/playlist tabs change what is shown without losing the typed
 * query, and each source keeps its own results, so switching never repeats a
 * request. With nothing typed it shows recent searches and real YouTube data.
 */
export function SearchHome({ initial }: { initial: InitialSearch }) {
  const [input, setInput] = useState(initial.q);
  // Set by Enter or a recent-search click, so the search starts without waiting for the pause in typing.
  const [forced, setForced] = useState<string | null>(initial.q === "" ? null : initial.q);
  const [type, setType] = useState<SearchType>(initial.type);
  const [filter, setFilter] = useState<SourceFilter>(initial.source);

  const recent = useSyncExternalStore(
    recentSearchesStore.subscribe,
    recentSearchesStore.getSnapshot,
    recentSearchesStore.getServerSnapshot,
  );

  const typed = normalizeQuery(input);
  const settled = useDebouncedValue(typed, DEBOUNCE_MS);
  const query = forced !== null && forced === typed ? forced : settled;
  const { state, active, loadMore, retry } = useMusicSearch({ query, type, filter });

  // Keep the address shareable (and Back/Refresh working) without reloading the page.
  useEffect(() => {
    const params = new URLSearchParams();
    if (query.length >= MIN_QUERY_LENGTH) params.set("q", query);
    if (type !== "track") params.set("type", type);
    if (filter !== "all") params.set("source", filter);
    const text = params.toString();
    window.history.replaceState(window.history.state, "", text ? `/discover?${text}` : "/discover");
  }, [query, type, filter]);

  const connectHref = `/auth/spotify/start?next=${encodeURIComponent(
    `/discover${active ? `?${new URLSearchParams({ q: query, ...(type !== "track" ? { type } : {}), ...(filter !== "all" ? { source: filter } : {}) }).toString()}` : ""}`,
  )}`;

  const submit = useCallback((value: string) => {
    const text = normalizeQuery(value);
    setInput(text);
    if (text.length >= MIN_QUERY_LENGTH) {
      setForced(text);
      recentSearchesStore.add(text);
    }
  }, []);

  const rememberQuery = useCallback(() => {
    if (query.length >= MIN_QUERY_LENGTH) recentSearchesStore.add(query);
  }, [query]);

  const suggestions = matchRecent(recent, typed);
  const sources = sourcesFor(filter);
  const showHome = !active;
  const allEmpty =
    active &&
    sources.every((source) => {
      const section = state.sections[source];
      return section.phase === "ready" && section.page?.status === "ok" && section.items.length === 0;
    });

  const spotifyNotice = initial.spotifyStatus ? spotifyStatusMessage(initial.spotifyStatus) : null;

  return (
    <div className="space-y-8">
      <PageHeader
        title="Discover"
        description="Search songs, artists, albums and playlists from SONORA, Spotify and YouTube, all in one place."
        actions={
          <Button href="/discover/sample" variant="ghost" size="sm">
            Sample content (demo)
          </Button>
        }
      />

      <DestinationStage kind="discover" caption="Search songs, artists, albums and playlists" onCore={focusSearch} coreHint="Search music" onPanel={showResults} panelHint="See what is below" className="mt-0" />

      {spotifyNotice ? (
        <FormAlert tone={spotifyNotice.tone === "error" ? "danger" : spotifyNotice.tone === "success" ? "success" : "info"}>
          {spotifyNotice.text}
        </FormAlert>
      ) : null}

      <div className="space-y-3">
        <SearchBar
          value={input}
          onChange={setInput}
          onSubmit={submit}
          label="Search music"
          placeholder="Search songs, artists, albums, playlists..."
          className="h-14 text-base"
        />
        {typed.length > 0 && typed.length < MIN_QUERY_LENGTH ? (
          <p className="px-2 text-sm text-ink-muted">Type at least {MIN_QUERY_LENGTH} characters to search.</p>
        ) : null}
        {!showHome || typed.length > 0 ? (
          <RecentSearches items={suggestions} onPick={submit} onRemove={recentSearchesStore.remove} />
        ) : null}
      </div>

      <div className="space-y-3">
        <Tabs
          tabs={TYPE_TABS}
          value={type}
          onChange={(id) => setType(id as SearchType)}
          prefix="search-type"
          label="What to search for"
        />
        <FilterChips
          label="Music source"
          options={FILTERS.map((item) => FILTER_LABEL[item])}
          value={FILTER_LABEL[filter]}
          onChange={(label) => setFilter(FILTER_BY_LABEL[label] ?? "all")}
        />
      </div>

      <div role="tabpanel" id={panelId("search-type", type)} aria-labelledby={tabId("search-type", type)} className="space-y-8">
        {showHome ? (
          <>
            <RecentSearches
              heading="Recent searches"
              items={recent}
              onPick={submit}
              onRemove={recentSearchesStore.remove}
              onClear={recentSearchesStore.clear}
            />
            {filter === "all" || filter === "youtube" ? <PopularMusic onOpen={() => undefined} /> : null}
            <div className="glass flex items-start gap-3 rounded-card p-5">
              <Sparkles className="mt-0.5 size-5 shrink-0 text-accent-text" aria-hidden="true" />
              <p className="text-sm leading-6 text-ink-muted">
                Search for a song, an artist or an album, then press Play to listen here. The heart saves a song to your Liked songs, and your playlists,
                saved albums and followed artists are in your{" "}
                <Link href="/library" className="font-semibold text-ink underline">
                  Library
                </Link>
                .
              </p>
            </div>
          </>
        ) : (
          <>
            <p className="sr-only" role="status" aria-live="polite">
              Searching for {query}
            </p>
            {allEmpty ? (
              <EmptyState
                icon={<SearchX className="size-6" />}
                title="No results"
                description={`Nothing matched “${query}”. Check the spelling, try fewer words, or switch the source.`}
              />
            ) : (
              sources.map((source: SearchSource) => (
                <ProviderSection
                  key={source}
                  source={source}
                  type={type}
                  query={query}
                  section={state.sections[source]}
                  previewCount={filter === "all" ? PREVIEW_COUNT : undefined}
                  connectHref={connectHref}
                  onSeeAll={() => setFilter(source)}
                  onLoadMore={() => loadMore(source)}
                  onRetry={() => retry(source)}
                  onOpen={rememberQuery}
                />
              ))
            )}
          </>
        )}
      </div>
    </div>
  );
}

