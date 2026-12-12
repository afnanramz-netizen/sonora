"use client";

import { SearchX } from "lucide-react";
import { useMemo, useState } from "react";

import { ChromeRibbon } from "@/components/decor/chrome-ribbon";
import { PageHeader } from "@/components/layout/page-header";
import { MusicCard } from "@/components/music/music-card";
import { CreateRoomButton } from "@/components/rooms/create-room-button";
import { RoomCard } from "@/components/rooms/room-card";
import { FriendRow } from "@/components/social/friend-row";
import { Avatar } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/empty-state";
import { GlassCard } from "@/components/ui/glass-card";
import { SearchBar } from "@/components/ui/search-bar";
import { SectionHeading } from "@/components/ui/section-heading";
import { formatRelativeMinutes } from "@/lib/format";
import { friends } from "@/lib/mock-data/friends";
import { getUser, trackViews, userName } from "@/lib/mock-data/lookup";
import { recentActivity } from "@/lib/mock-data/notifications";
import { rooms } from "@/lib/mock-data/rooms";
import { filterTracks, matchesQuery } from "@/lib/search/filter";

import { Greeting } from "./greeting";

const trendingPool = [...trackViews].sort((a, b) => b.plays - a.plays);
const onlineFriends = friends.filter((friend) => friend.status === "online");

/** The signed-in home: search, trending music, recommended rooms, friends and activity. */
export function DashboardView() {
  const [query, setQuery] = useState("");
  const searching = query.trim().length > 0;

  const tracks = useMemo(
    () => (searching ? filterTracks(trendingPool, query).slice(0, 8) : trendingPool.slice(0, 4)),
    [query, searching],
  );

  const recommended = useMemo(() => {
    const found = rooms.filter(
      (room) =>
        room.live && matchesQuery(query, [room.name, room.description, room.category, userName(room.hostId)]),
    );
    return searching ? found : found.slice(0, 4);
  }, [query, searching]);

  return (
    <div className="relative">
      <ChromeRibbon
        variant="swirl"
        className="absolute -top-24 -right-16 -z-10 hidden h-[30rem] w-[30rem] opacity-60 lg:block"
      />

      <PageHeader
        title={<Greeting />}
        description="Let's find something amazing to listen to together."
        actions={<CreateRoomButton size="md" />}
      />

      <SearchBar
        value={query}
        onChange={setQuery}
        label="Search music, artists and rooms"
        className="mt-8 max-w-2xl"
      />

      <div className="mt-10 grid gap-10 xl:grid-cols-[minmax(0,1fr)_20.5rem]">
        <div className="min-w-0 space-y-12">
          <section aria-labelledby="trending-heading">
            <SectionHeading id="trending-heading" title="Trending music" href="/discover" />
            {tracks.length > 0 ? (
              <ul className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
                {tracks.map((track) => (
                  <li key={track.id}>
                    <MusicCard track={track} />
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                className="mt-5"
                icon={<SearchX className="size-6" />}
                title="No tracks match"
                description={`Nothing in the demo catalogue matches “${query.trim()}”. Try an artist or a mood.`}
              />
            )}
            <p className="mt-4 text-xs text-ink-faint" role="status">
              {searching ? `${tracks.length} matching ${tracks.length === 1 ? "track" : "tracks"}` : "Demo catalogue. No audio plays in this preview."}
            </p>
          </section>

          <section aria-labelledby="recommended-heading">
            <SectionHeading id="recommended-heading" title="Recommended rooms" href="/rooms" />
            {recommended.length > 0 ? (
              <ul className="mt-5 grid gap-5 md:grid-cols-2 2xl:grid-cols-3">
                {recommended.map((room) => (
                  <li key={room.id}>
                    <RoomCard room={room} compact />
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                className="mt-5"
                icon={<SearchX className="size-6" />}
                title="No rooms match"
                description="Try a different word, or create a room of your own."
                action={<CreateRoomButton size="md" />}
              />
            )}
          </section>
        </div>

        <aside className="min-w-0 space-y-8" aria-label="Friends and activity">
          <GlassCard as="section" aria-labelledby="online-heading" padded>
            <SectionHeading id="online-heading" title="Friends online" href="/friends" linkLabel="All" />
            <ul className="mt-4 -mx-2 space-y-0.5">
              {onlineFriends.slice(0, 5).map((friend) => (
                <FriendRow key={friend.id} friend={friend} />
              ))}
            </ul>
          </GlassCard>

          <GlassCard as="section" aria-labelledby="activity-heading" padded>
            <h2 id="activity-heading" className="text-lg font-bold text-ink">
              Recent activity
            </h2>
            <ul className="mt-4 space-y-4">
              {recentActivity.map((item) => {
                const user = getUser(item.userId);
                return (
                  <li key={item.id} className="flex items-start gap-3">
                    {user ? <Avatar name={user.name} hue={user.hue} size="sm" /> : null}
                    <p className="min-w-0 text-sm leading-5 text-ink-muted">
                      <span className="font-bold text-ink">{user?.name.split(" ")[0]}</span>{" "}
                      {item.text}
                      <span className="block text-xs text-ink-faint">
                        {formatRelativeMinutes(item.minutesAgo)}
                      </span>
                    </p>
                  </li>
                );
              })}
            </ul>
          </GlassCard>
        </aside>
      </div>
    </div>
  );
}
