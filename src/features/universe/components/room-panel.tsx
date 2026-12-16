"use client";

import { RotateCcw, RotateCw, X } from "lucide-react";
import { useEffect, useRef } from "react";

import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils/cn";

import { EXAMPLE_ROOMS } from "../examples";
import { useHoverState, useInteractionStore } from "../hooks/use-interaction";
import { ROOM_PANEL_ID, roomButtonId } from "./room-selector";

/**
 * The opened room: what it is, its listener places (by keyboard too), controls for the view, and real doors into
 * the app. These are example rooms, so there is nothing to join here; "Find a room to join" goes to the real list.
 */
export function RoomPanel() {
  const store = useInteractionStore();
  const { selected, hover, live3D } = useHoverState();
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const heading = useRef<HTMLHeadingElement>(null);
  const room = EXAMPLE_ROOMS.find((entry) => entry.identity === selected);

  function close(refocus: boolean) {
    if (!selected) return;
    const button = document.getElementById(roomButtonId(selected));
    store.hover(null);
    store.select(null);
    if (refocus) button?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (!selected) return;
    heading.current?.focus({ preventScroll: true });
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) close(true);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
    // close() only reads the store and the current selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  if (!room) return null;
  const place = hover?.kind === "person" && hover.room === room.identity ? hover.index : null;

  return (
    <section
      id={ROOM_PANEL_ID}
      aria-labelledby={`${ROOM_PANEL_ID}-name`}
      className={cn(
        "relative z-20 mx-4 mt-4 rounded-panel border border-line-strong bg-surface/95 p-5 text-left md:absolute md:bottom-28 md:mx-0 md:mt-0 md:w-[19rem]",
        room.identity === "pulse" ? "md:left-5" : "md:right-5",
      )}
    >
      <p className="text-xs font-semibold text-accent-text">Example room</p>
      <h2 ref={heading} tabIndex={-1} id={`${ROOM_PANEL_ID}-name`} className="mt-1 pr-10 font-display text-[1.75rem] leading-tight focus-visible:!outline-none">
        {room.name}
      </h2>
      {/* After the name in reading order (focus lands on the name), though it sits in the top corner. */}
      <IconButton label="Close room" tone="glass" className="absolute top-3 right-3" onClick={() => close(true)}>
        <X className="size-4" aria-hidden="true" />
      </IconButton>
      <p className="mt-2 text-sm leading-6 text-ink-muted">{room.description}</p>
      <p className="mt-2 text-xs leading-5 text-ink-faint">Nobody is here: this is a design example with {room.people.length} empty listener places.</p>

      <ul aria-label="Listener places" className="mt-3 flex flex-wrap gap-1.5">
        {room.people.map((person, index) => (
          <li key={person.id}>
            <button
              type="button"
              aria-label={`Listener place ${index + 1}, a placeholder`}
              onFocus={() => store.hover({ kind: "person", room: room.identity, index })}
              onBlur={() => store.hover(null)}
              onPointerEnter={(event) => (event.pointerType === "mouse" ? store.hover({ kind: "person", room: room.identity, index }) : undefined)}
              onPointerLeave={(event) => (event.pointerType === "mouse" ? store.hover(null) : undefined)}
              onClick={() => store.hover({ kind: "person", room: room.identity, index })}
              className="size-9 rounded-full border border-control-edge text-xs font-semibold text-ink-muted hover:text-ink focus-visible:text-ink"
            >
              {index + 1}
            </button>
          </li>
        ))}
      </ul>
      {/* The same words as the card in the scene, for screen readers and for the still picture. */}
      <p aria-live="polite" className="mt-2 min-h-5 text-xs leading-5 text-ink-muted">
        {place === null ? "" : `Listener place ${place + 1}: a placeholder, not a real person.`}
      </p>

      {/* Turning only means something once the 3D is drawn. */}
      <div role="group" aria-label="View" className={cn("mt-2 items-center gap-2", live3D ? "flex" : "hidden")}>
        <IconButton label="Turn room left" tone="glass" onClick={() => store.turn(room.identity, -0.3)}>
          <RotateCcw className="size-4" aria-hidden="true" />
        </IconButton>
        <IconButton label="Turn room right" tone="glass" onClick={() => store.turn(room.identity, 0.3)}>
          <RotateCw className="size-4" aria-hidden="true" />
        </IconButton>
        <button type="button" onClick={() => store.resetView(room.identity, reducedMotion)} className="min-h-11 rounded-full px-3 text-sm font-semibold text-ink-muted hover:text-ink">
          Reset view
        </button>
      </div>

      <div className="mt-4 flex flex-col gap-2">
        <Button href="/rooms" data-magnetic="" data-cursor="Join room">
          Find a room to join
        </Button>
        <Button href="/discover" variant="secondary" data-magnetic="" data-cursor="Discover">
          Discover music
        </Button>
      </div>
    </section>
  );
}
