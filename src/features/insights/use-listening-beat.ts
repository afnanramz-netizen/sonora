"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { openLiveConnection, type LiveConnection } from "@/features/live-rooms/hooks/live-client";
import { useLiveConfig } from "@/features/live-rooms/hooks/live-config";

/** How often a page that is playing says "still here". The database credits real elapsed time, never more. */
export const BEAT_INTERVAL_MS = 30_000;

const subscribeVisibility = (notify: () => void) => {
  document.addEventListener("visibilitychange", notify);
  return () => document.removeEventListener("visibilitychange", notify);
};
const pageVisible = () => document.visibilityState === "visible";

/**
 * Tells SONORA that this page is in a room and playing, so listening time can be
 * counted. It sends only: which room, this page's own random id, "my player is
 * playing", "this page is visible" and (Spotify) which song. It never sends minutes
 * or totals: the database credits only the real time between two heartbeats and
 * refuses anything else (see migration 14). Every failure is silent: counting
 * listening must never get in the way of listening.
 *
 * `active` must already mean "the player really is playing" (and, for a YouTube
 * room, "following the room"). A hidden page earns nothing, so no heartbeat is
 * sent for it.
 */
export function useListeningBeat({ roomId, active, trackId = null, enabled = true }: { roomId: string; active: boolean; trackId?: string | null; enabled?: boolean }): void {
  const config = useLiveConfig();
  const visible = useSyncExternalStore(subscribeVisibility, pageVisible, () => true);
  // One random id per open page; it lets the database tell a second tab from this one.
  const [sessionId] = useState(() => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : ""));
  const connection = useRef<Promise<LiveConnection | null> | null>(null);
  const latest = useRef({ trackId });
  const unavailable = useRef(false);

  useEffect(() => {
    latest.current = { trackId };
  });

  const good = enabled && active && visible && sessionId !== "" && config !== null;

  useEffect(() => {
    if (!config || sessionId === "") return;

    const send = async (playing: boolean) => {
      if (unavailable.current) return;
      try {
        connection.current ??= openLiveConnection(config).catch(() => null);
        const live = await connection.current;
        if (!live) {
          connection.current = null;
          return;
        }
        const { error } = await live.client.rpc("listening_heartbeat", {
          p_room_id: roomId,
          p_session_id: sessionId,
          p_playing: playing,
          p_visible: pageVisible(),
          p_track: latest.current.trackId,
        });
        // A server without the listening update (or a room this person has left) is not worth asking again from this page.
        if (error && (error.code === "PGRST202" || error.code === "42883" || error.code === "42501")) unavailable.current = true;
      } catch {
        // Silent on purpose.
      }
    };

    if (!good) return;
    void send(true);
    const timer = window.setInterval(() => void send(true), BEAT_INTERVAL_MS);
    return () => {
      window.clearInterval(timer);
      // Stopped, hidden or left: say so at once, so a pause is never credited as listening.
      void send(false);
    };
  }, [config, roomId, sessionId, good]);

  // The connection is closed when the page that opened it goes away.
  useEffect(
    () => () => {
      const pending = connection.current;
      connection.current = null;
      void pending?.then((live) => live?.close());
    },
    [],
  );
}
