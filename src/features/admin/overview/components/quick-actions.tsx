import { Activity, Plug, Radio, ShieldAlert, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";

import { AdminBadge, AdminCard } from "../../components/primitives";

export interface QuickAction {
  readonly href: string;
  readonly label: string;
  readonly detail: string;
  readonly icon: LucideIcon;
  /** Shown only when the person's role includes it. */
  readonly allowed: boolean;
  readonly badge?: string;
}

export function buildQuickActions(allowed: { users: boolean; rooms: boolean; moderation: boolean; integrations: boolean; system: boolean }, pendingReports: number | null): QuickAction[] {
  return [
    { href: "/admin/users", label: "View all users", detail: "Members and their accounts", icon: Users, allowed: allowed.users },
    { href: "/admin/rooms", label: "View active rooms", detail: "Rooms and who is in them", icon: Radio, allowed: allowed.rooms },
    { href: "/admin/moderation", label: "Review moderation queue", detail: "Reports waiting for a decision", icon: ShieldAlert, allowed: allowed.moderation, badge: pendingReports && pendingReports > 0 ? `${pendingReports} open` : undefined },
    { href: "/admin/integrations", label: "Manage integrations", detail: "Spotify, YouTube and the others", icon: Plug, allowed: allowed.integrations },
    { href: "/admin/system", label: "Open system health", detail: "Whether everything is working", icon: Activity, allowed: allowed.system },
  ];
}

/** Five ways in to the other sections. They only navigate: nothing here changes anything. */
export function QuickActions({ actions }: { actions: readonly QuickAction[] }) {
  const visible = actions.filter((a) => a.allowed);
  return (
    <AdminCard title="Quick Actions" className="min-w-0">
      {visible.length === 0 ? (
        <p className="text-sm text-[var(--cr-muted)]">Your role has no other sections yet.</p>
      ) : (
        <ul className="space-y-1.5">
          {visible.map((action) => {
            const Icon = action.icon;
            return (
              <li key={action.href}>
                <Link href={action.href} className="group flex min-h-12 items-center gap-3 rounded-xl border border-transparent px-2.5 py-2 transition-colors hover:border-[var(--cr-line)] hover:bg-[rgb(255_255_255/0.05)]">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-[var(--cr-line)] bg-[rgb(255_255_255/0.04)] text-[var(--cr-accent-text)] transition-colors group-hover:border-[var(--cr-line-strong)]" aria-hidden="true">
                    <Icon className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{action.label}</span>
                    <span className="block truncate text-xs text-[var(--cr-faint)]">{action.detail}</span>
                  </span>
                  {action.badge ? <AdminBadge tone="warn">{action.badge}</AdminBadge> : null}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </AdminCard>
  );
}
