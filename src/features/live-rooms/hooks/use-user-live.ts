"use client";

import { useEffect, useRef, useState } from "react";

import { useLiveConfig } from "./live-config";
import { listenToTopic } from "./live-topics";

export type UserLiveStatus = "connecting" | "live" | "polling";

const DEBOUNCE_MS = 250;
const LIVE_SAFETY_NET_MS = 45_000;
const POLLING_MS = 10_000;

/**
 * (The optional third argument picks the person's other private channel, "feed:<id>",
 * which only ever says "something new may be waiting in your feed".)
 *
 * Calls `onChange` whenever something about the signed-in person changes: a friend
 * request, a new friend, a room invitation. The database sends a "something
 * changed" message to the person's own private channel "user:<id>" (nobody else
 * can join it); the message carries no private details, and the page then
 * re-reads what it shows. Missed messages are harmless: the page also re-reads
 * when it comes back into view and on a slow timer (faster if the live channel
 * is unavailable), so a failure only delays an update.
 */
export function useUserLive(userId: string, onChange: () => void, channel: "user" | "feed" = "user"): UserLiveStatus {
  const config = useLiveConfig();
  const [status, setStatus] = useState<UserLiveStatus>(config ? "connecting" : "polling");
  const latest = useRef(onChange);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    latest.current = onChange;
  });

  useEffect(() => {
    if (!config) return;
    let active = true;
    const changed = () => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => latest.current(), DEBOUNCE_MS);
    };

    // Shares the channel (and this tab's one live connection) with every other part of the page that listens to it.
    const stop = listenToTopic(config, `${channel}:${userId}`, {
      onMessage: changed,
      onState: (state) => {
        if (!active) return;
        if (state === "SUBSCRIBED") {
          setStatus("live");
          changed(); // catch up on anything missed while joining
        } else if (state === "CHANNEL_ERROR" || state === "TIMED_OUT" || state === "CLOSED") {
          setStatus("polling");
        }
      },
    });

    return () => {
      active = false;
      window.clearTimeout(timer.current);
      stop();
    };
  }, [config, userId, channel]);

  useEffect(() => {
    const every = status === "live" ? LIVE_SAFETY_NET_MS : POLLING_MS;
    const tick = () => {
      if (!document.hidden) latest.current();
    };
    const interval = window.setInterval(tick, every);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("online", tick);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("online", tick);
    };
  }, [status]);

  return status;
}
