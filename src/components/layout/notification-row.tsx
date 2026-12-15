"use client";

import {
  AtSign,
  DoorOpen,
  Flag,
  Heart,
  MessageCircle,
  Radio,
  SmilePlus,
  Sparkles,
  Trophy,
  UserPlus,
  type LucideIcon,
} from "lucide-react";

import { RelativeTime } from "@/components/ui/relative-time";
import { describeNotification } from "@/lib/messaging/notifications";
import type { ChatNotification, NotificationKind } from "@/lib/messaging/types";
import { cn } from "@/lib/utils/cn";

export const NOTIFICATION_ICONS: Record<NotificationKind, LucideIcon> = {
  direct_message: MessageCircle,
  room_message: Radio,
  mention: AtSign,
  reaction: SmilePlus,
  follow: UserPlus,
  achievement: Trophy,
  feed_reaction: Heart,
  room_report: Flag,
  room_join: DoorOpen,
  recommendation: Sparkles,
};

/** One line of the bell: an icon for the kind, what happened in plain words, when, and a dot while unread. */
export function NotificationRow({
  item,
  onOpen,
}: {
  item: ChatNotification;
  onOpen: (item: ChatNotification, href: string) => void;
}) {
  const Icon = NOTIFICATION_ICONS[item.kind];
  const isRead = item.readAt !== null;
  const text = describeNotification(item);
  return (
    <button
      type="button"
      onClick={() => onOpen(item, text.href)}
      className={cn(
        "flex w-full gap-3 rounded-control p-3 text-left transition-colors hover:bg-ink/10 focus-visible:bg-ink/10",
        !isRead && "bg-accent/10",
      )}
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-ink/10 text-accent-text">
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm leading-5 font-semibold text-ink">
          {text.title}
          {!isRead ? <span className="sr-only"> (unread)</span> : null}
        </span>
        {text.body ? (
          <span className="mt-0.5 block truncate text-xs text-ink-muted">
            {text.body}
          </span>
        ) : null}
        <RelativeTime
          iso={item.createdAt}
          className="mt-1 block text-[11px] font-medium text-ink-faint"
        />
      </span>
      {!isRead ? (
        <span
          className="mt-1.5 size-2 shrink-0 rounded-full bg-accent"
          aria-hidden="true"
        />
      ) : null}
    </button>
  );
}
