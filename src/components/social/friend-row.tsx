import Link from "next/link";

import { Avatar } from "@/components/ui/avatar";
import { cn } from "@/lib/utils/cn";
import type { Friend } from "@/types/content";

const dotClasses = {
  online: "bg-success",
  away: "bg-warning",
  offline: "bg-ink-faint",
} as const;

/** A compact friend line: avatar, name and what they are doing. Links to the Friends page. */
export function FriendRow({ friend, className }: { friend: Friend; className?: string }) {
  return (
    <li>
      <Link
        href="/friends"
        className={cn(
          "flex items-center gap-3 rounded-control px-2 py-2 transition-colors hover:bg-ink/5",
          className,
        )}
      >
        <Avatar name={friend.name} hue={friend.hue} size="md" status={friend.status} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-bold text-ink">{friend.name}</span>
          <span className="flex items-center gap-1.5 truncate text-xs text-ink-muted">
            <span className={cn("size-1.5 shrink-0 rounded-full", dotClasses[friend.status])} aria-hidden="true" />
            <span className="truncate">{friend.statusLine}</span>
          </span>
        </span>
      </Link>
    </li>
  );
}
