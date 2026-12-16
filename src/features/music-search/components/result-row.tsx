"use client";

import { ExternalLink, Music2, User } from "lucide-react";
import Link from "next/link";
import type { ComponentPropsWithRef, ReactNode } from "react";

import { ArtworkImage } from "@/components/music/artwork-image";
import { Badge } from "@/components/ui/badge";
import { CatalogMarkButton } from "@/features/library/components/catalog-mark-button";
import { LikeButton } from "@/features/library/components/like-button";
import { TrackPlayActions } from "@/features/player/components/track-actions";
import { AddToPlaylistButton } from "@/features/playlists/components/add-to-playlist-button";
import { formatDuration } from "@/lib/format";
import { isLibraryProvider } from "@/lib/library/track-ref";
import { SOURCE_LABEL, type MusicResult } from "@/lib/music/search/types";
import { cn } from "@/lib/utils/cn";

/** The words on the link that opens the result on its own provider. */
export function openLabel(result: MusicResult): string {
  if (result.provider === "spotify") return "Open in Spotify";
  if (result.provider === "youtube") return result.kind === "playlist" ? "Open on YouTube" : "Watch on YouTube";
  return "Open";
}

/** Second line under the title, built only from what the provider told us. */
export function detailLine(result: MusicResult): string | null {
  switch (result.kind) {
    case "track":
      return [result.artists.join(", "), result.album].filter(Boolean).join(" · ") || null;
    case "album": {
      const year = result.releaseDate?.slice(0, 4);
      return [result.artists.join(", "), year].filter(Boolean).join(" · ") || null;
    }
    case "artist":
      return result.genres.length > 0 ? result.genres.slice(0, 3).join(", ") : null;
    case "playlist":
      return result.ownerName ? `By ${result.ownerName}` : null;
  }
}

/**
 * One search result. Artwork is the provider's own image, shown as it was
 * given (not cropped or recoloured), every result names its provider and links
 * back to it. Songs have a Play button (SONORA's own player, with a queue menu), a
 * heart (Liked Songs, saved as the provider's id only) and add-to-playlist. Spotify
 * albums and artists open their own SONORA page and can be saved or followed. A video
 * its owner does not allow outside YouTube has no Play button: it only opens on
 * YouTube, so no button ever promises playback it cannot give.
 */
export function ResultRow({
  result,
  onOpen,
  note,
  leading,
  actions,
  rowProps,
  hideAddToPlaylist = false,
}: {
  result: MusicResult;
  onOpen?: () => void;
  note?: string;
  /** Something before the artwork, such as a playlist's drag handle. */
  leading?: ReactNode;
  /** Extra buttons after the heart, such as "remove from playlist". */
  actions?: ReactNode;
  /** Passed to the row itself (a ref, data attributes, extra classes) by lists that need to find it. */
  rowProps?: ComponentPropsWithRef<"li">;
  hideAddToPlaylist?: boolean;
}) {
  const meta = result.providerMeta;
  const duration = result.kind === "track" && result.durationMs ? formatDuration(result.durationMs / 1000) : null;
  const detail = detailLine(result);
  const FallbackIcon = result.kind === "artist" ? User : Music2;

  return (
    <li {...rowProps} className={cn("glass flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card p-2.5 pr-3 sm:gap-x-4 sm:p-3", rowProps?.className)}>
      {leading}
      <div
        className={cn(
          "relative size-14 shrink-0 overflow-hidden bg-ink/10 sm:size-16",
          result.kind === "artist" ? "rounded-full" : "rounded-control",
        )}
      >
        {result.artworkUrl ? (
          // The provider's own image URL, unaltered; if it no longer works, the icon stands in.
          <ArtworkImage
            key={result.artworkUrl}
            src={result.artworkUrl}
            sizes="64px"
            fallback={
              <span className="flex size-full items-center justify-center text-ink-faint" aria-hidden="true">
                <FallbackIcon className="size-6" />
              </span>
            }
          />
        ) : (
          <span className="flex size-full items-center justify-center text-ink-faint" aria-hidden="true">
            <FallbackIcon className="size-6" />
          </span>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-semibold text-ink">{result.title}</p>
        {detail ? <p className="mt-0.5 truncate text-sm text-ink-muted">{detail}</p> : null}
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <Badge tone="accent" className="px-2.5 py-0.5">
            {SOURCE_LABEL[result.provider]}
          </Badge>
          {result.kind === "track" && result.explicit ? <Badge tone="neutral" className="px-2.5 py-0.5">Explicit</Badge> : null}
          {result.kind === "track" && result.playback === "external_only" ? (
            <Badge tone="pending" className="px-2.5 py-0.5">Opens on YouTube only</Badge>
          ) : null}
          {meta.provider === "youtube" && meta.topicChannel ? (
            <Badge tone="neutral" className="px-2.5 py-0.5">Auto-generated by YouTube</Badge>
          ) : null}
          {note ? <span className="text-xs text-ink-faint">{note}</span> : null}
        </div>
      </div>

      {duration ? <span className="hidden shrink-0 text-sm tabular-nums text-ink-muted sm:block">{duration}</span> : null}

      {/* Every button of the row: on a phone they sit in a line under the song, so none is squeezed out. */}
      <div className="flex shrink-0 flex-wrap items-center gap-1 max-sm:basis-full max-sm:justify-end sm:gap-1.5">
        {result.kind === "track" && isLibraryProvider(result.provider) ? (
          <>
            {result.playback === "external_only" ? null : <TrackPlayActions track={{ provider: result.provider, providerId: result.providerId }} title={result.title} />}
            <LikeButton track={{ provider: result.provider, providerId: result.providerId }} title={result.title} />
            {hideAddToPlaylist ? null : <AddToPlaylistButton track={{ provider: result.provider, providerId: result.providerId }} title={result.title} />}
          </>
        ) : null}
        {/* Spotify albums and artists have their own pages in SONORA, and can be saved or followed (only the id is kept). */}
        {(result.kind === "album" || result.kind === "artist") && result.provider === "spotify" ? (
          <>
            <CatalogMarkButton kind={result.kind} id={result.providerId} name={result.title} />
            <Link
              href={`/${result.kind === "album" ? "albums" : "artists"}/${result.providerId}`}
              aria-label={`View the ${result.kind} ${result.title}`}
              className="inline-flex h-10 shrink-0 items-center rounded-full border border-border-strong px-3 text-[13px] font-semibold text-ink transition-colors hover:border-accent/60 hover:bg-ink/8 sm:px-4"
            >
              {result.kind === "album" ? "View album" : "View artist"}
            </Link>
          </>
        ) : null}
        {actions}

        {result.externalUrl ? (
          <a
            href={result.externalUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onOpen}
            aria-label={`${openLabel(result)}: ${result.title}`}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-border-strong px-3 text-[13px] font-semibold text-ink transition-colors hover:border-accent/60 hover:bg-ink/8 sm:px-4"
          >
            <span>{openLabel(result)}</span>
            <ExternalLink className="size-4 max-sm:hidden" aria-hidden="true" />
          </a>
        ) : null}
      </div>
    </li>
  );
}

export function ResultRowSkeleton() {
  return (
    <li aria-hidden="true" className="glass flex items-center gap-4 rounded-card p-3">
      <div className="size-14 shrink-0 animate-pulse rounded-control bg-ink/10 sm:size-16" />
      <div className="flex-1 space-y-2">
        <div className="h-4 w-2/3 animate-pulse rounded bg-ink/10" />
        <div className="h-3 w-1/3 animate-pulse rounded bg-ink/10" />
      </div>
    </li>
  );
}
