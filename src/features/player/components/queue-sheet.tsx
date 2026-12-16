"use client";

import { ArrowDown, ArrowUp, ListMusic, Play, Trash2, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { LikeButton } from "@/features/library/components/like-button";
import { AddToPlaylistButton } from "@/features/playlists/components/add-to-playlist-button";
import { playerCapabilities } from "@/lib/music/player/capabilities";
import type { QueueEntry } from "@/lib/music/player/queue";
import { cn } from "@/lib/utils/cn";

import { entryView } from "../entry-view";
import { usePlayerProgress, useSonoraPlayer } from "../player-provider";

import { PlayerArt } from "./player-art";
import { ProviderLink } from "./provider-link";
import { SeekSlider } from "./seek-slider";
import { Transport } from "./transport";

/**
 * The full player and the queue. On a phone it fills the screen; on a computer
 * it is a panel beside the page, so it never covers the bar below it. It is
 * deliberately not a modal dialog: a modal's backdrop would sit in front of
 * YouTube's player, which YouTube does not allow. When a YouTube video is
 * playing, the video window moves into the space this panel leaves for it.
 */
export function QueueSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const player = useSonoraPlayer();
  const progress = usePlayerProgress();
  const pathname = usePathname();
  const closeRef = useRef<HTMLButtonElement>(null);
  const [announcement, setAnnouncement] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const { current } = player;

  useEffect(() => {
    if (!open) return;
    // Remember what had the focus (the button that opened the panel), and hand the focus back when the panel closes:
    // otherwise a keyboard or screen-reader user is dropped at the top of the page.
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (opener?.isConnected) opener.focus();
    };
  }, [open, onClose]);

  if (!open || !current || player.suspended) return null;

  const view = entryView(current, player.detailsFor(current));
  const durationSec = progress.durationSec > 0 ? progress.durationSec : (view.durationMs ?? 0) / 1000;
  const failed = player.status === "error" ? player.error : null;
  const needsSpotify = failed?.kind === "spotify_not_connected" || failed?.kind === "spotify_auth";
  const isVideo = current.provider === "youtube";
  const entries = player.queue.entries;
  const upcomingStart = player.queue.index + 1;

  function moveBy(entry: QueueEntry, from: number, delta: -1 | 1) {
    const to = from + delta;
    player.move(entry.key, to);
    const name = entryView(entry, player.detailsFor(entry)).title;
    setAnnouncement(`Moved ${name} to place ${to - upcomingStart + 1} of ${entries.length - upcomingStart}.`);
  }

  return (
    <aside
      aria-label="Now playing and queue"
      className="fixed inset-0 z-50 flex flex-col bg-canvas lg:inset-auto lg:top-[5rem] lg:right-5 lg:bottom-[7.6rem] lg:w-[26rem] lg:rounded-card lg:border lg:border-border-strong lg:shadow-2xl"
    >
      <div className="flex h-[3.25rem] shrink-0 items-center justify-between gap-2 px-4 pt-[env(safe-area-inset-top)] lg:pt-0">
        <h2 className="font-display text-lg text-ink">Now playing</h2>
        <IconButton ref={closeRef as never} label="Close the player panel" size="sm" onClick={onClose}>
          <X className="size-5" aria-hidden="true" />
        </IconButton>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
        {/* Now playing */}
        <div className="flex flex-col items-center gap-4 pt-1 text-center lg:items-stretch lg:text-left">
          {isVideo ? (
            // Room for YouTube's own player, which floats here (see VideoDock).
            player.videoVisible ? <div aria-hidden="true" className="mt-8 aspect-video min-h-[200px] w-full" /> : null
          ) : (
            <PlayerArt url={view.artworkUrl} className="size-[min(68vw,16rem)] lg:size-[14rem] lg:self-center" />
          )}
          <div className="w-full min-w-0">
            <p className="text-lg font-bold text-ink">{view.title}</p>
            {view.subtitle ? <p className="mt-0.5 text-sm text-ink-muted">{view.subtitle}</p> : null}
            {view.album ? <p className="mt-0.5 text-sm text-ink-faint">{view.album}</p> : null}
            {failed ? <p className="mt-2 text-sm text-danger">{failed.message}</p> : view.note ? <p className="mt-2 text-sm text-ink-muted">{view.note}</p> : null}
            <div className="mt-3 flex flex-wrap items-center justify-center gap-3 lg:justify-start">
              <Badge tone="accent" className="px-2.5 py-0.5">
                {playerCapabilities(current.provider).label}
              </Badge>
              {needsSpotify ? (
                <Link href={`/auth/spotify/start?next=${encodeURIComponent(pathname)}`} className="text-[13px] font-semibold text-accent-text underline underline-offset-2">
                  Connect Spotify
                </Link>
              ) : (
                <ProviderLink provider={current.provider} providerId={current.providerId} title={view.title} />
              )}
            </div>
          </div>
          <SeekSlider positionSec={progress.positionSec} durationSec={durationSec} onSeek={player.seek} className="max-w-md" />
          <Transport />
          <div className="flex flex-wrap items-center justify-center gap-1 lg:justify-start">
            <LikeButton track={current} title={view.title} />
            <AddToPlaylistButton track={current} title={view.title} />
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                player.close();
                onClose();
              }}
            >
              <X className="size-4" aria-hidden="true" /> Stop and close the player
            </Button>
          </div>
        </div>

        {/* Up next */}
        <section aria-label="Up next" className="mt-6">
          <div className="flex items-center justify-between gap-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
              <ListMusic className="size-4" aria-hidden="true" /> Up next
              <span className="font-normal text-ink-muted">{player.upcoming.length === 0 ? "" : `${player.upcoming.length} ${player.upcoming.length === 1 ? "song" : "songs"}`}</span>
            </h3>
            {player.upcoming.length > 0 ? (
              confirmClear ? (
                <span className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      player.clearUpcoming();
                      setConfirmClear(false);
                    }}
                    className="font-semibold text-danger underline underline-offset-2"
                  >
                    Yes, clear
                  </button>
                  <button type="button" onClick={() => setConfirmClear(false)} className="font-semibold text-ink-muted underline underline-offset-2">
                    Keep
                  </button>
                </span>
              ) : (
                <Button variant="ghost" size="sm" onClick={() => setConfirmClear(true)}>
                  <Trash2 className="size-4" aria-hidden="true" /> Clear queue
                </Button>
              )
            ) : null}
          </div>
          {player.upcoming.length === 0 ? (
            <p className="mt-3 rounded-card border border-border p-4 text-sm text-ink-muted">
              Nothing is waiting. Use “Add to queue” or “Play next” on any Spotify or YouTube song, or press Play on a playlist.
            </p>
          ) : (
            <ol className="mt-3 space-y-2">
              {entries.slice(upcomingStart).map((entry, offset) => (
                <QueueRow
                  key={entry.key}
                  entry={entry}
                  position={offset + 1}
                  isFirst={offset === 0}
                  isLast={offset === entries.length - upcomingStart - 1}
                  onUp={() => moveBy(entry, upcomingStart + offset, -1)}
                  onDown={() => moveBy(entry, upcomingStart + offset, 1)}
                  onPlay={() => player.jump(upcomingStart + offset)}
                  onRemove={() => player.remove(entry.key)}
                />
              ))}
            </ol>
          )}
          <p className="sr-only" role="status" aria-live="polite">
            {announcement}
          </p>
        </section>

        {/* Earlier */}
        {player.history.length > 0 ? (
          <details className="mt-6">
            <summary className="cursor-pointer text-sm font-semibold text-ink-muted">Played earlier ({player.history.length})</summary>
            <ol className="mt-3 space-y-2">
              {player.history.map((entry, index) => (
                <QueueRow key={entry.key} entry={entry} position={index + 1} onPlay={() => player.jump(index)} />
              ))}
            </ol>
          </details>
        ) : null}
      </div>
    </aside>
  );
}

function QueueRow({
  entry,
  position,
  isFirst,
  isLast,
  onUp,
  onDown,
  onPlay,
  onRemove,
}: {
  entry: QueueEntry;
  position: number;
  isFirst?: boolean;
  isLast?: boolean;
  onUp?: () => void;
  onDown?: () => void;
  onPlay: () => void;
  onRemove?: () => void;
}) {
  const player = useSonoraPlayer();
  const { ensureDetails } = player;
  const ref = { provider: entry.provider, providerId: entry.providerId };
  useEffect(() => {
    ensureDetails([{ provider: entry.provider, providerId: entry.providerId }]);
  }, [ensureDetails, entry.provider, entry.providerId]);
  const view = entryView(ref, player.detailsFor(ref));

  return (
    <li className="glass flex items-center gap-2.5 rounded-card p-2">
      <PlayerArt url={view.artworkUrl} className="size-11" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-ink" title={view.title}>
          {view.title}
        </p>
        <p className={cn("truncate text-xs", view.note ? "text-ink-faint" : "text-ink-muted")} title={view.note ?? view.subtitle ?? undefined}>
          {view.note ?? view.subtitle ?? playerCapabilities(entry.provider).label}
        </p>
      </div>
      <div className="flex shrink-0 items-center">
        <IconButton label={`Play ${view.title} now (place ${position})`} size="sm" onClick={onPlay}>
          <Play className="size-4 fill-current" aria-hidden="true" />
        </IconButton>
        {onUp ? (
          <IconButton label={`Move ${view.title} up`} size="sm" onClick={onUp} disabled={isFirst}>
            <ArrowUp className="size-4" aria-hidden="true" />
          </IconButton>
        ) : null}
        {onDown ? (
          <IconButton label={`Move ${view.title} down`} size="sm" onClick={onDown} disabled={isLast}>
            <ArrowDown className="size-4" aria-hidden="true" />
          </IconButton>
        ) : null}
        {onRemove ? (
          <IconButton label={`Remove ${view.title} from the queue`} size="sm" onClick={onRemove}>
            <X className="size-4" aria-hidden="true" />
          </IconButton>
        ) : null}
      </div>
    </li>
  );
}
