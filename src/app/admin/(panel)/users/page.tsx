import { CalendarDays, CalendarPlus, ShieldCheck, UserCheck, UserPlus, UserX, Users } from "lucide-react";
import type { Metadata } from "next";

import { getSupabasePublicConfig } from "@/config/env.public";
import { AdminCard, AdminErrorState, AdminPageHeader } from "@/features/admin/components/primitives";
import { requireAdmin } from "@/features/admin/guard";
import { KpiCard } from "@/features/admin/overview/components/kpi-card";
import { formatNumber } from "@/features/admin/overview/format";
import { can } from "@/features/admin/roles";
import { ExportButton } from "@/features/admin/users/components/export-button";
import { UserEmptyState } from "@/features/admin/users/components/user-empty-state";
import { UserFilters } from "@/features/admin/users/components/user-filters";
import { UserInsights } from "@/features/admin/users/components/user-insights";
import { UserPagination } from "@/features/admin/users/components/user-pagination";
import { UserTable, type UserRowView } from "@/features/admin/users/components/user-table";
import { hasActiveFilters, NO_FILTERS, parseUserFilters, userFiltersQuery } from "@/features/admin/users/filters";
import { loadUserPage, loadUsersInsights, loadUsersSummary, serverNow } from "@/features/admin/users/server";
import { avatarPublicUrl } from "@/lib/profiles/profile";

export const metadata: Metadata = { title: "User Management" };

const BASE = "/admin/users";

/**
 * The member directory. Everything the page shows is asked of the database on the server, for THIS address: the search,
 * filters, sort and page are all in the URL, so a view can be shared and the back button works, and only one page of
 * people is ever sent to the browser.
 */
export default async function AdminUsersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { role } = await requireAdmin("users.view", BASE);
  const now = serverNow();
  const filters = parseUserFilters(await searchParams, now);
  const [summary, page, insights] = await Promise.all([loadUsersSummary(), loadUserPage(filters), loadUsersInsights("30d")]);
  const { url } = getSupabasePublicConfig();
  const rows: UserRowView[] = page.ok ? page.data.rows.map((row) => ({ ...row, avatarUrl: avatarPublicUrl(url, row.avatarPath) })) : [];
  const avatarUrls = Object.fromEntries((insights.ok ? insights.data.recentActive : []).map((p) => [p.id, avatarPublicUrl(url, p.avatarPath)]));
  const s = summary.ok ? summary.data : null;
  const why = summary.ok ? undefined : summary.reason;
  const filtered = hasActiveFilters(filters);
  const resetQuery = userFiltersQuery(NO_FILTERS(filters));

  const cards = [
    { label: "Total Registered Users", icon: <Users className="size-4" />, value: s ? formatNumber(s.total) : undefined, caption: "Every account with a profile." },
    { label: "Active Users", icon: <UserCheck className="size-4" />, value: s ? formatNumber(s.active30d) : undefined, caption: "Did something SONORA records, was seen online, or signed in, in the last 30 days. People who only browse are not counted." },
    { label: "New Users Today", icon: <UserPlus className="size-4" />, value: s ? formatNumber(s.newToday) : undefined, caption: "Registered since midnight UTC." },
    { label: "New Users This Month", icon: <CalendarPlus className="size-4" />, value: s ? formatNumber(s.newMonth) : undefined, caption: "Registered since the 1st of this month (UTC)." },
    { label: "Suspended Accounts", icon: <UserX className="size-4" />, value: s ? formatNumber(s.suspended) : undefined, caption: s ? `${formatNumber(s.deactivated)} more ${s.deactivated === 1 ? "is" : "are"} deactivated.` : undefined },
    { label: "Verified Accounts", icon: <ShieldCheck className="size-4" />, value: s ? formatNumber(s.verified) : undefined, caption: s ? (s.withEmail > 0 ? `${Math.round((s.verified / s.withEmail) * 100)}% of the ${formatNumber(s.withEmail)} accounts with an e-mail address confirmed theirs.` : "No account has an e-mail address.") : undefined },
  ];

  return (
    <>
      <AdminPageHeader title="User Management" subtitle="Manage SONORA members, monitor account activity and maintain a healthy music community.">
        {can(role, "users.export") && page.ok ? <ExportButton filters={filters} total={page.data.total} /> : null}
      </AdminPageHeader>

      <section aria-label="Key numbers" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map((card) => (
          <KpiCard key={card.label} label={card.label} icon={card.icon} value={card.value} caption={card.caption} unavailable={why} compact />
        ))}
      </section>

      <UserFilters filters={filters} basePath={BASE} canEmail={can(role, "users.email")} />

      <AdminCard
        title="Members"
        action={page.ok ? <span className="cr-num inline-flex items-center gap-1.5 text-xs text-[var(--cr-muted)]"><CalendarDays className="size-3.5" aria-hidden="true" />{formatNumber(page.data.total)} {page.data.total === 1 ? "match" : "matches"}</span> : null}
      >
        {!page.ok ? (
          <AdminErrorState title="The members could not be loaded">{page.reason}</AdminErrorState>
        ) : rows.length === 0 ? (
          <UserEmptyState filtered={filtered} resetHref={resetQuery ? `${BASE}?${resetQuery}` : BASE} />
        ) : (
          <>
            <UserTable rows={rows} filters={filters} basePath={BASE} now={now} />
            <UserPagination filters={filters} total={page.data.total} basePath={BASE} />
          </>
        )}
      </AdminCard>

      <UserInsights initial={insights} initialNow={now} avatarUrls={avatarUrls} />
    </>
  );
}
