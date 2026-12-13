"use client";

import { useEffect, useRef, useState } from "react";

import { Problem, getJson } from "@/features/library/api-client";
import type { LibraryProvider } from "@/lib/library/track-ref";
import type { ResolvedTrack } from "@/lib/music/library/types";

/** The library route reads up to this many songs at once. */
const BATCH = 20;

/**
 * Titles, covers and channels for the songs in a room's queue, read from the
 * provider NOW (through SONORA's own server) each time the room is opened. The
 * room itself keeps only the provider and the song's id, so nothing here is saved:
 * that is what lets a video added from Discover show a real title, and keeps
 * SONORA inside YouTube's rule that its data is not kept.
 *
 * Each id is asked once per page visit; a refresh of the room's live data never
 * repeats a lookup. A song that could not be read comes back with a status and a
 * plain sentence, never an error, so a row can always still be shown.
 */
export function useRoomItemDetails(provider: LibraryProvider, ids: readonly string[]): Readonly<Record<string, ResolvedTrack>> {
  const [details, setDetails] = useState<Readonly<Record<string, ResolvedTrack>>>({});
  const requested = useRef(new Set<string>());
  // Keyed on the ids themselves (the queue array is rebuilt on every live refresh).
  const key = ids.join(",");

  useEffect(() => {
    const wanted = (key === "" ? [] : key.split(",")).filter((id) => !requested.current.has(id));
    if (wanted.length === 0) return;
    for (const id of wanted) requested.current.add(id);

    // A lookup is never abandoned half-way: the ids are already marked as asked.
    (async () => {
      for (let start = 0; start < wanted.length; start += BATCH) {
        const batch = wanted.slice(start, start + BATCH);
        let results: ResolvedTrack[];
        try {
          const data = await getJson<{ results: ResolvedTrack[] }>(`/api/v1/library/resolve?items=${batch.map((id) => `${provider}:${id}`).join(",")}`);
          results = data.results;
        } catch (error) {
          const message = error instanceof Problem ? error.message : "The details could not be read.";
          results = batch.map((id) => ({ provider, providerId: id, status: "unavailable", track: null, message, retryAfterSec: null }));
        }
        setDetails((current) => {
          const next = { ...current };
          for (const result of results) next[result.providerId] = result;
          return next;
        });
      }
    })();
  }, [key, provider]);

  return details;
}
