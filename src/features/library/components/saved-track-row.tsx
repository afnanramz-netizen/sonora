"use client";

import { ExternalLink, Music2 } from "lucide-react";
import type { ComponentPropsWithRef, ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { TrackPlayActions } from "@/features/player/components/track-actions";
import { AddToPlaylistButton } from "@/features/playlists/components/add-to-playlist-button";
import { ResultRow } from "@/features/music-search/components/result-row";
import type { LibraryProvider } from "@/lib/library/track-ref";
import type { ResolvedTrack } from "@/lib/music/library/types";
import { SOURCE_LABEL } from "@/lib/music/search/types";
import { cn } from "@/lib/utils/cn";

import { LikeButton } from "./like-button";

/** Where a saved song opens on its own service. Built from the id; nothing is stored. */
function openUrl(provider: LibraryProvider, id: string): string {
  return provider === "spotify" ? `https://open.spotify.com/track/${id}` : `https://www.youtube.com/watch?v=${id}`;
}

/**
 * One saved song. When its details were read it looks exactly like a search
 * result (same artwork rules, provider badge, link back). When they could not be
 * read it still appears, says why in a sentence, and can still be opened on its
 * provider or removed, because the id is all SONORA has.
 */
export function SavedTrackRow({
  entry,
  resolved,
  loading,
  note,
  leading,
  actions,
  rowProps,
  hideAddToPlaylist = false,
}: {
  entry: { provider: LibraryProvider; providerId: string; at: string };
  resolved: ResolvedTrack | undefined;
  loading: boolean;
  /** "Liked 3 days ago" / "Played today" */
  note: string;
  leading?: ReactNode;
  actions?: ReactNode;
  rowProps?: ComponentPropsWithRef<"li">;
  hideAddToPlaylist?: boolean;
}) {
  if (resolved?.status === "ok" && resolved.track) {
    return <ResultRow result={resolved.track} note={note} leading={leading} actions={actions} rowProps={rowProps} hideAddToPlaylist={hideAddToPlaylist} />;
  }

  const label = SOURCE_LABEL[entry.provider];
  const noun = entry.provider === "youtube" ? "video" : "song";
  const title = loading || !resolved ? `Loading ${label} ${noun}...` : `${label} ${noun}`;
  const reason = loading || !resolved ? null : resolved.status === "not_found" ? "No longer available" : "Details unavailable";

  return (
    <li
      {...rowProps}
      className={cn("glass flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card p-2.5 pr-3 sm:gap-x-4 sm:p-3", rowProps?.className)}
      aria-busy={loading || !resolved}
    >
      {leading}
      <div className="flex size-14 shrink-0 items-center justify-center rounded-control bg-ink/10 text-ink-faint sm:size-16" aria-hidden="true">
        <Music2 className="size-6" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-semibold text-ink">{title}</p>
        {reason ? <p className="mt-0.5 text-sm text-ink-muted">{resolved?.status === "not_found" ? resolved.message : reason}</p> : null}
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <Badge tone="accent" className="px-2.5 py-0.5">
            {label}
          </Badge>
          <span className="text-xs text-ink-faint">{note}</span>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1 max-sm:basis-full max-sm:justify-end sm:gap-1.5">
        {resolved?.status === "not_found" ? null : <TrackPlayActions track={entry} title={`${label} ${noun}`} />}
        <LikeButton track={entry} title={`${label} ${noun}`} />
        {hideAddToPlaylist ? null : <AddToPlaylistButton track={entry} title={`${label} ${noun}`} />}
        {actions}
        <a
          href={openUrl(entry.provider, entry.providerId)}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${entry.provider === "spotify" ? "Open in Spotify" : "Watch on YouTube"}: ${label} ${noun}`}
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-border-strong px-3 text-[13px] font-semibold text-ink transition-colors hover:border-accent/60 hover:bg-ink/8 sm:px-4"
        >
          <span>{entry.provider === "spotify" ? "Open in Spotify" : "Watch on YouTube"}</span>
          <ExternalLink className="size-4 max-sm:hidden" aria-hidden="true" />
        </a>
      </div>
    </li>
  );
}
