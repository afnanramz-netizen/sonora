"use client";

import { GripHorizontal, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { boxOverSlot, isUsableBox, sameBox, type Box, type DockEdge, type VideoMode } from "@/lib/rooms/session-rules";
import { keepOnScreen, type WindowPosition } from "@/lib/rooms/window-position";
import { cn } from "@/lib/utils/cn";

/** Where the person last put the floating window. Kept while the app is open, so it stays put between pages. */
const remembered: { position: WindowPosition | null } = { position: null };
/** How far one arrow key press moves the window. */
const KEY_STEP_PX = 24;

/** Puts the floating window at a chosen place (inside the screen), in place of its usual corner. */
function placeWindow(host: HTMLElement, wanted: WindowPosition): void {
  const rect = host.getBoundingClientRect();
  const width = rect.width;
  const next = keepOnScreen(wanted, { width, height: rect.height }, { width: window.innerWidth, height: window.innerHeight });
  remembered.position = next;
  host.style.width = `${width}px`;
  host.style.left = `${next.left}px`;
  host.style.top = `${next.top}px`;
  host.style.right = "auto";
  host.style.bottom = "auto";
}

function releaseWindow(host: HTMLElement): void {
  for (const name of ["width", "left", "top", "right", "bottom"]) host.style.removeProperty(name);
}

/**
 * Where the room's YouTube player lives. It is ONE element that stays in the
 * app shell for as long as the person is in the room, so it keeps playing when
 * they open another page. It never moves in the document (moving an iframe
 * would reload it); only its position and size change:
 *
 * - "inline": laid exactly over the empty box in the room page, so it looks like
 *   part of the page. Positioned in page coordinates, so it scrolls with the
 *   page by itself, with no lag.
 * - "floating": a small window fixed to the screen, clear of SONORA's own bars. It can be dragged by its
 *   title bar (or moved with the arrow keys from its handle) and always stays wholly on screen.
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

  /* ---- Moving the floating window ---- */
  const [dragging, setDragging] = useState(false);
  const grab = useRef<{ pointer: number; dx: number; dy: number } | null>(null);

  // A window that was moved goes back to where it was put; it is let go when the video returns into the page.
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host || !floating) return;
    if (remembered.position) placeWindow(host, remembered.position);
    const again = () => {
      if (remembered.position) {
        releaseWindow(host);
        placeWindow(host, remembered.position);
      }
    };
    window.addEventListener("resize", again);
    return () => {
      window.removeEventListener("resize", again);
      releaseWindow(host);
    };
    // `slot` too: the effect above clears the window's place when it changes, so it is put back after it.
  }, [floating, slot]);

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    const host = hostRef.current;
    // The link and the close button on the bar keep doing their own job.
    if (!host || event.button !== 0 || (event.target as HTMLElement).closest("a, button:not([data-move])")) return;
    const rect = host.getBoundingClientRect();
    grab.current = { pointer: event.pointerId, dx: event.clientX - rect.left, dy: event.clientY - rect.top };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
    event.preventDefault();
  }

  function drag(event: PointerEvent<HTMLDivElement>) {
    const host = hostRef.current;
    if (!host || !grab.current || grab.current.pointer !== event.pointerId) return;
    placeWindow(host, { left: event.clientX - grab.current.dx, top: event.clientY - grab.current.dy });
  }

  function endDrag() {
    grab.current = null;
    setDragging(false);
  }

  function nudge(event: KeyboardEvent<HTMLButtonElement>) {
    const host = hostRef.current;
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!host || !step) return;
    event.preventDefault();
    const rect = host.getBoundingClientRect();
    placeWindow(host, { left: rect.left + step[0]! * KEY_STEP_PX, top: rect.top + step[1]! * KEY_STEP_PX });
  }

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
        <div
          onPointerDown={startDrag}
          onPointerMove={drag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className="flex h-9 touch-none cursor-grab items-center justify-between gap-2 px-2 select-none active:cursor-grabbing"
        >
          <button
            type="button"
            data-move
            onKeyDown={nudge}
            aria-label="Move the video window (drag, or use the arrow keys)"
            title="Drag to move"
            className="flex size-7 shrink-0 cursor-grab items-center justify-center rounded-full text-ink-faint hover:bg-ink/10 hover:text-ink"
          >
            <GripHorizontal className="size-4" aria-hidden="true" />
          </button>
          <Link href={`/rooms/${roomId}`} className="min-w-0 flex-1 truncate text-xs font-semibold text-ink-muted hover:text-ink">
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
      {/* While dragging, the video does not take the pointer, or the drag would be lost over it. */}
      <div ref={boxRef} className={cn("bg-black", floating ? "aspect-video min-h-[200px] w-full" : "size-full", dragging && "pointer-events-none")} />
    </div>
  );
}
