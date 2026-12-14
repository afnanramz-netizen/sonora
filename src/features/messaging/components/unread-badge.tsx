"use client";

import { MessageSquare } from "lucide-react";
import Link from "next/link";

import { cn } from "@/lib/utils/cn";

import { useInbox } from "../chat-provider";

/** A small number for unread private messages. Shows nothing when there are none. */
export function MessagesUnreadBadge({ className }: { className?: string }) {
  const { snapshot } = useInbox();
  const count = snapshot.summary.directUnread;
  if (count <= 0) return null;
  return (
    <span className={cn("inline-flex min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-[11px] leading-5 font-bold text-accent-ink", className)}>
      {count > 99 ? "99+" : count}
      <span className="sr-only"> unread {count === 1 ? "message" : "messages"}</span>
    </span>
  );
}

/** The envelope in the top bar: a link to Messages with the unread count. */
export function MessagesLink() {
  const { snapshot } = useInbox();
  const count = snapshot.summary.directUnread;
  return (
    <Link
      href="/messages"
      aria-label={count > 0 ? `Messages, ${count} unread` : "Messages"}
      className="glass relative flex size-11 items-center justify-center rounded-full text-ink transition-[border-color,transform] duration-200 hover:border-accent/60 active:scale-95 max-sm:hidden"
    >
      <MessageSquare className="size-[18px]" aria-hidden="true" />
      {count > 0 ? (
        <span className="absolute -top-1 -right-1 inline-flex min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[10px] leading-5 font-bold text-accent-ink ring-2 ring-canvas" aria-hidden="true">
          {count > 99 ? "99+" : count}
        </span>
      ) : null}
    </Link>
  );
}

/** A dot for the phone menu button, which hides the Messages link, when there are unread private messages. */
export function MessagesUnreadDot() {
  const { snapshot } = useInbox();
  if (snapshot.summary.directUnread <= 0) return null;
  return <span className="absolute top-1.5 right-1.5 size-2.5 rounded-full bg-accent ring-2 ring-canvas" aria-hidden="true" />;
}
