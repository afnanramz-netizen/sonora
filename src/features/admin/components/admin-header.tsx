"use client";

import { AlertTriangle, Bell, CheckCircle2, ChevronDown, ExternalLink, Info, LogOut, Menu, RefreshCw, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

import { useAdminBus, adminBus } from "../overview/admin-bus";
import { greeting, longDate } from "../overview/format";
import { useLocalDate } from "../overview/use-clock";
import { sectionFor } from "../nav";
import { ROLE_LABEL } from "../roles";
import type { AdminIdentity } from "./admin-sidebar";
import { CommandSearch } from "./command-search";
import { AdminAvatar } from "./primitives";

/** A small panel under a header button: closes on Escape (focus returns) and on a press elsewhere. */
function HeaderMenu({ label, button, width = "w-64", badge, children }: { label: string; button: ReactNode; width?: string; badge?: ReactNode; children: (close: () => void) => ReactNode }) {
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
      <button ref={trigger} type="button" aria-label={label} aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((value) => !value)} className="relative flex min-h-10 items-center gap-2 rounded-xl px-2 text-[var(--cr-muted)] transition-colors hover:bg-[rgb(255_255_255/0.07)] hover:text-[var(--cr-text)]">
        {button}
        {badge}
      </button>
      {open ? <div className={cn("cr-menu absolute right-0 z-40 mt-2 max-w-[calc(100vw-1.5rem)] p-2", width)}>{children(() => setOpen(false))}</div> : null}
    </div>
  );
}

const ALERT_ICON = { bad: AlertTriangle, warn: AlertTriangle, info: Info } as const;
const ALERT_TONE = { bad: "text-[var(--cr-bad)]", warn: "text-[var(--cr-warn)]", info: "text-[var(--cr-accent-text)]" } as const;

export function AdminHeader({ identity, onOpenMenu, onSignOut }: { identity: AdminIdentity; onOpenMenu: () => void; onSignOut: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const bus = useAdminBus();
  const local = useLocalDate();
  const here = sectionFor(pathname);
  const onOverview = pathname === "/admin/dashboard";
  const title = here?.section.label ?? "Control Room";
  const item = "flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 text-sm font-medium text-[var(--cr-text)] hover:bg-[rgb(255_255_255/0.07)]";
  const first = identity.name.trim().split(/\s+/)[0] ?? "";
  const alerts = bus.alerts;
  const count = alerts?.length ?? 0;

  // On a page that cannot refresh itself, the button asks the server for fresh page data instead.
  const [spinning, setSpinning] = useState(false);
  const refresh = () => {
    if (adminBus.requestRefresh()) return;
    setSpinning(true);
    router.refresh();
    window.setTimeout(() => setSpinning(false), 900);
  };
  const busy = bus.refreshing || spinning;

  return (
    <header className="cr-frost sticky top-0 z-30 border-b border-[var(--cr-line)]">
      <div className="flex h-[4.25rem] items-center gap-2 px-4 sm:gap-3 sm:px-6">
        <button type="button" onClick={onOpenMenu} aria-label="Open the menu" className="cr-icon-btn lg:hidden">
          <Menu className="size-5" aria-hidden="true" />
        </button>

        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-base font-semibold tracking-tight">{title}</p>
          <p className="truncate text-xs text-[var(--cr-faint)]" suppressHydrationWarning>
            {onOverview ? (
              local ? (
                <>
                  <span className="sm:hidden">{greeting(local.getHours())}</span>
                  <span className="max-sm:hidden">{`${greeting(local.getHours())}${first ? `, ${first}` : ""} · ${longDate(local)}`}</span>
                </>
              ) : (
                "Welcome back"
              )
            ) : (
              (here?.section.description ?? "")
            )}
          </p>
        </div>

        <CommandSearch role={identity.role} />

        <button type="button" onClick={refresh} disabled={busy} aria-label={busy ? "Refreshing" : "Refresh the dashboard"} title={bus.updatedAt && onOverview ? `Updated ${new Date(bus.updatedAt).toLocaleTimeString("en-GB")}` : "Refresh"} className="cr-icon-btn">
          <RefreshCw className={cn("size-[1.125rem]", busy && "cr-spin")} aria-hidden="true" />
        </button>

        <HeaderMenu
          label={count > 0 ? `Notifications: ${count} need attention` : "Notifications"}
          width="w-80"
          button={<Bell className="size-[1.125rem]" aria-hidden="true" />}
          badge={count > 0 ? <span className="absolute top-1.5 right-1.5 grid min-w-4 place-items-center rounded-full bg-[var(--cr-warn)] px-1 text-[0.625rem] leading-4 font-bold text-[#1a1305]" aria-hidden="true">{count}</span> : null}
        >
          {(close) => (
            <div>
              <p className="cr-label px-3 py-2">Needs attention</p>
              {alerts === null ? (
                <p className="px-3 pb-3 text-sm leading-6 text-[var(--cr-muted)]">
                  Alerts are worked out on the{" "}
                  <Link href="/admin/dashboard" onClick={close} className="text-[var(--cr-accent-text)] underline underline-offset-2">
                    Overview
                  </Link>
                  . Open it to see them.
                </p>
              ) : alerts.length === 0 ? (
                <p className="flex items-center gap-2 px-3 pb-3 text-sm text-[var(--cr-muted)]">
                  <CheckCircle2 className="size-4 text-[var(--cr-ok)]" aria-hidden="true" /> Nothing needs attention.
                </p>
              ) : (
                <ul className="max-h-80 overflow-y-auto">
                  {alerts.map((alert) => {
                    const Icon = ALERT_ICON[alert.tone];
                    const body = (
                      <>
                        <Icon className={cn("mt-0.5 size-4 shrink-0", ALERT_TONE[alert.tone])} aria-hidden="true" />
                        <span className="min-w-0">
                          <span className="block text-sm font-medium">{alert.title}</span>
                          <span className="block text-xs leading-5 text-[var(--cr-faint)]">{alert.detail}</span>
                        </span>
                      </>
                    );
                    return (
                      <li key={alert.id}>
                        {alert.href ? (
                          <Link href={alert.href} onClick={close} className="flex gap-2.5 rounded-lg px-3 py-2.5 hover:bg-[rgb(255_255_255/0.07)]">
                            {body}
                          </Link>
                        ) : (
                          <div className="flex gap-2.5 px-3 py-2.5">{body}</div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </HeaderMenu>

        <HeaderMenu
          label={`Account: ${identity.name}, ${ROLE_LABEL[identity.role]}`}
          button={
            <>
              <AdminAvatar name={identity.name} src={identity.avatarUrl} size="sm" />
              <span className="hidden min-w-0 text-left leading-tight xl:block">
                <span className="block max-w-32 truncate text-sm font-semibold text-[var(--cr-text)]">{identity.name}</span>
                <span className="block text-xs text-[var(--cr-faint)]">{ROLE_LABEL[identity.role]}</span>
              </span>
              <ChevronDown className="size-4" aria-hidden="true" />
            </>
          }
        >
          {(close) => (
            <>
              <div className="px-3 py-2">
                <p className="truncate text-sm font-semibold">{identity.name}</p>
                <p className="truncate text-xs text-[var(--cr-faint)]">{identity.email}</p>
                <p className="mt-1 text-xs text-[var(--cr-accent-text)]">{ROLE_LABEL[identity.role]}</p>
              </div>
              <div className="my-1 border-t border-[var(--cr-line)]" />
              <Link href="/admin/settings" onClick={close} className={item}>
                <Settings className="size-4 text-[var(--cr-muted)]" aria-hidden="true" /> Account settings
              </Link>
              <Link href="/dashboard" onClick={close} className={item}>
                <ExternalLink className="size-4 text-[var(--cr-muted)]" aria-hidden="true" /> Open SONORA
              </Link>
              <button
                type="button"
                onClick={() => {
                  close();
                  onSignOut();
                }}
                className={`${item} !text-[var(--cr-bad)]`}
              >
                <LogOut className="size-4" aria-hidden="true" /> Sign out
              </button>
            </>
          )}
        </HeaderMenu>
      </div>
    </header>
  );
}
