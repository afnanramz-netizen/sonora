import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { GlassCard } from "@/components/ui/glass-card";
import { hueFromId } from "@/lib/profiles/profile";
import type { LiveRoomMember } from "@/lib/rooms/types";

const ROLE_LABEL = { host: "Host", co_host: "Co-host", member: null } as const;

/** Who is in the room (members, not who is online: presence comes later). */
export function MembersPanel({ members, viewerId }: { members: readonly LiveRoomMember[]; viewerId: string }) {
  return (
    <GlassCard as="section" aria-labelledby="members-heading" padded>
      <h2 id="members-heading" className="font-display text-2xl text-ink">
        In this room <span className="text-base text-ink-muted">({members.length})</span>
      </h2>
      <ul className="mt-4 space-y-3">
        {members.map((member) => {
          const role = ROLE_LABEL[member.role];
          return (
            <li key={member.userId} className="flex items-center gap-3">
              <Avatar name={member.displayName} hue={hueFromId(member.userId)} src={member.avatarUrl} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-ink">
                  {member.displayName}
                  {member.userId === viewerId ? <span className="font-normal text-ink-muted"> (you)</span> : null}
                </p>
                <p className="truncate text-xs text-ink-muted">@{member.username}</p>
              </div>
              {role ? <Badge tone="accent">{role}</Badge> : null}
            </li>
          );
        })}
      </ul>
    </GlassCard>
  );
}
