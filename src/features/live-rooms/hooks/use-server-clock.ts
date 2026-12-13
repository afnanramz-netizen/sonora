"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { estimateClockOffset, type ClockSample } from "@/lib/music/sources/follow";

const SAMPLES = 5;
const RESYNC_MS = 5 * 60_000;

/**
 * How far this device's clock is from the server's, measured by asking
 * /api/v1/playback/clock a few times and trusting the quickest answer. Shared
 * playback is stored against SERVER time, so this is what lets each device work
 * out "where should the video be right now".
 */
export function useServerClock(enabled = true) {
  const offsetRef = useRef(0);
  const [info, setInfo] = useState<{ ready: boolean; roundTripMs: number | null }>({ ready: false, roundTripMs: null });

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    async function measure() {
      const samples: ClockSample[] = [];
      for (let i = 0; i < SAMPLES && !cancelled; i++) {
        const clientSentMs = Date.now();
        try {
          const response = await fetch("/api/v1/playback/clock", { cache: "no-store" });
          const body = (await response.json()) as { serverNowMs?: unknown };
          const clientReceivedMs = Date.now();
          if (typeof body.serverNowMs === "number") {
            samples.push({ clientSentMs, serverMs: body.serverNowMs, clientReceivedMs });
          }
        } catch {
          // a missed sample is fine; the others still count
        }
        await new Promise((resolve) => window.setTimeout(resolve, 150));
      }
      const estimate = estimateClockOffset(samples);
      if (estimate && !cancelled) {
        offsetRef.current = estimate.offsetMs;
        setInfo({ ready: true, roundTripMs: Math.round(estimate.roundTripMs) });
      }
    }

    void measure();
    const timer = window.setInterval(() => void measure(), RESYNC_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [enabled]);

  /** The server's time right now, as best this device can tell. */
  const serverNow = useCallback(() => Date.now() + offsetRef.current, []);

  return { ready: info.ready, roundTripMs: info.roundTripMs, serverNow };
}
