"use client";

import { useEffect, useRef } from "react";

/**
 * Calls `onChange(itemId)` when the room moves to a different song, after the
 * first one this page sees (opening a room is not a "change"). A song that ends
 * the room's queue (no song loaded) is not announced.
 */
export function useSongChange(itemId: string | null, onChange: (itemId: string) => void) {
  const seen = useRef<string | null | undefined>(undefined);
  const callback = useRef(onChange);
  useEffect(() => {
    callback.current = onChange;
  });
  useEffect(() => {
    if (seen.current === undefined) {
      seen.current = itemId;
      return;
    }
    if (seen.current === itemId) return;
    seen.current = itemId;
    if (itemId !== null) callback.current(itemId);
  }, [itemId]);
}
