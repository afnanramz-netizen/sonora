"use client";

import { AtSign, Bell, CheckCheck, MessageCircle, Radio, SmilePlus, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import { RelativeTime } from "@/components/ui/relative-time";
import { useInbox } from "@/features/messaging/chat-provider";
import { describeNotification } from "@/lib/messaging/notifications";
import type { NotificationKind } from "@/lib/messaging/types";
import { cn } from "@/lib/utils/cn";

const kindIcons: Record<NotificationKind, LucideIcon> = {
  direct_message: MessageCircle,
  room_message: Radio,
  mention: AtSign,
  reaction: SmilePlus,
};

/**
 * The bell. Real notifications: private messages, room messages (rolled into one
 * line per room), @mentions and reactions, kept in your account and shared by
 * every tab you have open. It is a disclosure: the button opens a panel that
 * closes on Escape or a click outside it.
 */
export function NotificationsMenu() {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const router = useRouter();
  const { controller, snapshot } = useInbox();

  const unread = snapshot.summary.notifications;
  const items = snapshot.notifications;
  const ready = snapshot.status === "ready";

  // Read the list each time the panel opens (the number on the bell is always live).
  useEffect(() => {
    if (open && ready) void controller.loadNotifications();
  }, [open, ready, controller]);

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
        aria-controls={open ? panelId : undefined}
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
        className="glass relative flex size-11 items-center justify-center rounded-full text-ink transition-[border-color,transform] duration-200 hover:border-accent/60 active:scale-95"
      >
        <Bell className="size-[18px]" aria-hidden="true" />
        {unread > 0 ? (
          <span className="absolute -top-1 -right-1 inline-flex min-w-5 items-center justify-center rounded-full bg-danger px-1 text-[10px] leading-5 font-bold text-danger-ink ring-2 ring-canvas" aria-hidden="true">
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </button>

      {open ? (
        <div id={panelId} role="region" aria-label="Notifications" className="glass-strong absolute top-14 right-0 z-50 w-[min(24rem,calc(100vw-1.5rem))] origin-top-right animate-rise rounded-card p-3">
          <div className="flex items-center justify-between px-2 pt-1 pb-3">
            <h2 className="text-sm font-bold text-ink">Notifications</h2>
            <button
              type="button"
              onClick={() => void controller.markRead(null)}
              disabled={unread === 0}
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-semibold text-accent-text transition-colors hover:bg-ink/10 disabled:opacity-40"
            >
              <CheckCheck className="size-3.5" aria-hidden="true" /> Mark all as read
            </button>
          </div>

          {snapshot.status === "unavailable" ? (
            <p className="px-3 py-8 text-center text-sm leading-6 text-ink-muted">Notifications are not available yet on this server.</p>
          ) : snapshot.status === "error" ? (
            <p role="alert" className="px-3 py-8 text-center text-sm leading-6 text-ink-muted">
              Notifications could not be loaded. Check your connection and try again.
            </p>
          ) : items === null ? (
            <ul className="space-y-1" aria-label="Loading notifications">
              {[0, 1, 2].map((index) => (
                <li key={index} className="flex gap-3 rounded-control p-3">
                  <span className="size-9 shrink-0 animate-pulse rounded-full bg-ink/10" />
                  <span className="flex-1 space-y-2">
                    <span className="block h-3 w-3/4 animate-pulse rounded bg-ink/10" />
                    <span className="block h-3 w-1/2 animate-pulse rounded bg-ink/10" />
                  </span>
                </li>
              ))}
            </ul>
          ) : items.length === 0 ? (
            <div className="px-3 py-8 text-center">
              <p className="font-display text-xl text-ink">You are all caught up</p>
              <p className="mt-1 text-sm leading-6 text-ink-muted">Messages, mentions and reactions will show up here.</p>
            </div>
          ) : (
            <ul className="max-h-96 space-y-1 overflow-y-auto">
              {items.map((item) => {
                const Icon = kindIcons[item.kind];
                const isRead = item.readAt !== null;
                const text = describeNotification(item);
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        if (!isRead) void controller.markRead([item.id]);
                        router.push(text.href);
                      }}
                      className={cn("flex w-full gap-3 rounded-control p-3 text-left transition-colors hover:bg-ink/10 focus-visible:bg-ink/10", !isRead && "bg-accent/10")}
                    >
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-ink/10 text-accent-text">
                        <Icon className="size-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm leading-5 font-semibold text-ink">
                          {text.title}
                          {!isRead ? <span className="sr-only"> (unread)</span> : null}
                        </span>
                        {text.body ? <span className="mt-0.5 block truncate text-xs text-ink-muted">{text.body}</span> : null}
                        <RelativeTime iso={item.createdAt} className="mt-1 block text-[11px] font-medium text-ink-faint" />
                      </span>
                      {!isRead ? <span className="mt-1.5 size-2 shrink-0 rounded-full bg-accent" aria-hidden="true" /> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="flex items-center justify-between px-2 pt-3 text-xs">
            <Link href="/settings?tab=notifications" onClick={() => setOpen(false)} className="font-semibold text-accent-text hover:underline">
              Notification settings
            </Link>
            <Link href="/messages" onClick={() => setOpen(false)} className="font-semibold text-ink-muted hover:text-ink">
              Open messages
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
