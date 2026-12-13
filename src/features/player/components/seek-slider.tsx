"use client";

import { useState } from "react";

import { Slider } from "@/components/ui/slider";
import { formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils/cn";

/**
 * The song's progress. It follows the song while playing; dragging it (or using
 * the arrow keys) shows the new place at once, and the song only jumps when the
 * drag ends, so a slow drag does not send dozens of seek requests to Spotify.
 */
export function SeekSlider({
  positionSec,
  durationSec,
  onSeek,
  className,
}: {
  positionSec: number;
  durationSec: number;
  onSeek: (seconds: number) => void;
  className?: string;
}) {
  const [dragging, setDragging] = useState<number | null>(null);
  const known = durationSec > 0;
  const shown = dragging ?? Math.min(Math.floor(positionSec), Math.floor(durationSec));

  function commit() {
    if (dragging === null) return;
    onSeek(dragging);
    setDragging(null);
  }

  return (
    <div className={cn("flex w-full items-center gap-3", className)}>
      <span className="w-10 text-right text-xs text-ink-faint tabular-nums">{formatDuration(shown)}</span>
      {known ? (
        <div className="flex-1" onPointerUp={commit} onKeyUp={commit} onBlur={commit}>
          <Slider
            label="Song progress"
            value={shown}
            max={Math.floor(durationSec)}
            onChange={setDragging}
            valueText={`${formatDuration(shown)} of ${formatDuration(durationSec)}`}
          />
        </div>
      ) : (
        <div className="h-1.5 flex-1 rounded-full bg-ink/10" aria-hidden="true" />
      )}
      <span className="w-10 text-xs text-ink-faint tabular-nums">{known ? formatDuration(durationSec) : "--:--"}</span>
    </div>
  );
}
