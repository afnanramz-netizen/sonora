"use client";

import { SearchX } from "lucide-react";
import { useMemo, useState } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { CoverArt } from "@/components/music/cover-art";
import { MusicCard } from "@/components/music/music-card";
import { PlaylistCard } from "@/components/music/playlist-card";
import { RoomCard } from "@/components/rooms/room-card";
import { useToast } from "@/components/providers/toast-provider";
import { Avatar } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterChips } from "@/components/ui/filter-chips";
import { SearchBar } from "@/components/ui/search-bar";
import { SectionHeading } from "@/components/ui/section-heading";
import { formatCount } from "@/lib/format";
import { artists } from "@/lib/mock-data/artists";
import { getUser, trackViews, userName } from "@/lib/mock-data/lookup";
import { albums, collections, genres, playlists } from "@/lib/mock-data/playlists";
import { rooms } from "@/lib/mock-data/rooms";
import { filterTracks, matchesQuery } from "@/lib/search/filter";

const genreOptions = ["All", ...genres.map((genre) => genre.name), "Synthwave"] as const;
const trending = [...trackViews].sort((a, b) => b.plays - a.plays);

/** Discover: featured collections, then search and genre narrow tracks, playlists, rooms and artists. */
export function DiscoverView({ initialQuery = "" }: { initialQuery?: string }) {
  const toast = useToast();
  const [query, setQuery] = useState(initialQuery);
  const [genre, setGenre] = useState<string>("All");
  const searching = query.trim() !== "" || genre !== "All";

  const tracks = useMemo(() => filterTracks(trending, query, genre), [query, genre]);
  const matchingPlaylists = useMemo(
    () =>
      playlists.filter(
        (playlist) =>
          genre === "All" && matchesQuery(query, [playlist.title, playlist.description, userName(playlist.ownerId)]),
      ),
    [query, genre],
  );
  const matchingRooms = useMemo(
    () =>
      rooms.filter(
        (room) =>
          room.live &&
          (genre === "All" || room.category === genre) &&
          matchesQuery(query, [room.name, room.description, room.category, userName(room.hostId)]),
      ),
    [query, genre],
  );
  const matchingArtists = useMemo(
    () =>
      artists.filter(
        (artist) =>
          (genre === "All" || artist.genre === genre) && matchesQuery(query, [artist.name, artist.genre]),
      ),
    [query, genre],
  );

  const nothing =
    tracks.length + matchingPlaylists.length + matchingRooms.length + matchingArtists.length === 0;

  return (
    <div>
      <PageHeader
        title="Discover"
        description="Fresh sounds, rooms and people worth a listen. The catalogue is demo content, with invented artists and no audio."
      />

      <div className="mt-8 space-y-4">
        <SearchBar
          value={query}
          onChange={setQuery}
          label="Search music, artists and rooms"
          className="max-w-2xl"
        />
        <FilterChips label="Filter by genre" options={genreOptions} value={genre} onChange={setGenre} />
      </div>

      {!searching ? (
        <section aria-labelledby="featured-heading" className="mt-10">
          <h2 id="featured-heading" className="sr-only">
            Featured collections
          </h2>
          <ul className="grid gap-5 md:grid-cols-3">
            {collections.map((collection) => (
              <li key={collection.id}>
                <button
                  type="button"
                  onClick={() =>
                    toast({
                      title: collection.title,
                      description: "Opening collections arrives with the music phase. Demo artwork only.",
                      tone: "info",
                    })
                  }
                  className="glass sheen group relative block aspect-[16/9] w-full overflow-hidden rounded-card p-1.5 text-left transition-[transform,border-color] duration-300 hover:-translate-y-1 hover:border-accent/60 md:aspect-[4/3] xl:aspect-[16/9]"
                >
                  <span className="relative block size-full overflow-hidden rounded-[0.95rem]">
                    <CoverArt spec={collection.cover} className="transition-transform duration-700 group-hover:scale-105" />
                    <span className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-transparent" />
                    <span className="absolute inset-x-5 bottom-4 text-white">
                      <span className="block text-xs font-semibold tracking-wide text-white/80 uppercase">
                        {collection.subtitle}
                      </span>
                      <span className="font-display mt-1 block text-3xl leading-tight">{collection.title}</span>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="mt-12 space-y-14">
        {nothing ? (
          <EmptyState
            icon={<SearchX className="size-6" />}
            title="Nothing found"
            description={`No demo music, rooms or artists match${query.trim() ? ` “${query.trim()}”` : ""}${genre !== "All" ? ` in ${genre}` : ""}. Try another word or genre.`}
            action={
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setGenre("All");
                }}
                className="glass inline-flex h-11 items-center rounded-full px-6 text-sm font-semibold text-ink transition-colors hover:border-accent/60"
              >
                Clear search
              </button>
            }
          />
        ) : null}

        {tracks.length > 0 ? (
          <section aria-labelledby="tracks-heading">
            <SectionHeading id="tracks-heading" title={searching ? "Music" : "Trending now"} />
            <ul className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
              {tracks.slice(0, searching ? 24 : 6).map((track) => (
                <li key={track.id}>
                  <MusicCard track={track} />
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {matchingRooms.length > 0 ? (
          <section aria-labelledby="rooms-heading">
            <SectionHeading id="rooms-heading" title="Live rooms" href="/rooms" linkLabel="All rooms" />
            <ul className="mt-5 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {matchingRooms.slice(0, 3).map((room) => (
                <li key={room.id}>
                  <RoomCard room={room} compact />
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {matchingPlaylists.length > 0 ? (
          <section aria-labelledby="playlists-heading">
            <SectionHeading id="playlists-heading" title="Playlists for you" />
            <ul className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
              {matchingPlaylists.map((playlist) => (
                <li key={playlist.id}>
                  <PlaylistCard
                    title={playlist.title}
                    subtitle={`${playlist.trackCount} tracks · ${getUser(playlist.ownerId)?.name ?? "SONORA"}`}
                    cover={playlist.cover}
                  />
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {!searching ? (
          <section aria-labelledby="albums-heading">
            <SectionHeading id="albums-heading" title="New releases" />
            <ul className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
              {albums.map((album) => (
                <li key={album.id}>
                  <PlaylistCard
                    title={album.title}
                    subtitle={`${artists.find((artist) => artist.id === album.artistId)?.name ?? "Artist"} · ${album.year}`}
                    cover={album.cover}
                  />
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {matchingArtists.length > 0 ? (
          <section aria-labelledby="artists-heading">
            <SectionHeading id="artists-heading" title="Artists" />
            <ul className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
              {matchingArtists.map((artist) => (
                <li key={artist.id} className="glass flex items-center gap-3 rounded-card p-3.5">
                  <Avatar name={artist.name} hue={artist.hue} size="lg" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-ink">{artist.name}</p>
                    <p className="truncate text-xs text-ink-muted">
                      {artist.genre} · {formatCount(artist.followers)} followers
                    </p>
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs text-ink-faint">Artists are fictional and made up for this preview.</p>
          </section>
        ) : null}
      </div>
    </div>
  );
}
