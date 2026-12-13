"use client";

import { useSyncExternalStore } from "react";

import { formatDate, formatRelativeMinutes, formatUpcoming } from "@/lib/format";

const subscribe = (callback: () => void) => {
  const id = window.setInterval(callback, 30_000);
  return () => window.clearInterval(id);
};
const currentMinute = () => Math.floor(Date.now() / 60_000);

/**
 * "5m ago" or "in 5m", kept current. The server cannot know the visitor's clock, so the
 * first paint (and the server's) is the plain date; the relative wording takes
 * over as soon as the page is running in the browser. That keeps the server and
 * browser text identical, so nothing flickers or mismatches.
 */
export function RelativeTime({ iso, className }: { iso: string; className?: string }) {
  const minuteNow = useSyncExternalStore(subscribe, currentMinute, () => 0);
  const then = Date.parse(iso);
  const delta = minuteNow - Math.floor(then / 60_000); // minutes since; negative means still to come
  const text = minuteNow === 0 || Number.isNaN(then) ? formatDate(iso) : delta >= 0 ? formatRelativeMinutes(delta) : formatUpcoming(-delta);
  return (
    <time dateTime={iso} className={className} suppressHydrationWarning>
      {text}
    </time>
  );
}
