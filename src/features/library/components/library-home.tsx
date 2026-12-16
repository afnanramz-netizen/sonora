"use client";

import { Trash2 } from "lucide-react";
import { useState, useTransition } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { useToast } from "@/components/providers/toast-provider";
import { Button } from "@/components/ui/button";
import { FilterChips } from "@/components/ui/filter-chips";
import { SearchBar } from "@/components/ui/search-bar";
import { Tabs, panelId, tabId } from "@/components/ui/tabs";
import { CatalogCollection } from "@/features/catalog/components/catalog-collection";
import { PlayAllButtons } from "@/features/player/components/play-all-buttons";
import { LikedSongsActions } from "@/features/playlists/components/liked-songs-actions";
import { PlaylistsTab } from "@/features/playlists/components/playlists-tab";
import type { LibraryProvider, LikedOrder } from "@/lib/library/track-ref";

import { clearRecentAction } from "../actions";
import { DestinationStage } from "@/features/universe/destinations/destination-stage";

import type { LibraryTab } from "../tabs";

import { TrackCollection } from "./track-collection";
import { attempt } from "@/lib/actions/attempt";


const TABS = [
  { id: "liked", label: "Liked songs" },
  { id: "recent", label: "Recently played" },
  { id: "playlists", label: "Playlists" },
  { id: "albums", label: "Albums" },
  { id: "artists", label: "Artists" },
];

const SOURCE_OPTIONS = ["All", "Spotify", "YouTube"] as const;
const PROVIDER_BY_LABEL: Record<string, LibraryProvider | null> = { All: null, Spotify: "spotify", YouTube: "youtube" };
const SORT_OPTIONS = ["Recently added", "Oldest first"] as const;

const SEARCH_LABEL: Record<LibraryTab, string> = {
  liked: "Search your liked songs",
  recent: "Search your recently played songs",
  playlists: "Search your playlists",
  albums: "Search your saved albums",
  artists: "Search your followed artists",
};

/**
 * Your Library. Liked songs, recently played, playlists, saved albums and followed
 * artists are real. Everything but playlists belongs to the signed-in member alone
 * (a private list in SONORA's database, only provider ids, with each item's details
 * read live); playlists are private until the member shares them.
 */
export function LibraryHome({ initialTab = "liked" }: { initialTab?: LibraryTab }) {
  const toast = useToast();
  const [tab, setTab] = useState<LibraryTab>(initialTab);
  const [sourceLabel, setSourceLabel] = useState<string>("All");
  const [sortLabel, setSortLabel] = useState<string>(SORT_OPTIONS[0]);
  const [query, setQuery] = useState("");
  const [clearing, startClearing] = useTransition();
  // Bumped after clearing history, so the list loads again from scratch.
  const [recentRun, setRecentRun] = useState(0);

  const isList = tab === "liked" || tab === "recent" || tab === "albums" || tab === "artists";
  const order: LikedOrder = sortLabel === "Oldest first" ? "oldest" : "newest";
  const hasSort = tab === "liked" || tab === "albums" || tab === "artists";

  function clearHistory() {
    startClearing(async () => {
      const result = await attempt(() => clearRecentAction());
      if (result.ok) {
        setRecentRun((run) => run + 1);
        toast({ title: "Recently played cleared", tone: "success" });
      } else {
        toast({ title: "Could not clear your history", description: result.error.message, tone: "warning" });
      }
    });
  }

  return (
    <div>
      <PageHeader
        title="Your Library"
        description="Your liked songs, what you played, your playlists, saved albums and followed artists. Everything except playlists you share is only yours. SONORA saves just the provider's id, and reads the details live from Spotify or YouTube."
        actions={
          <Button href="/library/sample" variant="ghost" size="sm">
            Sample content (demo)
          </Button>
        }
      />

      <DestinationStage
        kind="library"
        caption={`Showing: ${TABS.find((entry) => entry.id === tab)?.label ?? "your library"}`}
        spots={TABS.map((entry) => ({ id: entry.id, label: String(entry.label) }))}
        active={tab}
        onSpot={(id) => setTab(id as LibraryTab)}
      />

      <div className="mt-8 flex flex-col gap-4">
        <Tabs tabs={TABS} value={tab} onChange={(id) => setTab(id as LibraryTab)} prefix="library" label="Library sections" />

        {isList ? (
          <div className="flex flex-col gap-3">
            {tab === "liked" || tab === "recent" ? (
              <FilterChips label="Music source" options={SOURCE_OPTIONS} value={sourceLabel} onChange={setSourceLabel} />
            ) : null}
            {hasSort ? (
              <FilterChips
                label={tab === "liked" ? "Sort liked songs" : tab === "albums" ? "Sort saved albums" : "Sort followed artists"}
                options={SORT_OPTIONS}
                value={sortLabel}
                onChange={setSortLabel}
              />
            ) : null}
            <div className="flex flex-wrap items-center gap-3">
              <SearchBar
                value={query}
                onChange={setQuery}
                label={SEARCH_LABEL[tab]}
                placeholder={tab === "artists" ? "Search by artist name..." : tab === "albums" ? "Search by album or artist..." : "Search by title, artist or album..."}
                className="w-full max-w-sm"
              />
              {tab === "liked" ? <PlayAllButtons source={{ kind: "liked", provider: PROVIDER_BY_LABEL[sourceLabel] ?? null, order }} /> : null}
              {tab === "recent" ? <PlayAllButtons source={{ kind: "recent" }} /> : null}
              {tab === "recent" ? (
                <Button variant="ghost" size="sm" onClick={clearHistory} disabled={clearing}>
                  <Trash2 className="size-4" aria-hidden="true" /> Clear history
                </Button>
              ) : null}
              {tab === "liked" ? <LikedSongsActions provider={PROVIDER_BY_LABEL[sourceLabel] ?? null} /> : null}
            </div>
          </div>
        ) : null}
      </div>

      <section role="tabpanel" id={panelId("library", tab)} aria-labelledby={tabId("library", tab)} className="mt-8">
        {tab === "liked" ? (
          <TrackCollection
            key="liked"
            kind="liked"
            provider={PROVIDER_BY_LABEL[sourceLabel] ?? null}
            order={order}
            query={query}
            connectHref="/auth/spotify/start?next=/library"
          />
        ) : null}
        {tab === "recent" ? (
          <TrackCollection
            key={`recent-${recentRun}`}
            kind="recent"
            provider={null}
            order="newest"
            query={query}
            connectHref="/auth/spotify/start?next=/library"
          />
        ) : null}
        {tab === "playlists" ? <PlaylistsTab /> : null}
        {tab === "albums" || tab === "artists" ? (
          <CatalogCollection
            key={tab}
            kind={tab === "albums" ? "album" : "artist"}
            order={order}
            query={query}
            connectHref="/auth/spotify/start?next=/library"
          />
        ) : null}
      </section>
    </div>
  );
}
