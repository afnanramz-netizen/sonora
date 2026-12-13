"use client";

import { useCallback, useRef, useState } from "react";

import { Problem, getJson } from "@/features/library/api-client";
import { useUserLive } from "@/features/live-rooms/hooks/use-user-live";
import type { MyInvitation } from "@/lib/rooms/types";

/**
 * Invitations waiting for the signed-in person. The first copy comes from the
 * server with the page; after that the list re-reads itself when the live channel
 * says something changed, when the page comes back into view and on a slow timer.
 */
export function useInvitations(initial: readonly MyInvitation[], viewerId: string) {
  const [invitations, setInvitations] = useState<readonly MyInvitation[]>(initial);
  const [failure, setFailure] = useState<string | null>(null);
  const inFlight = useRef<AbortController | null>(null);

  const reload = useCallback(async () => {
    inFlight.current?.abort();
    const mine = new AbortController();
    inFlight.current = mine;
    try {
      const data = await getJson<{ invitations: MyInvitation[] }>("/api/v1/invitations", mine.signal);
      setInvitations(data.invitations);
      setFailure(null);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setFailure(error instanceof Problem ? error.message : "SONORA could not load your invitations.");
    }
  }, []);

  useUserLive(viewerId, () => void reload());
  return { invitations, failure, reload };
}
