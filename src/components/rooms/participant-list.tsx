import { Crown, Mic, MicOff, Shield } from "lucide-react";

import { Avatar } from "@/components/ui/avatar";
import { cn } from "@/lib/utils/cn";
import type { RoomMemberRole, UserSummary } from "@/types/content";

export interface RoomMember {
  user: UserSummary;
  role: RoomMemberRole;
  muted: boolean;
  /** Demo voice activity: whether this person is "talking" right now. */
  speaking: boolean;
}

const roleLabels: Record<RoomMemberRole, string> = {
  host: "Host",
  co_host: "Co-host",
  member: "Listener",
};

/**
 * Who is in the room, with a microphone state and a "speaking" indicator.
 * Voice activity here is a demo animation, not a real audio signal.
 */
export function ParticipantList({
  members,
  selfId,
  className,
}: {
  members: readonly RoomMember[];
  selfId: string;
  className?: string;
}) {
  return (
    <ul className={cn("space-y-1", className)} aria-label="People in this room">
      {members.map((member) => {
        const isSelf = member.user.id === selfId;
        return (
          <li
            key={member.user.id}
            className={cn(
              "flex items-center gap-3 rounded-control px-2.5 py-2 transition-colors",
              member.speaking && "bg-accent/10",
            )}
          >
            <Avatar
              name={member.user.name}
              hue={member.user.hue}
              size="md"
              speaking={member.speaking}
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-ink">
                {member.user.name}
                {isSelf ? <span className="font-medium text-ink-muted"> (you)</span> : null}
              </p>
              <p className="flex items-center gap-1.5 text-xs text-ink-muted">
                {member.role === "host" ? (
                  <Crown className="size-3 text-warning" aria-hidden="true" />
                ) : member.role === "co_host" ? (
                  <Shield className="size-3 text-accent-text" aria-hidden="true" />
                ) : null}
                {roleLabels[member.role]}
                {member.speaking ? (
                  <>
                    <span className="sn-eq ml-1" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                    <span className="sr-only"> (speaking)</span>
                  </>
                ) : null}
              </p>
            </div>
            <span
              className={cn(
                "flex size-8 shrink-0 items-center justify-center rounded-full",
                member.muted ? "bg-ink/5 text-ink-faint" : "bg-success/15 text-success",
              )}
              role="img"
              aria-label={member.muted ? "Microphone off" : "Microphone on"}
            >
              {member.muted ? <MicOff className="size-4" aria-hidden="true" /> : <Mic className="size-4" aria-hidden="true" />}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
