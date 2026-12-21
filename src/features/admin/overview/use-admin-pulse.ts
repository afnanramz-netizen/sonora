"use client";

import { useEffect, useRef, useState } from "react";

import { useLiveConfig } from "@/features/live-rooms/hooks/live-config";
import { listenToTopic } from "@/features/live-rooms/hooks/live-topics";

/** "connecting": joining. "live": this page is joined and hears the database. "offline": it could not join (the page asks on a timer instead). */
export type PulseStatus = "connecting" | "live" | "offline";

const DEBOUNCE_MS = 700;

/**
 * Listens to the private channel "admin:activity", where the database says "something happened" (a new member, room,
 * playlist, join, song or closed room). Only administrators may join it and nothing can be sent on it from a browser.
 * The message carries no details; `onPing` is called (after a short pause, so a burst makes one call) and the page asks the
 * database again for what it shows. Many parts of a page may listen: Supabase gives one channel per name, so they share it
 * (see live-topics.ts), and it is left when the last one leaves.
 */
export function useAdminPulse(onPing: () => void): PulseStatus {
  const config = useLiveConfig();
  const [status, setStatus] = useState<PulseStatus>(config ? "connecting" : "offline");
  const latest = useRef(onPing);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    latest.current = onPing;
  });

  useEffect(() => {
    if (!config) return;
    let active = true;
    const stop = listenToTopic(config, "admin:activity", {
      onMessage: () => {
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => latest.current(), DEBOUNCE_MS);
      },
      onState: (state) => {
        if (!active) return;
        if (state === "SUBSCRIBED") setStatus("live");
        else if (state === "CHANNEL_ERROR" || state === "TIMED_OUT" || state === "CLOSED") setStatus("offline");
      },
    });
    return () => {
      active = false;
      window.clearTimeout(timer.current);
      stop();
    };
  }, [config]);

  return status;
}
