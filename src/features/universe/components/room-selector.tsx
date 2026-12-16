"use client";

import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils/cn";

import { EXAMPLE_ROOMS } from "../examples";
import { useHoverState, useInteractionStore } from "../hooks/use-interaction";

export const ROOM_PANEL_ID = "universe-room-panel";
export const roomButtonId = (identity: string) => `universe-room-${identity}`;

/**
 * The three rooms as real buttons: the way to reach the universe by keyboard, screen reader or finger, and the
 * only way when the scene is a still picture. Enter opens a room; the arrow keys turn it.
 */
export function RoomSelector() {
  const store = useInteractionStore();
  const { selected, hover, focus } = useHoverState();
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");

  return (
    <ul aria-label="Example rooms" className="grid gap-4 text-center [text-shadow:0_1px_10px_#05080d,0_0_3px_#05080d] sm:grid-cols-3">
      {EXAMPLE_ROOMS.map((room) => {
        const lit = selected === room.identity || focus === room.identity || (hover?.kind === "room" && hover.room === room.identity);
        return (
          <li key={room.id}>
            <button
              type="button"
              id={roomButtonId(room.identity)}
              aria-expanded={selected === room.identity}
              aria-controls={selected === room.identity ? ROOM_PANEL_ID : undefined}
              onClick={() => store.select(selected === room.identity ? null : room.identity)}
              onFocus={(event) => (event.currentTarget.matches(":focus-visible") ? store.focus(room.identity) : undefined)}
              onBlur={() => store.focus(null)}
              onPointerEnter={(event) => (event.pointerType === "mouse" ? store.focus(room.identity) : undefined)}
              onPointerLeave={(event) => (event.pointerType === "mouse" ? store.focus(null) : undefined)}
              onKeyDown={(event) => {
                if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                  event.preventDefault();
                  store.focus(room.identity);
                  store.turn(room.identity, event.key === "ArrowLeft" ? -0.2 : 0.2);
                } else if (event.key === "Home") {
                  event.preventDefault();
                  store.resetView(room.identity, reducedMotion);
                }
              }}
              className={cn("mx-auto block rounded-card border px-4 py-1.5 transition-colors", lit ? "border-line-strong bg-surface/70" : "border-transparent")}
            >
              <span className="block font-display text-2xl leading-tight">{room.name}</span>
              <span className="block text-xs font-semibold tracking-[0.04em] text-accent-text">Example room</span>
              <span className="mx-auto mt-1 block max-w-[17rem] text-sm leading-5 text-ink-muted md:sr-only">{room.description}</span>
              <span className="sr-only">Press Enter to explore. Left and right arrows turn the room, Home faces it forward again.</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
