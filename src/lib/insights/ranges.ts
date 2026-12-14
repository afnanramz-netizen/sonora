import { RANGE_PRESETS, type InsightsRange, type RangePreset } from "./types";

/**
 * Dates here are plain "YYYY-MM-DD" text in the person's own time zone. Nothing
 * below uses the computer's own clock or zone: the only "today" is the one the
 * caller passes in, so a page and a test always agree.
 */

const DAY_MS = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The longest range the database will answer. */
export const MAX_RANGE_DAYS = 366;

export function isIsoDay(value: unknown): value is string {
  if (typeof value !== "string" || !DATE.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

const toTime = (day: string) => Date.parse(`${day}T00:00:00Z`);
const toDay = (time: number) => new Date(time).toISOString().slice(0, 10);

export function addDays(day: string, count: number): string {
  return toDay(toTime(day) + count * DAY_MS);
}

/** How many days the range holds, both ends included. */
export function daysBetween(from: string, to: string): number {
  return Math.round((toTime(to) - toTime(from)) / DAY_MS) + 1;
}

/** Today's date in a time zone, as "YYYY-MM-DD". An unknown zone means UTC. */
export function todayIn(zone: string | null, now: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: zone ?? "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
    return isIsoDay(parts) ? parts : toDay(now.getTime());
  } catch {
    return toDay(now.getTime());
  }
}

export function presetRange(preset: Exclude<RangePreset, "custom">, today: string): InsightsRange {
  switch (preset) {
    case "7d":
      return { preset, from: addDays(today, -6), to: today };
    case "30d":
      return { preset, from: addDays(today, -29), to: today };
    case "year":
      return { preset, from: addDays(today, -(MAX_RANGE_DAYS - 1)), to: today };
    case "month":
      return { preset, from: `${today.slice(0, 7)}-01`, to: today };
    case "lastmonth": {
      const firstOfThis = `${today.slice(0, 7)}-01`;
      const to = addDays(firstOfThis, -1);
      return { preset, from: `${to.slice(0, 7)}-01`, to };
    }
  }
}

function isPreset(value: string | null | undefined): value is Exclude<RangePreset, "custom"> {
  return value !== null && value !== undefined && (RANGE_PRESETS as readonly string[]).includes(value);
}

/**
 * Reads the range from a page address. Anything odd falls back to "the last 7
 * days" (never an error), and nothing odd reaches the database: both dates must be
 * real dates, in order, not in the future, and at most 366 days apart.
 */
export function parseRange(params: { get(name: string): string | null }, today: string): InsightsRange {
  const preset = params.get("range");
  if (isPreset(preset)) return presetRange(preset, today);

  const from = params.get("from");
  const to = params.get("to");
  if (isIsoDay(from) && isIsoDay(to) && from <= to && to <= today && daysBetween(from, to) <= MAX_RANGE_DAYS) {
    return { preset: "custom", from, to };
  }
  return presetRange("7d", today);
}

/** The address query for a range: presets are named, anything else is two dates. */
export function rangeSearch(range: InsightsRange): string {
  return range.preset === "custom" ? `?from=${range.from}&to=${range.to}` : `?range=${range.preset}`;
}

export const PRESET_LABEL: Record<Exclude<RangePreset, "custom">, string> = {
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  month: "This month",
  lastmonth: "Last month",
  year: "Last 12 months",
};

/** "Under a minute", "34 min", "2 h 05 min", "1 d 3 h". Never rounds a real amount up to a bigger unit. */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  if (total === 0) return "0 min";
  if (total < 60) return "Under a minute";
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ${String(minutes % 60).padStart(2, "0")} min`;
  return `${Math.floor(hours / 24)} d ${hours % 24} h`;
}

/** The same amount as formatDuration, split into big numbers and small units for the headline. */
export function durationParts(seconds: number): { value: string; unit: string }[] {
  const total = Math.max(0, Math.floor(seconds));
  if (total === 0) return [{ value: "0", unit: "min" }];
  if (total < 60) return [{ value: "<1", unit: "min" }];
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return [{ value: String(minutes), unit: "min" }];
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return [{ value: String(hours), unit: "h" }, { value: String(minutes % 60).padStart(2, "0"), unit: "min" }];
  return [{ value: String(Math.floor(hours / 24)), unit: "d" }, { value: String(hours % 24), unit: "h" }];
}

/** Change against the period before, as a whole percent. Null when there is nothing before to compare with. */
export function percentChange(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

/** Groups many days into at most `maxBars` bars (by whole weeks or longer), so a long range stays readable. */
export function bucketDays(days: readonly { day: string; seconds: number }[], maxBars = 40): { from: string; to: string; seconds: number }[] {
  if (days.length === 0) return [];
  const size = Math.max(1, Math.ceil(days.length / maxBars));
  const buckets: { from: string; to: string; seconds: number }[] = [];
  for (let start = 0; start < days.length; start += size) {
    const slice = days.slice(start, start + size);
    buckets.push({ from: slice[0]!.day, to: slice[slice.length - 1]!.day, seconds: slice.reduce((sum, entry) => sum + entry.seconds, 0) });
  }
  return buckets;
}

/** "Mon 8 Dec" for a day, in English, without touching the computer's zone. */
export function formatDay(day: string): string {
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
}

export function formatRangeLabel(range: InsightsRange): string {
  const short = (day: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
  return range.from === range.to ? short(range.from) : `${short(range.from)} to ${short(range.to)}`;
}
