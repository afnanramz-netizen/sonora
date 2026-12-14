import Link from "next/link";
import type { ReactNode } from "react";

import { Avatar } from "@/components/ui/avatar";
import { GlassCard } from "@/components/ui/glass-card";
import { cn } from "@/lib/utils/cn";
import type { PresenceStatus, UserSummary } from "@/types/content";

const statusText: Record<PresenceStatus, string> = {
  online: "Online",
  away: "Away",
  offline: "Offline",
};

const statusDot: Record<PresenceStatus, string> = {
  online: "bg-success",
  away: "bg-warning",
  offline: "bg-ink-faint",
};

/** A person as a card: avatar, name, what they are up to, and action buttons. */
export function FriendCard({
  user,
  status,
  line,
  actions,
  className,
  profileHref,
}: {
  user: UserSummary & { readonly avatarUrl?: string | null };
  status?: PresenceStatus;
  line: string;
  actions: ReactNode;
  className?: string;
  /** Where the name leads (a real person's profile). Leave out for sample people. */
  profileHref?: string;
}) {
  return (
    <GlassCard as="article" interactive className={cn("flex flex-col gap-4 p-4", className)}>
      <div className="flex items-center gap-3.5">
        <Avatar name={user.name} hue={user.hue} src={user.avatarUrl} size="lg" status={status} />
        <div className="min-w-0">
          <h3 className="truncate text-base font-bold text-ink">
            {profileHref ? (
              <Link href={profileHref} className="hover:text-accent-text hover:underline underline-offset-4">
                {user.name}
              </Link>
            ) : (
              user.name
            )}
          </h3>
          <p className="truncate text-xs text-ink-faint">@{user.username}</p>
          <p className="mt-1 flex items-center gap-1.5 truncate text-xs text-ink-muted">
            {status ? (
              <>
                <span className={cn("size-1.5 shrink-0 rounded-full", statusDot[status])} aria-hidden="true" />
                <span className="sr-only">{statusText[status]}. </span>
              </>
            ) : null}
            <span className="truncate">{line}</span>
          </p>
        </div>
      </div>
      <div className="mt-auto flex flex-wrap gap-2">{actions}</div>
    </GlassCard>
  );
}
