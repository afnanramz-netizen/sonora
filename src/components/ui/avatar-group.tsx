import { formatCount } from "@/lib/format";
import { cn } from "@/lib/utils/cn";
import type { UserSummary } from "@/types/content";

import { Avatar, type AvatarSize } from "./avatar";

/**
 * Overlapping avatars with an "+N" tail. `extra` adds people who are not in
 * the list (for example a room's remaining listeners).
 */
export function AvatarGroup({
  users,
  max = 4,
  extra = 0,
  size = "sm",
  className,
}: {
  users: readonly UserSummary[];
  max?: number;
  extra?: number;
  size?: AvatarSize;
  className?: string;
}) {
  const shown = users.slice(0, max);
  const hidden = Math.max(0, users.length - shown.length) + extra;

  return (
    <div className={cn("flex items-center", className)}>
      <div className="flex -space-x-2.5">
        {shown.map((user) => (
          <Avatar key={user.id} name={user.name} hue={user.hue} size={size} />
        ))}
      </div>
      {hidden > 0 ? (
        <span className="ml-2.5 text-xs font-semibold text-ink-muted">
          +{formatCount(hidden)}
        </span>
      ) : null}
    </div>
  );
}
