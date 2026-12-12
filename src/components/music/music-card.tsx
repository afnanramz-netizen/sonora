"use client";

import { Pause, Play } from "lucide-react";

import { usePlayer } from "@/components/providers/player-provider";
import { useToast } from "@/components/providers/toast-provider";
import { formatCount } from "@/lib/format";
import type { TrackView } from "@/lib/mock-data/lookup";
import { cn } from "@/lib/utils/cn";

import { CoverArt } from "./cover-art";

/**
 * A track as a square card. Pressing it loads the track into the DEMO player
 * (no sound plays). If it is already the current track, it toggles play/pause.
 */
export function MusicCard({
  track,
  className,
  meta = "plays",
}: {
  track: TrackView;
  className?: string;
  /** Second line: play count or artist only. */
  meta?: "plays" | "artist";
}) {
  const { state, trackId, dispatch } = usePlayer();
  const toast = useToast();
  const isCurrent = trackId === track.id;
  const isPlaying = isCurrent && state.playing;

  function handlePress() {
    if (isCurrent) {
      dispatch({ type: "toggle" });
    } else {
      dispatch({ type: "load", trackId: track.id });
      toast({
        title: `Now playing: ${track.title}`,
        description: "Demo player. No audio plays in this preview.",
        tone: "info",
      });
    }
  }

  return (
    <article className={cn("group min-w-0", className)}>
      <button
        type="button"
        onClick={handlePress}
        aria-label={`${isPlaying ? "Pause" : "Play"} ${track.title} by ${track.artistName}`}
        className="glass sheen relative block aspect-square w-full overflow-hidden rounded-card p-1.5 text-left transition-[transform,border-color] duration-300 hover:-translate-y-1 hover:border-accent/60"
      >
        <span className="relative block size-full overflow-hidden rounded-[0.9rem]">
          <CoverArt spec={track.cover} className="transition-transform duration-700 group-hover:scale-105" />
          <span
            className={cn(
              "absolute right-2.5 bottom-2.5 z-10 flex size-11 items-center justify-center rounded-full bg-[image:var(--btn-bg)] text-[color:var(--btn-ink)] shadow-[var(--btn-shadow)] transition-[opacity,transform] duration-300",
              isCurrent
                ? "translate-y-0 opacity-100"
                : "translate-y-2 opacity-0 group-focus-within:translate-y-0 group-focus-within:opacity-100 group-hover:translate-y-0 group-hover:opacity-100",
            )}
            aria-hidden="true"
          >
            {isPlaying ? <Pause className="size-5" /> : <Play className="size-5 translate-x-px" />}
          </span>
        </span>
      </button>
      <h3 className="mt-3 truncate text-sm font-bold text-ink">{track.title}</h3>
      <p className="truncate text-xs text-ink-muted">
        {meta === "plays" ? `${formatCount(track.plays)} plays` : track.artistName}
      </p>
    </article>
  );
}
