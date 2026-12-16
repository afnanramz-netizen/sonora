"use client";

import { useEffect, useRef } from "react";

import { useInteractionStore } from "../hooks/use-interaction";
import { useRoomsStore } from "../hooks/use-universe-rooms";
import { scenesFor } from "../rooms/adapter";
import { useMagneticInteraction } from "../hooks/use-magnetic-interaction";
import { usePointerEnhancements } from "../hooks/use-pointer-enhancements";
import { usePointerPosition, type PointerPosition } from "../hooks/use-pointer-position";
import { cursorLabel } from "../interaction/targets";
import { damp } from "../layout";

const TRAIL = 4;

/**
 * The universe's own pointer: a dot exactly where the mouse is, a thin ring that follows it, a short trail, and a
 * word saying what a click or drag would do. It lives only over the universe (the rest of the site, and any video
 * player, keeps the system pointer), takes no events, and is off for touch, less motion or more contrast. Also
 * switches on the magnetic buttons.
 */
export function UniverseCursor() {
  useMagneticInteraction();
  const enabled = usePointerEnhancements();
  const store = useInteractionStore();
  const rooms = useRoomsStore();
  const root = useRef<HTMLDivElement>(null);
  const dot = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const trail = useRef<(HTMLDivElement | null)[]>([]);
  const follow = useRef({ ring: { x: 0, y: 0 }, trail: Array.from({ length: TRAIL }, () => ({ x: 0, y: 0 })), frame: 0, last: 0, shown: false });
  const update = useRef<() => void>(() => {});

  const pointer = usePointerPosition(enabled, () => update.current());

  useEffect(() => {
    if (!enabled) return;
    const state = follow.current;
    const place = (element: HTMLElement | null, x: number, y: number) => {
      if (element) element.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    };

    const describe = (position: PointerPosition) => {
      const target = position.target instanceof Element ? position.target : null;
      const inside = position.present && Boolean(target?.closest("[data-universe-root]"));
      const control = target?.closest("a, button, summary, [role='button'], [data-cursor]") ?? null;
      const interaction = store.get();
      let text = "";
      let kind = "idle";
      if (control) {
        kind = "link";
        text = control.closest("[data-cursor]")?.getAttribute("data-cursor") ?? "";
        if (text) kind = "target";
      } else if (target?.tagName === "CANVAS" || interaction.dragging) {
        const hover = interaction.hover;
        const data = rooms.get();
        const person = hover?.kind === "person" ? scenesFor(data, data.picked).find((room) => room.identity === hover.room)?.people[hover.index] : undefined;
        text = cursorLabel({ hover, selected: interaction.selected, dragging: interaction.dragging, person });
        kind = interaction.dragging ? "drag" : text ? "target" : "idle";
      }
      if (root.current) {
        root.current.dataset.shown = inside ? "true" : "false";
        root.current.dataset.state = kind;
      }
      if (label.current) label.current.textContent = text;
      if (inside) document.documentElement.dataset.universeCursor = "on";
      else delete document.documentElement.dataset.universeCursor;
      if (inside && !state.shown) {
        // Appear where the mouse is rather than flying in from a corner.
        state.ring = { x: position.x, y: position.y };
        state.trail = state.trail.map(() => ({ x: position.x, y: position.y }));
      }
      state.shown = inside;
    };

    const tick = (now: number) => {
      const delta = Math.min((now - state.last) / 1000 || 1 / 60, 0.05);
      state.last = now;
      const { x, y } = pointer.current;
      const ease = (from: { x: number; y: number }, halfLife: number) => ({ x: damp(from.x, x, delta, halfLife), y: damp(from.y, y, delta, halfLife) });
      state.ring = ease(state.ring, 0.045);
      place(ring.current, state.ring.x, state.ring.y);
      let moving = Math.hypot(state.ring.x - x, state.ring.y - y) > 0.3;
      state.trail = state.trail.map((from, i) => {
        const next = ease(from, 0.03 + i * 0.018);
        place(trail.current[i] ?? null, next.x, next.y);
        const gap = Math.hypot(next.x - x, next.y - y);
        if (trail.current[i]) trail.current[i]!.style.opacity = String(Math.min(gap / 40, 1) * (0.5 - i * 0.1));
        if (gap > 0.3) moving = true;
        return next;
      });
      state.frame = moving ? requestAnimationFrame(tick) : 0;
    };

    update.current = () => {
      const position = pointer.current;
      place(dot.current, position.x, position.y);
      describe(position);
      if (!state.frame) {
        state.last = performance.now();
        state.frame = requestAnimationFrame(tick);
      }
    };
    // What is under a resting mouse changes too: rooms move, panels open.
    const unsubscribe = store.subscribe(() => describe(pointer.current));
    return () => {
      unsubscribe();
      cancelAnimationFrame(state.frame);
      state.frame = 0;
      state.shown = false;
      delete document.documentElement.dataset.universeCursor;
    };
  }, [enabled, store, rooms, pointer]);

  if (!enabled) return null;

  return (
    <div ref={root} aria-hidden="true" data-shown="false" data-state="idle" className="u-cursor">
      {Array.from({ length: TRAIL }, (_, i) => (
        <div key={i} ref={(element) => void (trail.current[i] = element)} className="u-cursor-part">
          <span className="u-cursor-trail" />
        </div>
      ))}
      <div ref={ring} className="u-cursor-part">
        <span className="u-cursor-ring" />
        <span ref={label} className="u-cursor-label" />
      </div>
      <div ref={dot} className="u-cursor-part">
        <span className="u-cursor-dot" />
      </div>
    </div>
  );
}
