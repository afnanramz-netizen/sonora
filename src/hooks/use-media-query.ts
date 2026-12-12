"use client";

import { useSyncExternalStore } from "react";

/**
 * True while a CSS media query matches. The server and the first client render
 * both return `serverValue`, so there is no hydration mismatch.
 */
export function useMediaQuery(query: string, serverValue = false): boolean {
  return useSyncExternalStore(
    (listener) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", listener);
      return () => media.removeEventListener("change", listener);
    },
    () => window.matchMedia(query).matches,
    () => serverValue,
  );
}
