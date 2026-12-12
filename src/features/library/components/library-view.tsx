"use client";

import { Heart, Music2, Plus, SearchX } from "lucide-react";
import { useMemo, useState } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { PlaylistCard } from "@/components/music/playlist-card";
import { TrackRow } from "@/components/music/track-row";
import { usePlayer } from "@/components/providers/player-provider";
import { useToast } from "@/components/providers/toast-provider";
import { RoomCard } from "@/components/rooms/room-card";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SearchBar } from "@/components/ui/search-bar";
import { Tabs, panelId, tabId } from "@/components/ui/tabs";
import { formatCount } from "@/lib/format";
import { artists } from "@/lib/mock-data/artists";
import { getTrackView, getUser, trackViews } from "@/lib/mock-data/lookup";
import { albums, playlists } from "@/lib/mock-data/playlists";
import { rooms } from "@/lib/mock-data/rooms";
import { matchesQuery } from "@/lib/search/filter";
import { cn } from "@/lib/utils/cn";
import type { TrackView } from "@/lib/mock-data/lookup";

type LibraryTab = "playlists" | "liked" | "albums" | "artists" | "rooms" | "recent";

const SAVED_ROOM_IDS = ["chill-vibes", "dreamscape", "indie-collective", "focus-flow"];
const RECENT_IDS = ["t-lost-in-sound", "t-neon-nights", "t-cosmic-echoes", "t-ocean-hours", "t-glass-skyline", "t-arctic-pulse"];

/** Your library: playlists, liked songs, albums, artists, saved rooms and recent plays. */
export function LibraryView() {
  const toast = useToast();
  const { state } = usePlayer();
  const [tab, setTab] = useState<LibraryTab>("playlists");
  const [query, setQuery] = useState("");
  const [following, setFollowing] = useState<ReadonlySet<string>>(
    () => new Set(["a-sonora-collective", "a-glass-atlas", "a-luna-hayes"]),
  );

  const likedTracks = useMemo(
    () => state.liked.flatMap((id) => getTrackView(id) ?? []).filter((track) => matchesQuery(query, [track.title, track.artistName, track.genre])),
    [state.liked, query],
  );
  const recentTracks = useMemo(
    () =>
      RECENT_IDS.flatMap((id) => getTrackView(id) ?? []).filter((track: TrackView) =>
        matchesQuery(query, [track.title, track.artistName, track.genre]),
      ),
    [query],
  );
  const shownPlaylists = playlists.filter((p) => matchesQuery(query, [p.title, p.description]));
  const shownAlbums = albums.filter((a) =>
    matchesQuery(query, [a.title, artists.find((artist) => artist.id === a.artistId)?.name]),
  );
  const shownArtists = artists.filter((a) => matchesQuery(query, [a.name, a.genre]));
  const savedRooms = rooms.filter(
    (room) => SAVED_ROOM_IDS.includes(room.id) && matchesQuery(query, [room.name, room.category]),
  );

  const tabs = [
    { id: "playlists", label: "Playlists" },
    { id: "liked", label: `Liked songs (${state.liked.length})` },
    { id: "albums", label: "Albums" },
    { id: "artists", label: "Artists" },
    { id: "rooms", label: "Saved rooms" },
    { id: "recent", label: "Recently played" },
  ];

  function toggleFollow(id: string, name: string) {
    const isFollowing = following.has(id);
    setFollowing((current) => {
      const next = new Set(current);
      if (isFollowing) next.delete(id);
      else next.add(id);
      return next;
    });
    toast({ title: isFollowing ? `Unfollowed ${name}` : `Following ${name}`, description: "Demo only.", tone: "info" });
  }

  function empty(icon: React.ReactNode, title: string, description: string) {
    return <EmptyState icon={icon} title={title} description={description} />;
  }
  const noMatch = query.trim() !== "";

  const grid = "grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6";

  return (
    <div>
      <PageHeader
        title="Library"
        description="Everything you saved, in one place. This is sample content; nothing is stored on a server."
        actions={
          <Button
            variant="secondary"
            onClick={() =>
              toast({
                title: "New playlists arrive with the music phase",
                description: "For now you can like songs and follow artists.",
                tone: "info",
              })
            }
          >
            <Plus className="size-4" aria-hidden="true" /> New playlist
          </Button>
        }
      />

      <div className="mt-8 flex flex-col gap-4">
        <Tabs tabs={tabs} value={tab} onChange={(id) => setTab(id as LibraryTab)} prefix="library" label="Library sections" />
        <SearchBar
          value={query}
          onChange={setQuery}
          label="Search your library"
          placeholder="Search your library..."
          className="w-full max-w-sm"
        />
      </div>

      <section
        role="tabpanel"
        id={panelId("library", tab)}
        aria-labelledby={tabId("library", tab)}
        className="mt-8"
      >
        {tab === "playlists" ? (
          shownPlaylists.length > 0 ? (
            <ul className={grid}>
              {shownPlaylists.map((playlist) => (
                <li key={playlist.id}>
                  <PlaylistCard
                    title={playlist.title}
                    subtitle={`${playlist.trackCount} tracks · ${getUser(playlist.ownerId)?.name ?? "SONORA"}`}
                    cover={playlist.cover}
                  />
                </li>
              ))}
            </ul>
          ) : (
            empty(<SearchX className="size-6" />, "No playlists match", "Try a different word.")
          )
        ) : null}

        {tab === "liked" ? (
          likedTracks.length > 0 ? (
            <ul className="glass rounded-card p-2">
              {likedTracks.map((track, index) => (
                <TrackRow key={track.id} track={track} index={index + 1} />
              ))}
            </ul>
          ) : (
            empty(
              noMatch ? <SearchX className="size-6" /> : <Heart className="size-6" />,
              noMatch ? "No liked songs match" : "No liked songs yet",
              noMatch ? "Try a different word." : "Press the heart on any track in Discover or a room, and it lands here.",
            )
          )
        ) : null}

        {tab === "albums" ? (
          shownAlbums.length > 0 ? (
            <ul className={grid}>
              {shownAlbums.map((album) => (
                <li key={album.id}>
                  <PlaylistCard
                    title={album.title}
                    subtitle={`${artists.find((artist) => artist.id === album.artistId)?.name ?? "Artist"} · ${album.year}`}
                    cover={album.cover}
                  />
                </li>
              ))}
            </ul>
          ) : (
            empty(<SearchX className="size-6" />, "No albums match", "Try a different word.")
          )
        ) : null}

        {tab === "artists" ? (
          shownArtists.length > 0 ? (
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {shownArtists.map((artist) => {
                const isFollowing = following.has(artist.id);
                return (
                  <li key={artist.id} className="glass flex items-center gap-4 rounded-card p-4">
                    <Avatar name={artist.name} hue={artist.hue} size="lg" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-ink">{artist.name}</p>
                      <p className="truncate text-xs text-ink-muted">
                        {artist.genre} · {formatCount(artist.followers)} followers
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-pressed={isFollowing}
                      onClick={() => toggleFollow(artist.id, artist.name)}
                      className={cn(
                        "inline-flex h-10 shrink-0 items-center rounded-full border px-4 text-[13px] font-semibold transition-colors",
                        isFollowing
                          ? "border-accent/45 bg-accent/10 text-accent-text"
                          : "glass text-ink hover:border-accent/60",
                      )}
                    >
                      {isFollowing ? "Following" : "Follow"}
                      <span className="sr-only"> {artist.name}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            empty(<SearchX className="size-6" />, "No artists match", "Try a different word.")
          )
        ) : null}

        {tab === "rooms" ? (
          savedRooms.length > 0 ? (
            <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
              {savedRooms.map((room) => (
                <li key={room.id}>
                  <RoomCard room={room} compact />
                </li>
              ))}
            </ul>
          ) : (
            empty(<SearchX className="size-6" />, "No saved rooms match", "Try a different word.")
          )
        ) : null}

        {tab === "recent" ? (
          recentTracks.length > 0 ? (
            <ul className="glass rounded-card p-2">
              {recentTracks.map((track, index) => (
                <TrackRow key={track.id} track={track} index={index + 1} />
              ))}
            </ul>
          ) : (
            empty(<Music2 className="size-6" />, "Nothing played yet", "Tracks you play show up here.")
          )
        ) : null}
      </section>

      <p className="mt-8 text-xs text-ink-faint">{trackViews.length} sample tracks exist in this preview. No audio plays.</p>
    </div>
  );
}
