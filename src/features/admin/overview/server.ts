import "server-only";

/**
 * What the Overview asks the database, as the signed-in administrator. Every question goes through one of
 * migration 25's functions, which check the person's role again; nothing here reads a table directly and nothing
 * uses an elevated key.
 */
import { ask } from "../data";
import { parseActivityEvent, parseLiveRoom, parseOverview } from "./shape";
import type { ActivityPage, Loaded, LiveRoomsPage, Overview, Range } from "./types";

export const LIVE_ROOMS_PAGE = 6;
export const ACTIVITY_PAGE = 20;

export function loadOverview(range: Range): Promise<Loaded<Overview>> {
  return ask("admin_overview", { p_range: range }, parseOverview);
}

export function loadLiveRoomsPage(offset: number): Promise<Loaded<LiveRoomsPage>> {
  return ask("admin_live_rooms_detail", { p_limit: LIVE_ROOMS_PAGE, p_offset: offset }, (value) => {
    if (!Array.isArray(value)) return null;
    const parsed = value.map(parseLiveRoom);
    if (parsed.some((entry) => entry === null)) return null;
    const entries = parsed as NonNullable<(typeof parsed)[number]>[];
    // An empty page past the end has no total to read; the caller treats it as "none here".
    return { rows: entries.map((entry) => entry.row), total: entries[0]?.total ?? 0, offset, limit: LIVE_ROOMS_PAGE };
  });
}

/** `before` is the time of the oldest event already shown; leave it out for the newest events. */
export function loadActivityPage(before: string | null): Promise<Loaded<ActivityPage>> {
  return ask("admin_recent_activity", { p_limit: ACTIVITY_PAGE, p_before: before }, (value) => {
    if (!Array.isArray(value)) return null;
    const events = value.map(parseActivityEvent);
    if (events.some((event) => event === null)) return null;
    return { events: events as NonNullable<(typeof events)[number]>[], more: value.length === ACTIVITY_PAGE };
  });
}
