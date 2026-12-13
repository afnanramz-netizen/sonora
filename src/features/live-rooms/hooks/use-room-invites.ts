"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";

import { Problem, getJson } from "@/features/library/api-client";
import type { InviteLinkItem, RoomInvitationItem } from "@/lib/rooms/types";
import type { FriendsOverview } from "@/types/friends";

export interface InvitesState {
  readonly phase: "loading" | "ready" | "failed";
  readonly invitations: readonly RoomInvitationItem[];
  readonly links: readonly InviteLinkItem[];
  readonly friends: FriendsOverview["friends"];
  readonly failure: string | null;
}

const INITIAL: InvitesState = { phase: "loading", invitations: [], links: [], friends: [], failure: null };

type Action =
  | { type: "loading" }
  | { type: "loaded"; invitations: readonly RoomInvitationItem[]; links: readonly InviteLinkItem[]; friends: FriendsOverview["friends"] }
  | { type: "failed"; message: string };

function reducer(state: InvitesState, action: Action): InvitesState {
  switch (action.type) {
    case "loading":
      return state.phase === "ready" ? state : INITIAL;
    case "loaded":
      return { phase: "ready", invitations: action.invitations, links: action.links, friends: action.friends, failure: null };
    case "failed":
      return { ...state, phase: "failed", failure: action.message };
  }
}

/**
 * What the invite window shows: invitations sent from the room, its links (never
 * their tokens) and the viewer's friends. Loaded when the window opens and
 * re-read after every change, so the lists always match the database.
 */
export function useRoomInvites(roomId: string, enabled: boolean) {
  const [state, dispatch] = useReducer(reducer, INITIAL);
  const controller = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    controller.current?.abort();
    const mine = new AbortController();
    controller.current = mine;
    dispatch({ type: "loading" });
    try {
      const [sent, friends] = await Promise.all([
        getJson<{ invitations: RoomInvitationItem[]; links: InviteLinkItem[] }>(`/api/v1/rooms/${roomId}/invites`, mine.signal),
        getJson<FriendsOverview>("/api/v1/friends", mine.signal),
      ]);
      dispatch({ type: "loaded", invitations: sent.invitations, links: sent.links, friends: friends.friends });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      dispatch({ type: "failed", message: error instanceof Problem ? error.message : "SONORA could not load the invitations." });
    }
  }, [roomId]);

  useEffect(() => {
    if (!enabled) return;
    void load();
    return () => controller.current?.abort();
  }, [enabled, load]);

  return { state, reload: load };
}
