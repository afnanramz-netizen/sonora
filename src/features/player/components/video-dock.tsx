"use client";

import { X } from "lucide-react";

import { cn } from "@/lib/utils/cn";

import { entryView } from "../entry-view";
import { useSonoraPlayer } from "../player-provider";

/**
 * Where YouTube's own player lives. YouTube's rules for its embedded player:
 * at least 200 by 200 pixels, always visible while it plays, and nothing in
 * front of any part of it. So this window sits clear of SONORA's own bar and
 * tab bar, moves into the queue panel instead of being covered by it, and its
 * close button is outside the video, not on top of it. Closing it stops the video.
 *
 * It is always mounted while a song is current (so the player has somewhere to
 * start) and is only shown while a YouTube video is the current song.
 */
export function VideoDock({ sheetOpen }: { sheetOpen: boolean }) {
  const player = useSonoraPlayer();
  const { current, videoVisible, registerDock, closeVideo } = player;
  if (!current) return null;
  const view = entryView(current, player.detailsFor(current));

  return (
    <div
      role="group"
      aria-label="YouTube video"
      hidden={!videoVisible}
      className={cn(
        "glass-strong fixed z-[60] overflow-hidden rounded-card",
        sheetOpen
          ? "inset-x-4 top-[calc(3.25rem+env(safe-area-inset-top))] lg:inset-x-auto lg:top-[8.5rem] lg:right-9 lg:w-[24rem]"
          : "inset-x-3 bottom-[9.8rem] lg:inset-x-auto lg:bottom-[6.9rem] lg:left-[18.5rem] lg:w-[25rem]",
      )}
    >
      <div className="flex h-8 items-center justify-between gap-2 px-3">
        <p className="min-w-0 truncate text-xs font-semibold text-ink-muted">{view.title}</p>
        <button
          type="button"
          onClick={closeVideo}
          aria-label="Close the video (this stops it)"
          title="Close the video (this stops it)"
          className="-mr-1.5 flex size-7 shrink-0 items-center justify-center rounded-full text-ink-faint transition-colors hover:bg-ink/10 hover:text-ink"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
      {/* YouTube's player is placed here by the player. At least 200 px high at any width. */}
      <div ref={registerDock} className="aspect-video min-h-[200px] w-full bg-black" />
    </div>
  );
}
