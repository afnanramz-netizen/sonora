"use client";

import { useCallback, useRef, useState } from "react";

import { Problem, getJson } from "@/features/library/api-client";
import { useUserLive, type UserLiveStatus } from "@/features/live-rooms/hooks/use-user-live";
import type { FriendsOverview } from "@/types/friends";

/**
 * The friends list. The first copy comes from the server with the page; after
 * that the list re-reads itself whenever the live channel says something changed
 * (and on a slow timer, and when the page comes back into view).
 */
export function useFriends(initial: FriendsOverview, viewerId: string) {
  const [overview, setOverview] = useState<FriendsOverview>(initial);
  const [failure, setFailure] = useState<string | null>(null);
  const inFlight = useRef<AbortController | null>(null);

  const reload = useCallback(async () => {
    inFlight.current?.abort();
    const mine = new AbortController();
    inFlight.current = mine;
    try {
      setOverview(await getJson<FriendsOverview>("/api/v1/friends", mine.signal));
      setFailure(null);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setFailure(error instanceof Problem ? error.message : "SONORA could not load your friends.");
    }
  }, []);

  const live: UserLiveStatus = useUserLive(viewerId, () => void reload());
  return { overview, failure, reload, live };
}
