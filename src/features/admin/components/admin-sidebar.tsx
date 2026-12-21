"use client";

import { LogOut, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils/cn";

import { groupsFor } from "../nav";
import { ROLE_LABEL, type AdminRole } from "../roles";
import { AdminAvatar } from "./primitives";

export interface AdminIdentity {
  readonly name: string;
  readonly email: string;
  readonly role: AdminRole;
  readonly avatarUrl: string | null;
}

/** The menu itself, used by the side column on a computer and by the drawer on a phone. */
export function AdminSidebar({
  identity,
  collapsed = false,
  onToggleCollapsed,
  onNavigate,
  onSignOut,
}: {
  identity: AdminIdentity;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  onNavigate?: () => void;
  onSignOut: () => void;
}) {
  const pathname = usePathname();
  const groups = groupsFor(identity.role);
  return (
    <div className="flex h-full flex-col">
      <div className={cn("flex h-16 shrink-0 items-center gap-3 border-b border-[var(--cr-line)] px-4", collapsed && "justify-center px-2")}>
        {collapsed ? null : (
          <Link href="/admin/dashboard" onClick={onNavigate} className="min-w-0 flex-1 leading-tight">
            <span className="block text-sm font-bold tracking-[0.28em]">SONORA</span>
            <span className="block text-[0.625rem] font-semibold tracking-[0.34em] text-[var(--cr-accent-text)]">CONTROL ROOM</span>
          </Link>
        )}
        {onToggleCollapsed ? (
          <button type="button" onClick={onToggleCollapsed} aria-expanded={!collapsed} aria-label={collapsed ? "Open the side menu" : "Fold the side menu away"} className="grid size-10 shrink-0 place-items-center rounded-lg text-[var(--cr-muted)] hover:bg-[var(--cr-surface-2)] hover:text-[var(--cr-text)]">
            {collapsed ? <PanelLeftOpen className="size-5" aria-hidden="true" /> : <PanelLeftClose className="size-5" aria-hidden="true" />}
          </button>
        ) : null}
      </div>

      <nav aria-label="Control Room" className="min-h-0 flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {groups.map((group) => (
          <div key={group.label}>
            {groups.length < 2 ? null : collapsed ? <div className="mx-2 mb-2 border-t border-[var(--cr-line)]" aria-hidden="true" /> : <p className="cr-label mb-2 px-3">{group.label}</p>}
            <ul className="space-y-0.5">
              {group.sections.map((section) => {
                const active = pathname === section.href || pathname.startsWith(`${section.href}/`);
                const Icon = section.icon;
                return (
                  <li key={section.href}>
                    <Link href={section.href} onClick={onNavigate} aria-current={active ? "page" : undefined} aria-label={collapsed ? section.label : undefined} title={collapsed ? section.label : undefined} className={cn("cr-nav-link", collapsed && "justify-center px-0")}>
                      <Icon className="size-[1.125rem] shrink-0" aria-hidden="true" />
                      {collapsed ? null : <span className="truncate">{section.label}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className={cn("flex shrink-0 items-center gap-3 border-t border-[var(--cr-line)] p-3", collapsed && "flex-col gap-2")}>
        <AdminAvatar name={identity.name} src={identity.avatarUrl} />
        {collapsed ? null : (
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-sm font-semibold">{identity.name}</p>
            <p className="truncate text-xs text-[var(--cr-faint)]">{ROLE_LABEL[identity.role]}</p>
          </div>
        )}
        <button type="button" onClick={onSignOut} aria-label="Sign out of the Control Room" title="Sign out" className="grid size-10 shrink-0 place-items-center rounded-lg text-[var(--cr-muted)] hover:bg-[var(--cr-surface-2)] hover:text-[var(--cr-bad)]">
          <LogOut className="size-[1.125rem]" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
