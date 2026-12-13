/**
 * Keeping the queue between visits: in this browser only, under the member's own
 * id, as provider + track id pairs (never titles or artwork). Anything that does
 * not look exactly right is thrown away rather than trusted, because the text in
 * browser storage can be edited by anyone with access to the browser.
 */
import { isValidTrackRef, LIBRARY_PROVIDERS } from "@/lib/library/track-ref";

import { MAX_HISTORY, MAX_UPCOMING, REPEAT_MODES, type QueueEntry, type QueueState } from "./queue";

const VERSION = 1;
/** A queue of 220 songs is about 6 kB; anything far bigger is not ours. */
const MAX_RAW_CHARS = 60_000;

export function queueStorageKey(userId: string): string {
  return `sonora:queue:v${VERSION}:${userId}`;
}

export function serializeQueue(state: QueueState): string {
  return JSON.stringify({
    v: VERSION,
    items: state.entries.map((entry) => [entry.provider === "spotify" ? "s" : "y", entry.providerId]),
    index: state.index,
    repeat: state.repeat,
  });
}

/** The saved queue, or null if there is none or it is not valid. Keys are numbered afresh. */
export function parseQueue(raw: string | null): QueueState | null {
  if (!raw || raw.length > MAX_RAW_CHARS) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const { v, items, index, repeat } = data as Record<string, unknown>;
  if (v !== VERSION || !Array.isArray(items) || items.length > MAX_UPCOMING + MAX_HISTORY + 1) return null;
  if (typeof index !== "number" || !Number.isInteger(index) || index < -1 || index >= items.length) return null;
  if (typeof repeat !== "string" || !(REPEAT_MODES as readonly string[]).includes(repeat)) return null;
  if (items.length === 0 && index !== -1) return null;
  if (items.length > 0 && index === -1) return null;

  const entries: QueueEntry[] = [];
  for (const item of items) {
    if (!Array.isArray(item) || item.length !== 2) return null;
    const [code, id] = item as [unknown, unknown];
    const provider = code === "s" ? LIBRARY_PROVIDERS[0] : code === "y" ? LIBRARY_PROVIDERS[1] : null;
    if (!provider || typeof id !== "string") return null;
    const ref = { provider, providerId: id };
    if (!isValidTrackRef(ref)) return null;
    entries.push({ key: `q${entries.length + 1}`, provider, providerId: id });
  }
  return { entries, index, repeat: repeat as QueueState["repeat"], counter: entries.length, startToken: 0 };
}
