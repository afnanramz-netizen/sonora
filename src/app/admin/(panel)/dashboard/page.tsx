import type { Metadata } from "next";

import { requireAdmin } from "@/features/admin/guard";
import { OverviewDashboard } from "@/features/admin/overview/components/overview-dashboard";
import { loadActivityPage, loadLiveRoomsPage, loadOverview } from "@/features/admin/overview/server";
import { DEFAULT_RANGE } from "@/features/admin/overview/types";
import { can } from "@/features/admin/roles";

export const metadata: Metadata = { title: "Overview" };

/**
 * The Overview. The numbers on first draw are read here on the server, as the signed-in administrator, so the page
 * arrives with its content; after that the page itself asks again (a different time range, a refresh, a live
 * "something happened"). Each part is asked only if the person's role includes it.
 */
export default async function AdminDashboardPage() {
  const { user, role } = await requireAdmin("dashboard.view", "/admin/dashboard");
  const access = {
    rooms: can(role, "rooms.view"),
    users: can(role, "users.view"),
    moderation: can(role, "moderation.view"),
    integrations: can(role, "integrations.view"),
    system: can(role, "system.view"),
  };
  const [overview, rooms, activity] = await Promise.all([loadOverview(DEFAULT_RANGE), access.rooms ? loadLiveRoomsPage(0) : Promise.resolve(null), loadActivityPage(null)]);
  // The server's own clock, as read by the database; if the numbers could not be read, relative times start from 0 and are corrected as soon as the page opens.
  const initialNow = overview.ok ? Date.parse(overview.data.generatedAt) : 0;
  // The key makes a different person, or the same person in a different role, start from a clean page. Next.js keeps
  // pages you have left alive in memory, and without this the next person to sign in on the same tab would be shown the
  // previous person's numbers (and kinds of events their role does not include) until a reload.
  return <OverviewDashboard key={`${user.id}:${role}`} initialNow={initialNow} access={access} initial={{ overview, rooms, activity }} />;
}
