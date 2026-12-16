"use client";

import { useEffect } from "react";

import { damp } from "../layout";
import { magneticOffset } from "../interaction/magnetic";
import { usePointerEnhancements } from "./use-pointer-enhancements";

/**
 * Gives every `[data-magnetic]` button on the page a slight pull toward the mouse, and lets it go back. It moves
 * with the CSS `translate` property, so the button's own hover and focus styles are untouched.
 */
export function useMagneticInteraction(): void {
  const enabled = usePointerEnhancements();

  useEffect(() => {
    if (!enabled) return;
    const shift = new Map<HTMLElement, { x: number; y: number }>();
    let pointer: { x: number; y: number } | null = null;
    let frame = 0;
    let last = 0;

    const tick = (now: number) => {
      const delta = Math.min((now - last) / 1000 || 1 / 60, 0.05);
      last = now;
      let moving = false;
      for (const element of document.querySelectorAll<HTMLElement>("[data-magnetic]")) {
        const current = shift.get(element) ?? { x: 0, y: 0 };
        const box = element.getBoundingClientRect();
        const target =
          pointer && box.width
            ? magneticOffset(pointer.x - (box.left + box.width / 2 - current.x), pointer.y - (box.top + box.height / 2 - current.y), box.width / 2, box.height / 2)
            : { x: 0, y: 0 };
        const next = { x: damp(current.x, target.x, delta, 0.07), y: damp(current.y, target.y, delta, 0.07) };
        const settled = Math.abs(next.x - target.x) < 0.05 && Math.abs(next.y - target.y) < 0.05;
        const value = settled ? target : next;
        shift.set(element, value);
        element.style.translate = value.x || value.y ? `${value.x.toFixed(2)}px ${value.y.toFixed(2)}px` : "";
        if (!settled) moving = true;
      }
      frame = moving ? requestAnimationFrame(tick) : 0;
    };
    const wake = () => {
      if (!frame) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    };
    const move = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      pointer = { x: event.clientX, y: event.clientY };
      wake();
    };
    const leave = () => {
      pointer = null;
      wake();
    };
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("scroll", wake, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("scroll", wake);
      document.documentElement.removeEventListener("pointerleave", leave);
      cancelAnimationFrame(frame);
      for (const element of shift.keys()) element.style.translate = "";
    };
  }, [enabled]);
}
