/** Display helpers for numbers and time. Pure, so they are unit tested. */

/** 225 -> "3:45". Negative or invalid input shows "0:00". */
export function formatDuration(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) && totalSeconds > 0 ? Math.floor(totalSeconds) : 0;
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

/** 2400 -> "2.4K", 1_800_000 -> "1.8M", 950 -> "950". */
export function formatCount(value: number): string {
  if (!Number.isFinite(value) || value < 0) return "0";
  if (value < 1000) return String(Math.floor(value));
  const units = [
    { limit: 1_000_000_000, suffix: "B" },
    { limit: 1_000_000, suffix: "M" },
    { limit: 1_000, suffix: "K" },
  ] as const;
  for (const { limit, suffix } of units) {
    if (value >= limit) {
      const scaled = value / limit;
      const text = scaled >= 100 ? Math.round(scaled).toString() : scaled.toFixed(1).replace(/\.0$/, "");
      return `${text}${suffix}`;
    }
  }
  return String(value);
}

/** 0 -> "just now", 5 -> "5m ago", 90 -> "1h ago", 3000 -> "2d ago". */
export function formatRelativeMinutes(minutesAgo: number): string {
  if (!Number.isFinite(minutesAgo) || minutesAgo < 1) return "just now";
  if (minutesAgo < 60) return `${Math.floor(minutesAgo)}m ago`;
  const hours = minutesAgo / 60;
  if (hours < 24) return `${Math.floor(hours)}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

/** 0 -> "in under a minute", 5 -> "in 5m", 90 -> "in 1h", 3000 -> "in 2d". */
export function formatUpcoming(minutesAhead: number): string {
  if (!Number.isFinite(minutesAhead) || minutesAhead < 1) return "in under a minute";
  if (minutesAhead < 60) return `in ${Math.ceil(minutesAhead)}m`;
  const hours = minutesAhead / 60;
  if (hours < 24) return `in ${Math.ceil(hours)}h`;
  return `in ${Math.ceil(hours / 24)}d`;
}

/** "Alex Rivera" -> "AR". Falls back to "?" for an empty name. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}

/** Greeting for the dashboard from an hour of the day (0-23). */
export function greetingForHour(hour: number): string {
  if (hour >= 5 && hour < 12) return "Good morning";
  if (hour >= 12 && hour < 18) return "Good afternoon";
  return "Good evening";
}

const DATE_FORMAT = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/**
 * "Dec 13, 2026". Written in UTC on purpose: the server and the browser then draw
 * the same text, so a page never flickers between two dates near midnight.
 */
export function formatDate(iso: string): string {
  const time = Date.parse(iso);
  return Number.isNaN(time) ? "" : DATE_FORMAT.format(time);
}
