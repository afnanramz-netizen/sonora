"use client";

import { Play, Shuffle } from "lucide-react";
import Link from "next/link";
import { Fragment } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageSkeleton } from "@/components/ui/skeleton";
import { CatalogMarkButton } from "@/features/library/components/catalog-mark-button";
import { AddToRoomButton } from "@/features/live-rooms/components/add-to-room-button";
import { shuffled } from "@/features/player/fetch-refs";
import { useSonoraPlayer } from "@/features/player/player-provider";
import { formatReleaseDate, totalLength } from "@/lib/library/catalog-list";
import type { AlbumDetail } from "@/lib/music/catalog/types";
import { MAX_UPCOMING } from "@/lib/music/player/queue";
import { MAX_SONGS_PER_ROOM_ADD } from "@/lib/rooms/add-songs";

import { useCatalogRead } from "../use-catalog-read";

import { AlbumTrackRow } from "./album-track-row";
import { CatalogArt } from "./catalog-art";
import { CatalogNotice } from "./catalog-notice";
import { SpotifyOpenLink } from "./spotify-open-link";

const TYPE_LABEL = { album: "Album", single: "Single or EP", compilation: "Compilation" } as const;

/**
 * An album page: cover, name, artists, release date, the song list with lengths,
 * Play / Shuffle (SONORA's own player), Save album, and the link back to Spotify.
 * Everything is read live from Spotify with the member's own connection; only the
 * album's id is ever saved, and only if the member chooses Save.
 */
export function AlbumView({ albumId }: { albumId: string }) {
  const { state, retry } = useCatalogRead<AlbumDetail>(`/api/v1/music/albums/${albumId}`);

  if (state.phase === "loading") return <PageSkeleton label="Opening the album" />;
  if (state.phase === "failed" || state.status !== "ok" || !state.data) {
    return (
      <CatalogNotice
        kind="album"
        status={state.phase === "failed" || state.status === "ok" ? null : state.status}
        message={state.message ?? "SONORA could not open this album. Try again."}
        connectHref={`/auth/spotify/start?next=/albums/${albumId}`}
        onRetry={retry}
      />
    );
  }
  return <AlbumContent detail={state.data} />;
}

function AlbumContent({ detail }: { detail: AlbumDetail }) {
  const { album, tracks, tracksComplete } = detail;
  const player = useSonoraPlayer();

  const released = formatReleaseDate(album.releaseDate);
  const length = tracksComplete ? totalLength(tracks.map((track) => track.durationMs)) : null;
  const artistNames = new Set((album.artistRefs ?? []).map((artist) => artist.name));
  const songCount = tracks.length;

  const roomRefs = tracks.slice(0, MAX_SONGS_PER_ROOM_ADD).map((track) => ({ provider: "spotify" as const, providerId: track.providerId }));

  function start(mode: "play" | "shuffle") {
    const refs = tracks.map((track) => ({ provider: "spotify" as const, providerId: track.providerId })).slice(0, MAX_UPCOMING + 1);
    if (refs.length === 0) return;
    player.playAll(mode === "shuffle" ? shuffled(refs) : refs, 0);
  }

  return (
    <div>
      <div className="flex flex-col gap-6 sm:flex-row sm:items-end">
        <CatalogArt url={album.artworkUrl} kind="album" large className="size-48 sm:size-56" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="accent">{album.albumType ? TYPE_LABEL[album.albumType] : "Album"}</Badge>
          </div>
          <h1 className="mt-3 font-display text-[clamp(2rem,4vw,3.25rem)] leading-[1.05] text-ink">{album.title}</h1>
          <p className="mt-3 text-base text-ink-muted">
            {(album.artistRefs ?? []).map((artist, index) => (
              <Fragment key={`${artist.id ?? artist.name}-${index}`}>
                {index > 0 ? ", " : null}
                {artist.id ? (
                  <Link href={`/artists/${artist.id}`} className="font-semibold text-ink hover:underline">
                    {artist.name}
                  </Link>
                ) : (
                  <span className="font-semibold text-ink">{artist.name}</span>
                )}
              </Fragment>
            ))}
            {[released, songCount > 0 ? `${album.totalTracks ?? songCount} ${(album.totalTracks ?? songCount) === 1 ? "song" : "songs"}` : null, length]
              .filter(Boolean)
              .map((part) => ` · ${part}`)}
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <Button size="sm" onClick={() => start("play")} disabled={songCount === 0}>
              <Play className="size-4 fill-current" aria-hidden="true" /> Play
            </Button>
            <Button variant="secondary" size="sm" onClick={() => start("shuffle")} disabled={songCount === 0}>
              <Shuffle className="size-4" aria-hidden="true" /> Shuffle
            </Button>
            <CatalogMarkButton kind="album" id={album.providerId} name={album.title} variant="labelled" />
            <AddToRoomButton
              refs={roomRefs}
              title={album.title}
              description={
                tracks.length > MAX_SONGS_PER_ROOM_ADD
                  ? `Adds the first ${MAX_SONGS_PER_ROOM_ADD} songs of ${album.title} to a Spotify room's queue.`
                  : `Adds ${tracks.length === 1 ? "the song" : `all ${tracks.length} songs`} of ${album.title} to a Spotify room's queue.`
              }
            />
            <SpotifyOpenLink kind="album" id={album.providerId} name={album.title} />
          </div>
        </div>
      </div>

      <section aria-labelledby="album-songs" className="mt-10">
        <h2 id="album-songs" className="font-display text-2xl text-ink">
          Songs
        </h2>
        {tracks.length === 0 ? (
          <p className="mt-4 text-sm leading-6 text-ink-muted">Spotify did not list any songs for this album. You can still open it on Spotify.</p>
        ) : (
          <ol className="mt-4 flex flex-col gap-2">
            {tracks.map((track, index) => (
              <AlbumTrackRow
                key={track.providerId}
                track={track}
                position={index + 1}
                // Credits only matter when they differ from the album's own artists (a feature, a compilation).
                showArtists={track.artists.some((name) => !artistNames.has(name)) || artistNames.size === 0}
              />
            ))}
          </ol>
        )}
        {!tracksComplete ? (
          <p className="mt-4 text-sm leading-6 text-ink-muted">This album has more songs than SONORA shows here. Open it on Spotify to see them all.</p>
        ) : null}
      </section>
    </div>
  );
}
