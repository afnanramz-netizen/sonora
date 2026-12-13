"use client";

import {
  Heart,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";
import { usePathname } from "next/navigation";

import { usePlayer } from "@/components/providers/player-provider";
import { useSonoraPlayer } from "@/features/player/player-provider";
import { Badge } from "@/components/ui/badge";
import { IconButton } from "@/components/ui/icon-button";
import { Slider } from "@/components/ui/slider";
import { formatDuration } from "@/lib/format";
import { getTrackView } from "@/lib/mock-data/lookup";
import { cn } from "@/lib/utils/cn";

import { CoverArt } from "./cover-art";

/**
 * The DEMO player bar, for the invented demo songs on the sample pages. It only
 * appears after a demo song has been pressed, and never while a real song is queued
 * (SONORA's real player, in features/player, takes the same place). Nothing is
 * audible: it only moves a progress counter, and says so. It hides itself inside
 * a room, where the room has its own larger player.
 */
export function MusicPlayer() {
  const pathname = usePathname();
  const { state, trackId, durationSec, dispatch, touched } = usePlayer();
  const real = useSonoraPlayer();
  const track = trackId ? getTrackView(trackId) : undefined;

  // SONORA's real player takes over as soon as a real song is queued; until a demo song is pressed, no demo bar at all.
  if (pathname.startsWith("/rooms/") || !track || !touched || real.current) return null;

  const liked = state.liked.includes(track.id);
  const VolumeIcon = state.muted || state.volume === 0 ? VolumeX : state.volume < 0.5 ? Volume1 : Volume2;
  const progress = durationSec > 0 ? (state.positionSec / durationSec) * 100 : 0;

  return (
    <section
      aria-label="Music player (demo)"
      className="glass-strong fixed inset-x-3 bottom-[4.9rem] z-30 rounded-[1.4rem] lg:inset-x-auto lg:right-8 lg:bottom-5 lg:left-[18.5rem] lg:rounded-full"
    >
      {/* Thin progress line for the compact (phone) layout */}
      <div className="absolute inset-x-5 top-0 h-0.5 overflow-hidden rounded-full bg-ink/10 md:hidden" aria-hidden="true">
        <div className="h-full bg-[image:var(--btn-bg)] transition-[width] duration-1000 ease-linear" style={{ width: `${progress}%` }} />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5 md:grid-cols-[minmax(0,1fr)_minmax(20rem,1.6fr)_minmax(0,1fr)] md:gap-6 md:px-5 lg:pl-4">
        {/* Track */}
        <div className="flex min-w-0 items-center gap-3">
          <div className="size-12 shrink-0 overflow-hidden rounded-[0.8rem]">
            <CoverArt spec={track.cover} label={`Cover art of ${track.title}`} />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-ink">{track.title}</p>
            <p className="truncate text-xs text-ink-muted">{track.artistName}</p>
          </div>
          <button
            type="button"
            onClick={() => dispatch({ type: "toggleLike", trackId: track.id })}
            aria-label={liked ? "Remove from liked songs" : "Add to liked songs"}
            aria-pressed={liked}
            className={cn(
              "hidden size-10 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-ink/10 sm:flex",
              liked ? "text-danger" : "text-ink-faint hover:text-ink",
            )}
          >
            <Heart className={cn("size-[18px]", liked && "fill-current")} aria-hidden="true" />
          </button>
        </div>

        {/* Transport and progress */}
        <div className="flex flex-col items-center md:gap-0.5">
          <div className="flex items-center gap-1 sm:gap-2">
            <IconButton
              label={state.shuffle ? "Shuffle on" : "Shuffle off"}
              size="sm"
              aria-pressed={state.shuffle}
              onClick={() => dispatch({ type: "toggleShuffle" })}
              className={cn("max-md:hidden", state.shuffle && "text-accent-text")}
            >
              <Shuffle className="size-4" aria-hidden="true" />
            </IconButton>
            <IconButton label="Previous track" size="sm" onClick={() => dispatch({ type: "previous" })} className="max-sm:hidden">
              <SkipBack className="size-[18px] fill-current" aria-hidden="true" />
            </IconButton>
            <IconButton
              label={state.playing ? "Pause" : "Play"}
              tone="primary"
              onClick={() => dispatch({ type: "toggle" })}
            >
              {state.playing ? <Pause className="size-5 fill-current" aria-hidden="true" /> : <Play className="size-5 translate-x-px fill-current" aria-hidden="true" />}
            </IconButton>
            <IconButton label="Next track" size="sm" onClick={() => dispatch({ type: "next" })}>
              <SkipForward className="size-[18px] fill-current" aria-hidden="true" />
            </IconButton>
            <IconButton
              label={`Repeat: ${state.repeat}`}
              size="sm"
              onClick={() => dispatch({ type: "cycleRepeat" })}
              className={cn("max-md:hidden", state.repeat !== "off" && "text-accent-text")}
            >
              {state.repeat === "one" ? <Repeat1 className="size-4" aria-hidden="true" /> : <Repeat className="size-4" aria-hidden="true" />}
            </IconButton>
          </div>
          <div className="hidden w-full items-center gap-3 md:flex">
            <span className="w-10 text-right text-xs text-ink-faint tabular-nums">
              {formatDuration(state.positionSec)}
            </span>
            <Slider
              label="Track progress"
              value={Math.floor(state.positionSec)}
              max={durationSec}
              onChange={(value) => dispatch({ type: "seek", positionSec: value })}
              valueText={`${formatDuration(state.positionSec)} of ${formatDuration(durationSec)}`}
            />
            <span className="w-10 text-xs text-ink-faint tabular-nums">{formatDuration(durationSec)}</span>
          </div>
        </div>

        {/* Volume and demo label */}
        <div className="hidden items-center justify-end gap-2 md:flex">
          <Badge tone="demo" className="max-xl:hidden">
            Demo · no audio
          </Badge>
          <IconButton
            label={state.muted ? "Unmute" : "Mute"}
            size="sm"
            onClick={() => dispatch({ type: "toggleMute" })}
          >
            <VolumeIcon className="size-[18px]" aria-hidden="true" />
          </IconButton>
          <div className="w-24">
            <Slider
              label="Volume"
              value={Math.round((state.muted ? 0 : state.volume) * 100)}
              onChange={(value) => dispatch({ type: "setVolume", volume: value / 100 })}
              valueText={`${Math.round((state.muted ? 0 : state.volume) * 100)} percent`}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
