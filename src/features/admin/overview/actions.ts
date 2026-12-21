"use server";

/**
 * What the Overview asks for after the page has opened: a different time range, a refresh, the next page of rooms or of
 * the activity feed, the service checks. Each one confirms the caller is an administrator whose role allows it before
 * doing anything, and the database checks again.
 */
import { getAdminVisitor } from "../guard";
import { checkServices } from "./health";
import { refuse } from "./gate";
import { loadActivityPage, loadLiveRoomsPage, loadOverview } from "./server";
import { isRange, type ActivityPage, type HealthReport, type Loaded, type LiveRoomsPage, type Overview } from "./types";

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T[\d:.]{8,15}(Z|[+-]\d{2}:\d{2})$/;

export async function loadOverviewAction(range: string): Promise<Loaded<Overview>> {
  const { visitor } = await getAdminVisitor();
  const no = refuse(visitor, "dashboard.view");
  if (no) return no;
  if (!isRange(range)) return { ok: false, reason: "That time range does not exist." };
  return loadOverview(range);
}

export async function loadLiveRoomsAction(offset: number): Promise<Loaded<LiveRoomsPage>> {
  const { visitor } = await getAdminVisitor();
  const no = refuse(visitor, "rooms.view");
  if (no) return no;
  const safe = Number.isInteger(offset) && offset >= 0 && offset <= 100_000 ? offset : 0;
  return loadLiveRoomsPage(safe);
}

export async function loadActivityAction(before: string | null): Promise<Loaded<ActivityPage>> {
  const { visitor } = await getAdminVisitor();
  const no = refuse(visitor, "dashboard.view");
  if (no) return no;
  // Passed on exactly as the database wrote it (it keeps microseconds, which a JavaScript date would cut off).
  const safe = typeof before === "string" && TIMESTAMP.test(before) && !Number.isNaN(Date.parse(before)) ? before : null;
  return loadActivityPage(safe);
}

export async function loadHealthAction(): Promise<Loaded<HealthReport>> {
  const { visitor } = await getAdminVisitor();
  const no = refuse(visitor, "dashboard.view");
  if (no) return no;
  return { ok: true, data: await checkServices() };
}
