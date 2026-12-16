"use client";

import { useMediaQuery } from "@/hooks/use-media-query";

/**
 * Whether the mouse extras (own cursor, magnetic buttons) should be on: a real mouse that can hover, and no wish
 * for less motion, more contrast or forced colours. Everyone else keeps the system's own pointer, untouched.
 */
export function usePointerEnhancements(): boolean {
  const mouse = useMediaQuery("(hover: hover) and (pointer: fine)");
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  const contrast = useMediaQuery("(prefers-contrast: more)");
  const forced = useMediaQuery("(forced-colors: active)");
  return mouse && !reduced && !contrast && !forced;
}
