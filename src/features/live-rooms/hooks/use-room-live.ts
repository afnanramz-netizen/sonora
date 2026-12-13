"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { mergeSnapshot, newerPlayback } from "@/lib/rooms/merge";
import { toLivePlayback, type PlaybackRow } from "@/lib/rooms/mappers";
import type { LivePlayback, RoomSnapshot } from "@/lib/rooms/types";

export type LiveStatus =
  /** Joining the live channel. */
  | "connecting"
  /** Updates arrive as they happen. */
  | "live"
  /** The live channel is not available: the page re-reads the room every few seconds instead. */
  | "polling";

export interface RoomLiveConfig {
  readonly supabaseUrl: string;
  readonly publishableKey: string;
}

const LIVE_SAFETY_NET_MS = 30_000;
const POLLING_MS = 3_000;
const REFETCH_DEBOUNCE_MS = 250;
const TOKEN_MARGIN_MS = 5 * 60_000;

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
export function useRoomLive(initial: RoomSnapshot, config: RoomLiveConfig | null) {
  const roomId = initial.room.id;
  const [snapshot, setSnapshot] = useState<RoomSnapshot>(initial);
  const [status, setStatus] = useState<LiveStatus>(config ? "connecting" : "polling");
  const [removed, setRemoved] = useState(false);
  const refetchTimer = useRef<number | undefined>(undefined);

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
      let cached: { token: string; expiresAt: number } | null = null;
      const getToken = async (): Promise<string> => {
        if (cached && cached.expiresAt - Date.now() > TOKEN_MARGIN_MS) return cached.token;
        const response = await fetch("/api/v1/realtime/token", { cache: "no-store" });
        const body = (await response.json()) as
          | { ok: true; data: { accessToken: string; expiresAt: number } }
          | { ok: false };
        if (!body.ok) throw new Error("no live token");
        cached = { token: body.data.accessToken, expiresAt: body.data.expiresAt };
        return cached.token;
      };

      const { createClient } = await import("@supabase/supabase-js");
      if (disposed) return;
      const client = createClient(config.supabaseUrl, config.publishableKey, {
        accessToken: getToken,
        realtime: { params: { eventsPerSecond: 5 } },
      });

      // Hand the token over before joining, so the private channel is authorised.
      await client.realtime.setAuth(await getToken());
      if (disposed) {
        void client.realtime.disconnect();
        return;
      }

      const channel = client
        .channel(`room:${roomId}`, { config: { private: true } })
        .on("broadcast", { event: "*" }, (message) => {
          const payload = (message as { payload?: { table?: unknown; record?: unknown } }).payload;
          if (payload?.table === "room_playback_state" && isPlaybackRecord(payload.record)) {
            applyPlayback(toLivePlayback(payload.record));
          } else {
            scheduleRefetch();
          }
        })
        .subscribe((state) => {
          if (disposed) return;
          if (state === "SUBSCRIBED") {
            setStatus("live");
            void refetch(); // catch up on anything missed while joining
          } else if (state === "CHANNEL_ERROR" || state === "TIMED_OUT" || state === "CLOSED") {
            setStatus("polling");
          }
        });

      cleanup = () => {
        void client.removeChannel(channel);
        void client.realtime.disconnect();
      };
    })().catch(() => {
      if (!disposed) setStatus("polling");
    });

    return () => {
      disposed = true;
      window.clearTimeout(refetchTimer.current);
      cleanup();
    };
  }, [roomId, config, applyPlayback, scheduleRefetch, refetch]);

  // The safety net: a timer, and a re-read whenever the page comes back.
  useEffect(() => {
    const every = status === "live" ? LIVE_SAFETY_NET_MS : POLLING_MS;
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

  return { snapshot, status, removed, refetch, applyPlayback };
}
