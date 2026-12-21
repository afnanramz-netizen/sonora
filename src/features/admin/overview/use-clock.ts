"use client";

import { useSyncExternalStore } from "react";

/**
 * The time, for text that must not differ between the server's first draw and the browser's (that would break the page's
 * hydration). The server's value is passed in; the browser switches to its own clock right after it has hydrated, then
 * ticks. One shared timer serves every caller.
 */
const listeners = new Set<() => void>();
let timer: number | undefined;
let tick = 0;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  timer ??= window.setInterval(() => {
    tick = Date.now();
    for (const l of [...listeners]) l();
  }, 20_000);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.clearInterval(timer);
      timer = undefined;
    }
  };
}
const snapshot = () => {
  tick ||= Date.now();
  return tick;
};

/** Milliseconds since 1970: `serverNow` for the first draw, then this browser's clock, refreshed every 20 seconds. */
export function useNow(serverNow: number): number {
  return useSyncExternalStore(subscribe, snapshot, () => serverNow);
}

/** The browser's own local time, or null on the server (so a greeting by the viewer's hour can be drawn after hydration only). */
export function useLocalDate(): Date | null {
  const now = useSyncExternalStore(subscribe, snapshot, () => 0);
  return now === 0 ? null : new Date(now);
}
