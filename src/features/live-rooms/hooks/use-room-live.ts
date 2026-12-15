"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { mergeSnapshot, newerPlayback } from "@/lib/rooms/merge";
import { dropChannel, openLiveConnection, type LiveConfig } from "./live-client";
import {
  RECONNECT_GIVE_UP_MS,
  safetyNetIntervalMs,
  statusAfterChannelState,
  statusAfterGiveUp,
  type LiveStatus,
} from "./live-status";
import { reportError } from "@/lib/observability/report";
import { toLivePlayback, type PlaybackRow } from "@/lib/rooms/mappers";
import type { LivePlayback, RoomSnapshot } from "@/lib/rooms/types";

export type { LiveStatus };

export type RoomLiveConfig = LiveConfig;

const LIVE_SAFETY_NET_MS = 30_000;
const POLLING_MS = 3_000;
const REFETCH_DEBOUNCE_MS = 250;

function isPlaybackRecord(value: unknown): value is PlaybackRow {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    "revision" in record && "status" in record && "position_ms" in record && "anchor_server_time_ms" in record
  );
}

/**
 * Keeps one room up to date.
 *
 * The database is the source of truth. This page joins the room's PRIVATE live
 * channel (Supabase Realtime Broadcast) so changes arrive within moments, but
 * it never relies on it: it re-reads the whole room when it joins, whenever the
 * page becomes visible again, on a slow timer while live, and every few seconds
 * if the live channel is unavailable. Late, repeated or out-of-order updates
 * are harmless (src/lib/rooms/merge.ts).
 */
export function useRoomLive(initial: RoomSnapshot, config: RoomLiveConfig | null, viewerId: string) {
  const roomId = initial.room.id;
  const [snapshot, setSnapshot] = useState<RoomSnapshot>(initial);
  /**
   * Who has the room open right now (Realtime Presence). This only DECORATES the
   * member list: who is a member comes from the database, never from here, so a
   * stale or forged presence entry cannot add, remove or promote anyone.
   */
  const [onlineIds, setOnlineIds] = useState<ReadonlySet<string>>(() => new Set());
  const [status, setStatus] = useState<LiveStatus>(config ? "connecting" : "polling");
  const [removed, setRemoved] = useState(false);
  const refetchTimer = useRef<number | undefined>(undefined);
  /** Set once the channel has worked, so a later drop reads "reconnecting", not "polling". */
  const everLive = useRef(false);
  const giveUpTimer = useRef<number | undefined>(undefined);

  const refetch = useCallback(async (): Promise<boolean> => {
    try {
      const response = await fetch(`/api/v1/rooms/${roomId}/snapshot`, { cache: "no-store" });
      const body = (await response.json()) as
        | { ok: true; data: { snapshot: RoomSnapshot } }
        | { ok: false; error: { code: string } };
      if (body.ok) {
        setSnapshot((current) => mergeSnapshot(current, body.data.snapshot));
        return true;
      }
      // Not found now although we were in: removed from the room, or it was deleted.
      if (body.error.code === "not_found") setRemoved(true);
    } catch {
      // offline or a hiccup: the next attempt will catch up
    }
    return false;
  }, [roomId]);

  const scheduleRefetch = useCallback(() => {
    window.clearTimeout(refetchTimer.current);
    refetchTimer.current = window.setTimeout(() => void refetch(), REFETCH_DEBOUNCE_MS);
  }, [refetch]);

  /** Use an answer we already have (for example from our own command) at once. */
  const applyPlayback = useCallback((playback: LivePlayback) => {
    setSnapshot((current) => ({ ...current, playback: newerPlayback(current.playback, playback) }));
  }, []);

  // The live channel.
  useEffect(() => {
    if (!config) return;
    let disposed = false;
    let cleanup = () => {};

    (async () => {
      const connection = await openLiveConnection({ ...config, viewerId });
      if (disposed) {
        connection.close();
        return;
      }

      // An earlier copy of this room's channel may still be shutting down on the shared connection.
      await dropChannel(connection.client, `room:${roomId}`);
      if (disposed) {
        connection.close();
        return;
      }

      // The presence key is the person's id: two tabs of one person count once,
      // and a tab that reconnects replaces its own old entry instead of adding one.
      const channel = connection.client
        .channel(`room:${roomId}`, { config: { private: true, presence: { key: viewerId } } })
        .on("broadcast", { event: "*" }, (message) => {
          const payload = (message as { payload?: { table?: unknown; record?: unknown } }).payload;
          if (payload?.table === "room_playback_state" && isPlaybackRecord(payload.record)) {
            applyPlayback(toLivePlayback(payload.record));
          } else {
            scheduleRefetch();
          }
        })
        .on("presence", { event: "sync" }, () => {
          if (!disposed) setOnlineIds(new Set(Object.keys(channel.presenceState())));
        })
        .subscribe((state) => {
          if (disposed) return;
          window.clearTimeout(giveUpTimer.current);
          if (state === "SUBSCRIBED") {
            everLive.current = true;
            setStatus("live");
            // Announce this tab each time the channel is (re)joined, so a reconnect shows us again.
            void channel.track({ at: Date.now() });
            void refetch(); // catch up on anything missed while joining
          } else if (state === "CHANNEL_ERROR" || state === "TIMED_OUT" || state === "CLOSED") {
            setStatus((current) => statusAfterChannelState(state, everLive.current, current));
            setOnlineIds(new Set());
            // A first join that failed outright is worth knowing about (one report per page, however often it repeats).
            if (!everLive.current) reportError(new Error("live_channel_failed"), "room.live", { state });
            // The library keeps trying to rejoin; if it has not worked soon, say so honestly (and tell the logs).
            giveUpTimer.current = window.setTimeout(() => {
              setStatus(statusAfterGiveUp);
              reportError(new Error("live_channel_gave_up"), "room.live", { state, everLive: everLive.current });
            }, RECONNECT_GIVE_UP_MS);
          }
        });

      cleanup = () => {
        void channel.untrack();
        connection.close();
      };
    })().catch(() => {
      if (!disposed) setStatus("polling");
    });

    return () => {
      disposed = true;
      window.clearTimeout(refetchTimer.current);
      window.clearTimeout(giveUpTimer.current);
      cleanup();
    };
  }, [roomId, config, viewerId, applyPlayback, scheduleRefetch, refetch]);

  // The safety net: a timer, and a re-read whenever the page comes back.
  useEffect(() => {
    const every = safetyNetIntervalMs(status, LIVE_SAFETY_NET_MS, POLLING_MS);
    const timer = window.setInterval(() => {
      if (!document.hidden) void refetch();
    }, every);
    const onVisible = () => {
      if (!document.hidden) void refetch();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onVisible);
    };
  }, [status, refetch]);

  return { snapshot, status, removed, onlineIds, refetch, applyPlayback };
}
