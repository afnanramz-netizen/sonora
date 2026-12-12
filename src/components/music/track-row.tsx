"use client";

import { Heart, Pause, Play } from "lucide-react";

import { usePlayer } from "@/components/providers/player-provider";
import { useToast } from "@/components/providers/toast-provider";
import { formatCount, formatDuration } from "@/lib/format";
import type { TrackView } from "@/lib/mock-data/lookup";
import { cn } from "@/lib/utils/cn";

import { CoverArt } from "./cover-art";

/** One track in a list: number or play button, artwork, names, plays, length, like. */
export function TrackRow({
  track,
  index,
  showPlays = true,
  className,
}: {
  track: TrackView;
  /** 1-based position shown before the artwork. */
  index?: number;
  showPlays?: boolean;
  className?: string;
}) {
  const { state, trackId, dispatch } = usePlayer();
  const toast = useToast();
  const isCurrent = trackId === track.id;
  const isPlaying = isCurrent && state.playing;
  const liked = state.liked.includes(track.id);

  function handlePlay() {
    if (isCurrent) {
      dispatch({ type: "toggle" });
    } else {
      dispatch({ type: "load", trackId: track.id });
      toast({
        title: `Now playing: ${track.title}`,
        description: "Demo player. No audio plays in this preview.",
      });
    }
  }

  return (
    <li
      className={cn(
        "group flex items-center gap-3 rounded-control px-2 py-2 transition-colors hover:bg-ink/5 sm:gap-4",
        isCurrent && "bg-ink/5",
        className,
      )}
    >
      {index !== undefined ? (
        <span
          className={cn(
            "hidden w-6 shrink-0 text-center text-sm font-semibold tabular-nums sm:block",
            isCurrent ? "text-accent-text" : "text-ink-faint",
          )}
        >
          {index}
        </span>
      ) : null}

      <button
        type="button"
        onClick={handlePlay}
        aria-label={`${isPlaying ? "Pause" : "Play"} ${track.title} by ${track.artistName}`}
        className="relative size-12 shrink-0 overflow-hidden rounded-[0.7rem]"
      >
        <CoverArt spec={track.cover} />
        <span
          className={cn(
            "absolute inset-0 flex items-center justify-center bg-black/45 text-white transition-opacity",
            isCurrent ? "opacity-100" : "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100",
          )}
          aria-hidden="true"
        >
          {isPlaying ? <Pause className="size-5" /> : <Play className="size-5 translate-x-px" />}
        </span>
      </button>

      <div className="min-w-0 flex-1">
        <p className={cn("truncate text-sm font-bold", isCurrent ? "text-accent-text" : "text-ink")}>
          {track.title}
        </p>
        <p className="truncate text-xs text-ink-muted">{track.artistName}</p>
      </div>

      {showPlays ? (
        <p className="hidden w-20 shrink-0 text-right text-xs text-ink-faint tabular-nums md:block">
          {formatCount(track.plays)} plays
        </p>
      ) : null}

      <p className="hidden w-12 shrink-0 text-right text-xs text-ink-faint tabular-nums sm:block">
        {formatDuration(track.durationSec)}
      </p>

      <button
        type="button"
        onClick={() => dispatch({ type: "toggleLike", trackId: track.id })}
        aria-label={liked ? `Remove ${track.title} from liked songs` : `Like ${track.title}`}
        aria-pressed={liked}
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-ink/10",
          liked ? "text-danger" : "text-ink-faint hover:text-ink",
        )}
      >
        <Heart className={cn("size-[18px]", liked && "fill-current")} aria-hidden="true" />
      </button>
    </li>
  );
}
