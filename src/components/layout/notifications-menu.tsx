"use client";

import { Bell, CheckCheck, Info, Radio, UserPlus, Users } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { formatRelativeMinutes } from "@/lib/format";
import { notifications as initialNotifications } from "@/lib/mock-data/notifications";
import { cn } from "@/lib/utils/cn";
import type { NotificationKind } from "@/types/content";

const kindIcons: Record<NotificationKind, typeof Bell> = {
  friend_request: UserPlus,
  room_invite: Radio,
  activity: Users,
  system: Info,
};

/**
 * The bell menu. It is a disclosure: the button opens a panel that closes on
 * Escape or when focus or the pointer leaves it. The notifications are demo
 * content, and "mark all as read" only changes this page's state.
 */
export function NotificationsMenu() {
  const [open, setOpen] = useState(false);
  const [readIds, setReadIds] = useState<ReadonlySet<string>>(
    () => new Set(initialNotifications.filter((item) => item.read).map((item) => item.id)),
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  const unread = initialNotifications.filter((item) => !readIds.has(item.id)).length;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
        className="glass relative flex size-11 items-center justify-center rounded-full text-ink transition-[border-color,transform] duration-200 hover:border-accent/60 active:scale-95"
      >
        <Bell className="size-[18px]" aria-hidden="true" />
        {unread > 0 ? (
          <span className="absolute top-2 right-2.5 flex size-2.5">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-danger/60" />
            <span className="relative inline-flex size-2.5 rounded-full bg-danger ring-2 ring-canvas" />
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          id={panelId}
          role="region"
          aria-label="Notifications"
          className="glass-strong absolute top-14 right-0 z-50 w-[min(24rem,calc(100vw-1.5rem))] origin-top-right animate-rise rounded-card p-3"
        >
          <div className="flex items-center justify-between px-2 pt-1 pb-3">
            <h2 className="text-sm font-bold text-ink">Notifications</h2>
            <button
              type="button"
              onClick={() => setReadIds(new Set(initialNotifications.map((item) => item.id)))}
              disabled={unread === 0}
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-semibold text-accent-text transition-colors hover:bg-ink/10 disabled:opacity-40"
            >
              <CheckCheck className="size-3.5" aria-hidden="true" /> Mark all as read
            </button>
          </div>
          <ul className="max-h-80 space-y-1 overflow-y-auto">
            {initialNotifications.map((item) => {
              const Icon = kindIcons[item.kind];
              const isRead = readIds.has(item.id);
              return (
                <li
                  key={item.id}
                  className={cn("flex gap-3 rounded-control p-3", !isRead && "bg-accent/10")}
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-ink/10 text-accent-text">
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm leading-5 font-semibold text-ink">
                      {item.title}
                      {!isRead ? <span className="sr-only"> (unread)</span> : null}
                    </p>
                    <p className="mt-0.5 text-xs text-ink-muted">{item.body}</p>
                    <p className="mt-1 text-[11px] font-medium text-ink-faint">
                      {formatRelativeMinutes(item.minutesAgo)}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="px-2 pt-3">
            <Badge tone="demo">Demo notifications</Badge>
          </div>
        </div>
      ) : null}
    </div>
  );
}
