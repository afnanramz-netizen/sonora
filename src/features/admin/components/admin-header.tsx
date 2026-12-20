"use client";

import { Bell, ChevronDown, ExternalLink, LogOut, Menu, Search, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { sectionFor } from "../nav";
import { ROLE_LABEL } from "../roles";
import type { AdminIdentity } from "./admin-sidebar";
import { AdminAvatar, AdminBreadcrumb } from "./primitives";

/** A small panel under a header button: closes on Escape (focus returns) and on a press elsewhere. */
function HeaderMenu({ label, button, children }: { label: string; button: ReactNode; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    const onPress = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPress);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPress);
    };
  }, [open]);
  return (
    <div ref={root} className="relative">
      <button ref={trigger} type="button" aria-label={label} aria-expanded={open} onClick={() => setOpen((value) => !value)} className="flex min-h-10 items-center gap-2 rounded-lg px-2 text-[var(--cr-muted)] hover:bg-[var(--cr-surface-2)] hover:text-[var(--cr-text)]">
        {button}
      </button>
      {open ? <div className="cr-menu absolute right-0 z-40 mt-2 w-64 p-2">{children(() => setOpen(false))}</div> : null}
    </div>
  );
}

export function AdminHeader({ identity, onOpenMenu, onSignOut }: { identity: AdminIdentity; onOpenMenu: () => void; onSignOut: () => void }) {
  const pathname = usePathname();
  const here = sectionFor(pathname);
  const title = here?.section.label ?? "Control Room";
  const item = "flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 text-sm font-medium text-[var(--cr-text)] hover:bg-[var(--cr-surface)]";

  return (
    <header className="cr-frost sticky top-0 z-30 border-b border-[var(--cr-line)]">
      <div className="flex h-16 items-center gap-3 px-4 sm:px-6">
        <button type="button" onClick={onOpenMenu} aria-label="Open the menu" className="grid size-10 shrink-0 place-items-center rounded-lg text-[var(--cr-muted)] hover:bg-[var(--cr-surface-2)] lg:hidden">
          <Menu className="size-5" aria-hidden="true" />
        </button>
        <div className="min-w-0 flex-1">
          <div className="hidden sm:block">
            <AdminBreadcrumb items={[{ label: "Control Room", href: "/admin/dashboard" }, ...(here ? [{ label: here.group }, { label: here.section.label }] : [])]} />
          </div>
          <p className="truncate text-sm font-semibold">{title}</p>
        </div>

        {/* Search is not built yet: the field says so and takes nothing. */}
        <div className="relative hidden w-64 md:block">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--cr-faint)]" aria-hidden="true" />
          <input type="search" disabled aria-label="Search the Control Room (not built yet)" placeholder="Search — not built yet" className="cr-input !min-h-10 !pl-9 text-sm" />
        </div>

        <HeaderMenu label="Notifications" button={<Bell className="size-[1.125rem]" aria-hidden="true" />}>
          {() => <p className="px-3 py-3 text-sm leading-6 text-[var(--cr-muted)]">Notifications for administrators are not built yet.</p>}
        </HeaderMenu>

        <HeaderMenu
          label={`Account: ${identity.name}, ${ROLE_LABEL[identity.role]}`}
          button={
            <>
              <AdminAvatar name={identity.name} src={identity.avatarUrl} size="sm" />
              <span className="hidden min-w-0 text-left leading-tight sm:block">
                <span className="block max-w-32 truncate text-sm font-semibold text-[var(--cr-text)]">{identity.name}</span>
                <span className="block text-xs text-[var(--cr-faint)]">{ROLE_LABEL[identity.role]}</span>
              </span>
              <ChevronDown className="size-4" aria-hidden="true" />
            </>
          }
        >
          {(close) => (
            <>
              <p className="truncate px-3 py-2 text-xs text-[var(--cr-faint)]">{identity.email}</p>
              <Link href="/admin/settings" onClick={close} className={item}>
                <Settings className="size-4 text-[var(--cr-muted)]" aria-hidden="true" /> Account settings
              </Link>
              <Link href="/dashboard" onClick={close} className={item}>
                <ExternalLink className="size-4 text-[var(--cr-muted)]" aria-hidden="true" /> Open SONORA
              </Link>
              <button type="button" onClick={() => { close(); onSignOut(); }} className={`${item} !text-[var(--cr-bad)]`}>
                <LogOut className="size-4" aria-hidden="true" /> Sign out
              </button>
            </>
          )}
        </HeaderMenu>
      </div>
    </header>
  );
}
