import { getJson } from "@/features/library/api-client";
import { isValidTrackRef } from "@/lib/library/track-ref";
import { MAX_UPCOMING, type TrackInput } from "@/lib/music/player/queue";

interface Page {
  items: { provider: string; providerId: string }[];
  nextCursor: number | null;
  total: number;
}

/**
 * Reads the songs of a playlist, liked songs or history (only provider + id, 20 a
 * page from SONORA's own database) until the queue is full. No provider is asked
 * anything here: details are read later, only for what is shown.
 */
export async function fetchQueueRefs(listUrl: (cursor: number | null) => string, max: number = MAX_UPCOMING + 1): Promise<{ refs: TrackInput[]; total: number }> {
  const refs: TrackInput[] = [];
  let cursor: number | null = null;
  let total = 0;
  do {
    const page: Page = await getJson<Page>(listUrl(cursor));
    total = page.total;
    for (const item of page.items) {
      if (refs.length >= max) break;
      if (isValidTrackRef(item)) refs.push({ provider: item.provider, providerId: item.providerId });
    }
    cursor = refs.length >= max ? null : page.nextCursor;
  } while (cursor !== null);
  return { refs, total };
}

/** A fresh random order (Fisher-Yates). Used in a click handler, never while rendering. */
export function shuffled<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}
