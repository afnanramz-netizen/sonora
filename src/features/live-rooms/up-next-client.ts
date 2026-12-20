/**
 * The browser's side of "Up next". One small memory shared by the list under the
 * player and by autoplay, so both offer the same songs and ask only once.
 */
import { getJson } from "@/features/library/api-client";
import type { ProviderSearchPage, TrackResult } from "@/lib/music/search/types";

const remembered = new Map<string, Promise<TrackResult[]>>();
const MOST_REMEMBERED = 30;

/** Suggestions after this video. Fails with a sentence for the person; a failure is not remembered. */
export function loadUpNext(videoId: string): Promise<TrackResult[]> {
  const known = remembered.get(videoId);
  if (known) return known;
  const asked = getJson<{ page: ProviderSearchPage }>(`/api/v1/music/youtube/next?videoId=${encodeURIComponent(videoId)}`).then(({ page }) => {
    if (page.status !== "ok") throw new Error(page.message ?? "YouTube could not suggest songs just now.");
    return page.items.filter((item): item is TrackResult => item.kind === "track");
  });
  asked.catch(() => remembered.delete(videoId));
  remembered.set(videoId, asked);
  if (remembered.size > MOST_REMEMBERED) remembered.delete(remembered.keys().next().value!);
  return asked;
}

const AUTOPLAY_KEY = "sonora:autoplay";

/** "When the queue ends, add a similar song and keep playing." On unless this browser turned it off. */
export function readAutoplay(): boolean {
  try {
    return window.localStorage.getItem(AUTOPLAY_KEY) !== "off";
  } catch {
    return true;
  }
}

const listeners = new Set<() => void>();
export function subscribeAutoplay(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function writeAutoplay(on: boolean): void {
  try {
    window.localStorage.setItem(AUTOPLAY_KEY, on ? "on" : "off");
  } catch {
    // A browser that keeps nothing keeps autoplay on.
  }
  for (const listener of [...listeners]) listener();
}
