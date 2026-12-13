"use client";

import { DoorOpen, ListEnd, ListStart, Loader2, MoreHorizontal, Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { IconButton } from "@/components/ui/icon-button";
import { AddToRoomDialog } from "@/features/live-rooms/components/add-to-room-dialog";
import { trackKey, type TrackRef } from "@/lib/library/track-ref";

import { useSonoraPlayer } from "../player-provider";

/**
 * Play, and the queue menu, for one Spotify or YouTube song on any page. Play
 * starts the song now (right after whatever is playing, keeping the queue);
 * the same button pauses it while it is the one playing. Never drawn on top of
 * artwork: Spotify does not allow controls over its cover art.
 */
export function TrackPlayActions({ track, title }: { track: TrackRef; title: string }) {
  const player = useSonoraPlayer();
  const isCurrent = player.nowPlaying !== null && trackKey(player.nowPlaying) === trackKey(track);
  const playing = isCurrent && player.status === "playing";
  const loading = isCurrent && player.status === "loading";

  return (
    <>
      <IconButton
        label={loading ? `Loading ${title}` : playing ? `Pause ${title}` : `Play ${title}`}
        size="sm"
        tone="primary"
        aria-busy={loading}
        onClick={() => (isCurrent ? player.togglePlay() : player.playNow(track))}
      >
        {loading ? (
          <Loader2 className="size-[18px] motion-safe:animate-spin" aria-hidden="true" />
        ) : playing ? (
          <Pause className="size-[18px] fill-current" aria-hidden="true" />
        ) : (
          <Play className="size-[18px] translate-x-px fill-current" aria-hidden="true" />
        )}
      </IconButton>
      <QueueMenu track={track} title={title} />
    </>
  );
}

function QueueMenu({ track, title }: { track: TrackRef; title: string }) {
  const player = useSonoraPlayer();
  const [at, setAt] = useState<{ top: number; right: number } | null>(null);
  // The room picker is built the first time it is asked for, not for every row on the page.
  const [roomsBuilt, setRoomsBuilt] = useState(false);
  const [roomsOpen, setRoomsOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const open = at !== null;

  useEffect(() => {
    if (!open) return;
    const close = () => setAt(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAt(null);
        buttonRef.current?.focus();
      }
    };
    const onPointer = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest("[data-queue-menu]")) setAt(null);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  function toggle() {
    if (open) return setAt(null);
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    // The menu is about 150 px tall: open it upwards when there is no room below the button.
    const below = rect.bottom + 6;
    setAt({ top: below + 150 > window.innerHeight ? Math.max(8, rect.top - 156) : below, right: Math.max(8, window.innerWidth - rect.right) });
  }

  function choose(action: () => void) {
    setAt(null);
    action();
  }

  return (
    <div data-queue-menu="">
      <IconButton ref={buttonRef} label={`Queue options for ${title}`} size="sm" aria-haspopup="menu" aria-expanded={open} onClick={toggle}>
        <MoreHorizontal className="size-[18px]" aria-hidden="true" />
      </IconButton>
      {/* Drawn at the top of the page: a row's frosted-glass effect would otherwise become the menu's frame of reference and misplace it. */}
      {open
        ? createPortal(
            <div data-queue-menu="" role="menu" aria-label={`Queue options for ${title}`} style={{ top: at.top, right: at.right }} className="glass-strong fixed z-[65] w-48 rounded-control p-1.5 shadow-xl">
              <button type="button" role="menuitem" onClick={() => choose(() => player.playNext([track]))} className="flex w-full items-center gap-2.5 rounded-[0.6rem] px-3 py-2.5 text-left text-sm font-medium text-ink hover:bg-ink/10">
                <ListStart className="size-4" aria-hidden="true" /> Play next
              </button>
              <button type="button" role="menuitem" onClick={() => choose(() => player.enqueue([track]))} className="flex w-full items-center gap-2.5 rounded-[0.6rem] px-3 py-2.5 text-left text-sm font-medium text-ink hover:bg-ink/10">
                <ListEnd className="size-4" aria-hidden="true" /> Add to queue
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() =>
                  choose(() => {
                    setRoomsBuilt(true);
                    setRoomsOpen(true);
                  })
                }
                className="flex w-full items-center gap-2.5 rounded-[0.6rem] px-3 py-2.5 text-left text-sm font-medium text-ink hover:bg-ink/10"
              >
                <DoorOpen className="size-4" aria-hidden="true" /> Add to a room
              </button>
            </div>,
            document.body,
          )
        : null}
      {roomsBuilt ? <AddToRoomDialog open={roomsOpen} onClose={() => setRoomsOpen(false)} refs={[track]} title={title} /> : null}
    </div>
  );
}
