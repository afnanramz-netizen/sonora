/**
 * Merging what arrives from two places (the live channel and a fresh read of the
 * room) without ever stepping backwards. Messages can arrive late, twice or out
 * of order, and a re-read can finish after a newer message. The rules:
 *   - shared playback: the HIGHER revision wins, so a stale copy is ignored;
 *   - everything else (queue, members): the read made LATER on the server wins.
 */
import type { LivePlayback, RoomSnapshot } from "./types";

export function newerPlayback(current: LivePlayback | null, incoming: LivePlayback | null): LivePlayback | null {
  if (!incoming) return current;
  if (!current) return incoming;
  return incoming.revision > current.revision ? incoming : current;
}

export function mergeSnapshot(current: RoomSnapshot, incoming: RoomSnapshot): RoomSnapshot {
  const base = incoming.serverNowMs >= current.serverNowMs ? incoming : current;
  return { ...base, playback: newerPlayback(current.playback, incoming.playback) };
}
