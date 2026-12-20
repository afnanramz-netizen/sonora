/**
 * What follows a song that just finished, by the same rules the room itself
 * uses (see playback-commands.ts): repeat one plays it again, otherwise the next
 * song in the queue, or the first again when the whole queue repeats. "none"
 * means the queue has run out.
 */
import type { RepeatMode } from "./playback-commands";

interface Item {
  readonly id: string;
  readonly providerItemId: string;
}

export function afterSongEnds<T extends Item>(input: {
  readonly queue: readonly T[];
  readonly endedItemId: string | null;
  readonly repeatMode: RepeatMode;
}): { readonly kind: "play"; readonly item: T } | { readonly kind: "none" } {
  const { queue, endedItemId, repeatMode } = input;
  const index = queue.findIndex((item) => item.id === endedItemId);
  if (index < 0) return { kind: "none" };
  const next = repeatMode === "one" ? queue[index] : (queue[index + 1] ?? (repeatMode === "all" ? queue[0] : undefined));
  return next ? { kind: "play", item: next } : { kind: "none" };
}
