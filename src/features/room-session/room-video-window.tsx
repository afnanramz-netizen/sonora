"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef } from "react";

import { boxOverSlot, isUsableBox, sameBox, type Box, type DockEdge, type VideoMode } from "@/lib/rooms/session-rules";
import { cn } from "@/lib/utils/cn";

/**
 * Where the room's YouTube player lives. It is ONE element that stays in the
 * app shell for as long as the person is in the room, so it keeps playing when
 * they open another page. It never moves in the document (moving an iframe
 * would reload it); only its position and size change:
 *
 * - "inline": laid exactly over the empty box in the room page, so it looks like
 *   part of the page. Positioned in page coordinates, so it scrolls with the
 *   page by itself, with no lag.
 * - "floating": a small window fixed to the screen, clear of SONORA's own bars.
 *   YouTube's rules: at least 200 by 200 pixels, always visible while it plays,
 *   nothing in front of any part of it. The close button is outside the video,
 *   not on top of it. Closing it stops the video.
 * - "hidden": no video and the room page is not in view: nothing to show.
 */
export function RoomVideoWindow({
  mode,
  side,
  slot,
  roomId,
  roomName,
  onClose,
  boxRef,
  compactScreen,
  onDockEdge,
}: {
  mode: VideoMode;
  side: "bottom" | "top";
  /** The empty box in the room page the video lies over (inline mode). */
  slot: HTMLElement | null;
  roomId: string;
  roomName: string;
  onClose: () => void;
  /** Where YouTube's player is built. */
  boxRef: (element: HTMLDivElement | null) => void;
  compactScreen: boolean;
  /** Tells the voice controls how much room the floating window takes, so they can stay clear of it. */
  onDockEdge: (edge: DockEdge | null) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const inline = mode === "inline";
  const floating = mode === "floating";

  // Keep the video exactly over the page's box while it is inline. Runs before the screen is drawn.
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const clear = () => {
      host.style.left = "";
      host.style.top = "";
      host.style.width = "";
      host.style.height = "";
    };
    if (!inline || !slot) {
      clear();
      return;
    }
    let frame = 0;
    let last: Box | null = null;
    const step = () => {
      const rect = slot.getBoundingClientRect();
      const parent = host.offsetParent;
      const base = parent ? parent.getBoundingClientRect() : { left: -window.scrollX, top: -window.scrollY };
      const box = boxOverSlot(rect, base);
      if (isUsableBox(box) && !sameBox(box, last)) {
        last = box;
        host.style.left = `${box.left}px`;
        host.style.top = `${box.top}px`;
        host.style.width = `${box.width}px`;
        host.style.height = `${box.height}px`;
      }
      frame = window.requestAnimationFrame(step);
    };
    step();
    return () => {
      window.cancelAnimationFrame(frame);
      clear();
    };
  }, [inline, slot]);

  // While the window floats on a small screen, say where its edge is (the voice controls sit beyond it).
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !floating || !compactScreen) {
      onDockEdge(null);
      return;
    }
    const report = () => {
      const rect = host.getBoundingClientRect();
      onDockEdge(side === "bottom" ? { side, px: Math.round(window.innerHeight - rect.top) } : { side, px: Math.round(rect.bottom) });
    };
    report();
    const observer = new ResizeObserver(report);
    observer.observe(host);
    window.addEventListener("resize", report);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", report);
      onDockEdge(null);
    };
  }, [floating, compactScreen, side, onDockEdge]);

  return (
    <div
      ref={hostRef}
      role="group"
      aria-label="Room video"
      hidden={mode === "hidden"}
      className={cn(
        inline && "absolute z-[5] overflow-hidden rounded-control",
        floating && "glass-strong fixed z-[60] overflow-hidden rounded-card",
        floating && side === "bottom" && "inset-x-3 bottom-[9.8rem] lg:inset-x-auto lg:bottom-[7.6rem] lg:left-[18.5rem] lg:w-[25rem]",
        floating && side === "top" && "inset-x-4 top-[calc(3.25rem+env(safe-area-inset-top))] lg:inset-x-auto lg:top-[8.5rem] lg:right-9 lg:w-[24rem]",
      )}
    >
      {floating ? (
        <div className="flex h-8 items-center justify-between gap-2 px-3">
          <Link href={`/rooms/${roomId}`} className="min-w-0 truncate text-xs font-semibold text-ink-muted hover:text-ink">
            {roomName}: back to the room
          </Link>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close the video (this stops it)"
            title="Close the video (this stops it)"
            className="-mr-1.5 flex size-7 shrink-0 items-center justify-center rounded-full text-ink-faint transition-colors hover:bg-ink/10 hover:text-ink"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}
      {/* YouTube's player is built in here. Inline it fills the page's box; floating it is at least 200 px high at any width. */}
      <div ref={boxRef} className={cn("bg-black", floating ? "aspect-video min-h-[200px] w-full" : "size-full")} />
    </div>
  );
}
