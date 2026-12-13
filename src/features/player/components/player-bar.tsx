"use client";

import { ListMusic, Volume1, Volume2, VolumeX, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { IconButton } from "@/components/ui/icon-button";
import { Slider } from "@/components/ui/slider";
import { LikeButton } from "@/features/library/components/like-button";
import { AddToPlaylistButton } from "@/features/playlists/components/add-to-playlist-button";
import { cn } from "@/lib/utils/cn";

import { entryView } from "../entry-view";
import { usePlayerProgress, useSonoraPlayer } from "../player-provider";

import { PlayerArt } from "./player-art";
import { ProviderLink } from "./provider-link";
import { SeekSlider } from "./seek-slider";
import { Transport } from "./transport";

/**
 * The player along the bottom of every signed-in page: a full bar on a computer
 * and a compact mini-player on a phone (tap it to open the full player). It is
 * hidden on a listening-room page, which has its own player.
 */
export function PlayerBar({ onOpenQueue }: { onOpenQueue: () => void }) {
  const player = useSonoraPlayer();
  const progress = usePlayerProgress();
  const pathname = usePathname();
  const { current } = player;
  if (!current || player.suspended) return null;

  const view = entryView(current, player.detailsFor(current));
  const durationSec = progress.durationSec > 0 ? progress.durationSec : (view.durationMs ?? 0) / 1000;
  const VolumeIcon = player.muted || player.volume === 0 ? VolumeX : player.volume < 0.5 ? Volume1 : Volume2;
  const fraction = durationSec > 0 ? Math.min(100, (progress.positionSec / durationSec) * 100) : 0;
  const failed = player.status === "error" ? player.error : null;
  const needsSpotify = failed?.kind === "spotify_not_connected" || failed?.kind === "spotify_auth";
  const statusLine = failed?.message ?? view.note ?? view.subtitle;

  return (
    <section aria-label="Music player" className="glass-strong fixed inset-x-3 bottom-[4.9rem] z-30 rounded-[1.4rem] lg:inset-x-auto lg:right-8 lg:bottom-5 lg:left-[18.5rem] lg:rounded-full">
      {/* Thin progress line for the compact (phone) layout */}
      <div className="absolute inset-x-5 top-0 h-0.5 overflow-hidden rounded-full bg-ink/10 md:hidden" aria-hidden="true">
        <div className="h-full bg-[image:var(--btn-bg)] transition-[width] duration-500 ease-linear" style={{ width: `${fraction}%` }} />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5 md:grid-cols-[minmax(0,1fr)_minmax(16rem,1.5fr)_auto] md:gap-5 md:px-5 lg:pl-4">
        {/* The song */}
        <div className="flex min-w-0 items-center gap-3">
          <button type="button" onClick={onOpenQueue} aria-label="Open the full player and queue" className="flex min-w-0 flex-1 items-center gap-3 rounded-[0.8rem] text-left">
            <PlayerArt url={view.artworkUrl} className="size-12" />
            <span className="min-w-0">
              <span className="block truncate text-sm font-bold text-ink" title={view.title}>
                {view.title}
              </span>
              <span className={cn("block truncate text-xs", failed ? "text-danger" : "text-ink-muted")} title={statusLine ?? undefined}>
                {player.status === "loading" ? "Loading..." : (statusLine ?? " ")}
              </span>
            </span>
          </button>
          <div className="hidden shrink-0 items-center xl:flex">
            <LikeButton track={current} title={view.title} />
            <AddToPlaylistButton track={current} title={view.title} />
          </div>
        </div>

        {/* Controls and progress */}
        <div className="flex flex-col items-center md:gap-0.5">
          <Transport className="[&>:first-child]:max-md:hidden [&>:last-child]:max-md:hidden" />
          <div className="hidden w-full md:block">
            <SeekSlider positionSec={progress.positionSec} durationSec={durationSec} onSeek={player.seek} />
          </div>
        </div>

        {/* Queue, volume, link back, close */}
        <div className="hidden items-center justify-end gap-1 md:flex">
          {needsSpotify ? (
            <Link
              href={`/auth/spotify/start?next=${encodeURIComponent(pathname)}`}
              className="mr-1 inline-flex h-9 items-center rounded-full border border-border-strong px-3 text-[13px] font-semibold text-ink hover:border-accent/60 hover:bg-ink/8"
            >
              Connect Spotify
            </Link>
          ) : (
            <ProviderLink provider={current.provider} providerId={current.providerId} title={view.title} compact className="mr-1 shrink-0" />
          )}
          <IconButton label={player.muted ? "Unmute" : "Mute"} size="sm" onClick={player.toggleMute}>
            <VolumeIcon className="size-[18px]" aria-hidden="true" />
          </IconButton>
          <div className="hidden w-24 xl:block">
            <Slider label="Volume" value={Math.round((player.muted ? 0 : player.volume) * 100)} onChange={(value) => player.setVolume(value / 100)} valueText={`${Math.round((player.muted ? 0 : player.volume) * 100)} percent`} />
          </div>
          <IconButton label={`Open the queue (${player.upcoming.length} up next)`} size="sm" onClick={onOpenQueue}>
            <ListMusic className="size-[18px]" aria-hidden="true" />
          </IconButton>
          <IconButton label="Close the player" size="sm" onClick={player.close}>
            <X className="size-[18px]" aria-hidden="true" />
          </IconButton>
        </div>
      </div>

      {/* Spotify wants its logo and a link wherever its songs are shown, also on a phone */}
      {current.provider === "spotify" ? (
        <div className="flex items-center justify-between gap-3 px-4 pb-2.5 md:hidden">
          {needsSpotify ? (
            <Link href={`/auth/spotify/start?next=${encodeURIComponent(pathname)}`} className="text-[13px] font-semibold text-accent-text underline underline-offset-2">
              Connect Spotify
            </Link>
          ) : (
            <ProviderLink provider="spotify" providerId={current.providerId} title={view.title} />
          )}
          <IconButton label="Close the player" size="sm" onClick={player.close}>
            <X className="size-[18px]" aria-hidden="true" />
          </IconButton>
        </div>
      ) : null}
    </section>
  );
}
