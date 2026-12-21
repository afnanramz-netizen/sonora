/** Small, pure helpers for showing numbers, changes and times. Times are UTC unless a function says otherwise. */
import type { Pair } from "./types";

const GROUPED = new Intl.NumberFormat("en-GB");
export const formatNumber = (value: number): string => GROUPED.format(value);

/** 1,200 → "1.2k", for a chart's axis. */
export function formatCompact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${trim(value / 1_000_000)}M`;
  if (abs >= 10_000) return `${Math.round(value / 1000)}k`;
  if (abs >= 1_000) return `${trim(value / 1000)}k`;
  return String(Math.round(value));
}
const trim = (n: number) => String(Math.round(n * 10) / 10);

/** 95 → "1 h 35 min". */
export function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${formatNumber(minutes)} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${formatNumber(h)} h` : `${formatNumber(h)} h ${m} min`;
}

export type Change =
  | { readonly kind: "none" }
  /** There was nothing before, so a percentage means nothing. */
  | { readonly kind: "from_zero"; readonly current: number }
  | { readonly kind: "flat" }
  | { readonly kind: "up" | "down"; readonly percent: number; readonly difference: number };

/** How this period compares with the one before it. Nothing is claimed unless the earlier period really existed. */
export function compare(pair: Pair, hasPrevious: boolean): Change {
  if (!hasPrevious) return { kind: "none" };
  const { current, previous } = pair;
  if (current === previous) return { kind: "flat" };
  if (previous === 0) return { kind: "from_zero", current };
  const difference = current - previous;
  return { kind: difference > 0 ? "up" : "down", percent: Math.round((Math.abs(difference) / previous) * 100), difference };
}

export function describeChange(change: Change, phrase: string): string | null {
  switch (change.kind) {
    case "none":
      return null;
    case "flat":
      return `No change from ${phrase}`;
    case "from_zero":
      return `Up from none in ${phrase}`;
    case "up":
      return `${change.percent >= 1000 ? ">999" : change.percent}% more than ${phrase}`;
    case "down":
      return `${change.percent}% fewer than ${phrase}`;
  }
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n: number) => String(n).padStart(2, "0");

/** "21 Dec" (a day) or "17:00" (an hour), in UTC. */
export function pointLabel(isoTime: string, bucket: "hour" | "day"): string {
  const d = new Date(isoTime);
  return bucket === "hour" ? `${two(d.getUTCHours())}:00` : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** "Sun 21 Dec, 17:00 UTC" or "Sun 21 Dec", for a tooltip. */
export function pointTitle(isoTime: string, bucket: "hour" | "day"): string {
  const d = new Date(isoTime);
  const day = `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return bucket === "hour" ? `${day}, ${two(d.getUTCHours())}:00 UTC` : day;
}

export const hourRange = (hour: number): string => `${two(hour)}:00–${two((hour + 1) % 24)}:00 UTC`;

/** "just now", "5 min ago", "3 h ago", "2 d ago", then a date. `now` is passed in so the same text can be drawn on the server and in the browser. */
export function relativeTime(isoTime: string, now: number): string {
  const seconds = Math.round((now - Date.parse(isoTime)) / 1000);
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 14) return `${days} d ago`;
  const d = new Date(isoTime);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** The greeting for a local hour (0 to 23). */
export function greeting(hour: number): string {
  if (hour < 5) return "Good night";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

/** "Sunday, 21 December 2026" in the browser's own time zone. */
export function longDate(date: Date): string {
  return date.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}
