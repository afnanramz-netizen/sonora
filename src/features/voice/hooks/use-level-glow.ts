"use client";

import { useEffect, type RefObject } from "react";

import type { LevelMonitor } from "../engine/levels";

const FRAME_MS = 33;

/**
 * Writes each person's REAL audio level (0 to 1) onto their avatar as a CSS
 * variable, about 30 times a second, straight on the element: React is never asked to
 * re-render for it. Runs only while `enabled` (the panel is open and someone is in
 * voice), skips frames while the page is hidden, and does nothing at all when the
 * visitor asked for reduced motion (the speaking ring still shows).
 */
export function useLevelGlow(containerRef: RefObject<HTMLElement | null>, levels: LevelMonitor, enabled: boolean): void {
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !enabled) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    let last = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (document.hidden || now - last < FRAME_MS) return;
      last = now;
      for (const element of container.querySelectorAll<HTMLElement>("[data-voice-user]")) {
        element.style.setProperty("--voice-level", levels.read(element.dataset.voiceUser ?? "").level.toFixed(3));
      }
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      for (const element of container.querySelectorAll<HTMLElement>("[data-voice-user]")) element.style.removeProperty("--voice-level");
    };
  }, [containerRef, levels, enabled]);
}
