"use client";

import { Loader2, Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward } from "lucide-react";

import { IconButton } from "@/components/ui/icon-button";
import { cn } from "@/lib/utils/cn";

import { useSonoraPlayer } from "../player-provider";

/**
 * Previous, play or pause, next, and the queue's shuffle and repeat. Every
 * button is drawn only because it works for the song and queue at hand:
 * "next" is disabled with nothing after it, "shuffle" with fewer than two
 * songs waiting, and the play button shows a spinner while a song loads.
 */
export function Transport({ showQueueModes = true, className }: { showQueueModes?: boolean; className?: string }) {
  const player = useSonoraPlayer();
  const playing = player.status === "playing";
  const loading = player.status === "loading";
  const repeat = player.queue.repeat;

  return (
    <div className={cn("flex items-center gap-1 sm:gap-2", className)}>
      {showQueueModes ? (
        <IconButton label="Shuffle the songs waiting in the queue" size="sm" onClick={player.shuffleUpcoming} disabled={player.upcoming.length < 2}>
          <Shuffle className="size-4" aria-hidden="true" />
        </IconButton>
      ) : null}
      <IconButton label="Previous song" size="sm" onClick={player.previous} disabled={!player.current}>
        <SkipBack className="size-[18px] fill-current" aria-hidden="true" />
      </IconButton>
      <IconButton
        label={loading ? "Loading" : playing ? "Pause" : "Play"}
        tone="primary"
        onClick={player.togglePlay}
        disabled={!player.current || loading}
        aria-busy={loading}
      >
        {loading ? (
          <Loader2 className="size-5 motion-safe:animate-spin" aria-hidden="true" />
        ) : playing ? (
          <Pause className="size-5 fill-current" aria-hidden="true" />
        ) : (
          <Play className="size-5 translate-x-px fill-current" aria-hidden="true" />
        )}
      </IconButton>
      <IconButton label="Next song" size="sm" onClick={player.next} disabled={!player.canNext}>
        <SkipForward className="size-[18px] fill-current" aria-hidden="true" />
      </IconButton>
      {showQueueModes ? (
        <IconButton
          label={repeat === "off" ? "Repeat: off" : repeat === "all" ? "Repeat: the whole queue" : "Repeat: this song"}
          size="sm"
          aria-pressed={repeat !== "off"}
          onClick={player.cycleRepeat}
          className={cn(repeat !== "off" && "text-accent-text")}
        >
          {repeat === "one" ? <Repeat1 className="size-4" aria-hidden="true" /> : <Repeat className="size-4" aria-hidden="true" />}
        </IconButton>
      ) : null}
    </div>
  );
}
