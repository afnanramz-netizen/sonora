"use client";

import { useEffect, useSyncExternalStore } from "react";

import type { LiveStatus } from "@/features/live-rooms/hooks/live-status";
import type { RoomLiveConfig } from "@/features/live-rooms/hooks/use-room-live";
import type { ScreenController } from "@/features/screen/screen-controller";
import type { VoiceController } from "@/features/voice/voice-controller";
import type { LivePlayback, RoomSnapshot } from "@/lib/rooms/types";

import { useRoomSessionStore } from "./room-session-provider";
import type { RoomVideoView } from "./store";

const NO_ONE_ONLINE: ReadonlySet<string> = new Set();
const NEVER = async () => false;
const NOTHING: (playback: LivePlayback) => void = () => {};

export interface RoomSessionHandle {
  readonly snapshot: RoomSnapshot;
  readonly status: LiveStatus;
  readonly removed: boolean;
  readonly onlineIds: ReadonlySet<string>;
  readonly refetch: () => Promise<boolean>;
  readonly applyPlayback: (playback: LivePlayback) => void;
  readonly clock: { readonly ready: boolean; readonly serverNow: () => number };
  /** The member's YouTube player for this room; null for other sources, and until the session has started. */
  readonly video: RoomVideoView | null;
  /** The room's voice controller; null until the session has started. */
  readonly voice: VoiceController | null;
  /** The room's screen sharing; null until the session has started. */
  readonly screen: ScreenController | null;
  /** Hands the session the empty box the video should sit over. */
  readonly registerSlot: (element: HTMLElement | null) => void;
  /** False for the first moment after the page opens, while the shell starts the session. */
  readonly attached: boolean;
}

/**
 * What the room's page uses instead of keeping the room current itself. It tells
 * the app shell "this room's page is open" and then shows what the shell runs. The
 * page can come and go; the session carries on until the person leaves the room.
 * Until the session has started (one frame), it shows the server's first picture.
 */
export function useRoomSession(initial: RoomSnapshot, live: RoomLiveConfig | null, viewerId: string): RoomSessionHandle {
  const store = useRoomSessionStore();
  const roomId = initial.room.id;

  useEffect(() => {
    store.enter({ roomId, initial, live, viewerId });
  }, [store, roomId, initial, live, viewerId]);

  const published = useSyncExternalStore(store.subscribe, store.getPublished, () => null);

  if (published && published.roomId === roomId) {
    return {
      snapshot: published.view.snapshot,
      status: published.view.status,
      removed: published.view.removed,
      onlineIds: published.view.onlineIds,
      refetch: published.view.refetch,
      applyPlayback: published.view.applyPlayback,
      clock: published.view.clock,
      video: published.video,
      voice: published.voice,
      screen: published.screen,
      registerSlot: store.registerSlot,
      attached: true,
    };
  }

  return {
    snapshot: initial,
    status: live ? "connecting" : "polling",
    removed: false,
    onlineIds: NO_ONE_ONLINE,
    refetch: NEVER,
    applyPlayback: NOTHING,
    clock: { ready: false, serverNow: Date.now },
    video: null,
    voice: null,
    screen: null,
    registerSlot: store.registerSlot,
    attached: false,
  };
}
