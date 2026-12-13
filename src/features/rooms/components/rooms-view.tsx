"use client";

import { Radio, SearchX } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { CreateRoomButton } from "@/components/rooms/create-room-button";
import { RoomCard } from "@/components/rooms/room-card";
import { FilterChips } from "@/components/ui/filter-chips";
import { SearchBar } from "@/components/ui/search-bar";
import { Tabs, panelId, tabId } from "@/components/ui/tabs";
import { rooms } from "@/lib/mock-data/rooms";
import { filterRooms, type RoomListTab } from "@/lib/search/filter";
import { ROOM_CATEGORIES } from "@/types/content";

import { toSearchableRoom } from "../room-search";

const searchable = rooms.map(toSearchableRoom);

const tabs = [
  { id: "all", label: "All" },
  { id: "live", label: "Live" },
  { id: "friends", label: "Friends" },
  { id: "popular", label: "Popular" },
] as const satisfies ReadonlyArray<{ id: RoomListTab; label: string }>;

const categoryOptions = ["All", ...ROOM_CATEGORIES] as const;

/** The Rooms page: tabs, category chips and search all narrow the same list. */
export function RoomsView({ live }: { live?: ReactNode }) {
  const [tab, setTab] = useState<RoomListTab>("all");
  const [category, setCategory] = useState<string>("All");
  const [query, setQuery] = useState("");

  const results = useMemo(
    () => filterRooms(searchable, { query, tab, category }),
    [query, tab, category],
  );

  const filtering = tab !== "all" || category !== "All" || query.trim() !== "";

  function reset() {
    setTab("all");
    setCategory("All");
    setQuery("");
  }

  return (
    <div>
      <PageHeader
        title="Rooms"
        description="Rooms you create or join are real. The sample rooms further down are demo content."
        actions={<CreateRoomButton size="md" />}
      />

      {live ? <div className="mt-8">{live}</div> : null}

      <h2 className="font-display mt-12 text-3xl text-ink">Sample rooms</h2>
      <p className="mt-2 text-sm text-ink-muted">Demo content. Nobody is really listening.</p>

      <div className="mt-6 flex flex-col gap-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <Tabs
            tabs={tabs}
            value={tab}
            onChange={(id) => setTab(id as RoomListTab)}
            prefix="rooms"
            label="Room lists"
          />
          <SearchBar
            value={query}
            onChange={setQuery}
            label="Search rooms"
            placeholder="Search rooms or hosts..."
            className="w-full lg:max-w-sm"
          />
        </div>
        <FilterChips
          label="Filter rooms by category"
          options={categoryOptions}
          value={category}
          onChange={setCategory}
        />
      </div>

      <section
        role="tabpanel"
        id={panelId("rooms", tab)}
        aria-labelledby={tabId("rooms", tab)}
        className="mt-8"
      >
        <p className="mb-5 text-sm text-ink-muted" role="status">
          {results.length} {results.length === 1 ? "room" : "rooms"}
          {filtering ? " match your filters" : " to explore"}
        </p>

        {results.length > 0 ? (
          <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {results.map(({ room }) => (
              <li key={room.id}>
                <RoomCard room={room} />
              </li>
            ))}
          </ul>
        ) : (
          <div className="glass flex flex-col items-center rounded-card px-6 py-14 text-center">
            <span className="flex size-14 items-center justify-center rounded-full border border-border-strong bg-ink/5 text-accent-text" aria-hidden="true">
              <SearchX className="size-6" />
            </span>
            <h2 className="font-display mt-5 text-2xl text-ink">No rooms match</h2>
            <p className="mt-2 max-w-sm text-sm leading-6 text-ink-muted">
              Try another word or category, or start a room of your own.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={reset}
                className="glass inline-flex h-11 items-center rounded-full px-6 text-sm font-semibold text-ink transition-colors hover:border-accent/60"
              >
                Clear filters
              </button>
              <CreateRoomButton size="md" />
            </div>
          </div>
        )}
      </section>

      <p className="mt-8 flex items-center gap-2 text-xs text-ink-faint">
        <Radio className="size-3.5" aria-hidden="true" />
        Listener counts are invented for the preview. Nobody is really listening.
      </p>
    </div>
  );
}
