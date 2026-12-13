"use client";

import { isValidTrackRef, trackKey, type TrackRef } from "@/lib/library/track-ref";

import { recordPlayAction } from "./actions";

/** A resume or a repeated event for the same track is not a new play. */
const SAME_TRACK_WINDOW_MS = 15_000;

let lastKey = "";
let lastAt = 0;

/**
 * Notes that the member started playing a track in SONORA, for "Recently
 * played". It never waits, never throws and never shows an error: a problem
 * saving history must not interrupt the music.
 */
export function recordPlay(ref: TrackRef): void {
  if (!isValidTrackRef(ref)) return;
  const key = trackKey(ref);
  const now = Date.now();
  if (key === lastKey && now - lastAt < SAME_TRACK_WINDOW_MS) return;
  lastKey = key;
  lastAt = now;
  void recordPlayAction({ provider: ref.provider, providerId: ref.providerId }).catch(() => undefined);
}
