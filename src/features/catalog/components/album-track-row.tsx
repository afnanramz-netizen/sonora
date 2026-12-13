"use client";

import { LikeButton } from "@/features/library/components/like-button";
import { TrackPlayActions } from "@/features/player/components/track-actions";
import { AddToPlaylistButton } from "@/features/playlists/components/add-to-playlist-button";
import { Badge } from "@/components/ui/badge";
import { formatDuration } from "@/lib/format";
import type { TrackResult } from "@/lib/music/search/types";

/**
 * One song of an album: its place, title, length and the same buttons every
 * song has (play and queue, heart, add to a playlist). Only the song's Spotify id
 * is ever saved; the title and length are read live.
 */
export function AlbumTrackRow({ track, position, showArtists }: { track: TrackResult; position: number; showArtists: boolean }) {
  const ref = { provider: "spotify" as const, providerId: track.providerId };
  const duration = track.durationMs ? formatDuration(track.durationMs / 1000) : null;

  return (
    <li className="glass flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card p-2.5 pr-3 sm:gap-x-4">
      <span className="w-7 shrink-0 text-right text-sm tabular-nums text-ink-faint" aria-hidden="true">
        {position}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-semibold text-ink">
          <span className="sr-only">{`${position}. `}</span>
          {track.title}
        </p>
        {showArtists && track.artists.length > 0 ? <p className="mt-0.5 truncate text-sm text-ink-muted">{track.artists.join(", ")}</p> : null}
        {track.explicit ? (
          <Badge tone="neutral" className="mt-1.5 px-2.5 py-0.5">
            Explicit
          </Badge>
        ) : null}
      </div>
      {duration ? <span className="hidden shrink-0 text-sm tabular-nums text-ink-muted sm:block">{duration}</span> : null}
      <div className="flex shrink-0 flex-wrap items-center gap-1 max-sm:basis-full max-sm:justify-end sm:gap-1.5">
        <TrackPlayActions track={ref} title={track.title} />
        <LikeButton track={ref} title={track.title} />
        <AddToPlaylistButton track={ref} title={track.title} />
      </div>
    </li>
  );
}
