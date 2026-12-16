"use client";

import { Crown, ShieldCheck, ShieldOff, UserMinus } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useState, useTransition } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormAlert } from "@/components/ui/form-alert";
import { GlassCard } from "@/components/ui/glass-card";
import { removeMemberAction, setMemberRoleAction, transferOwnershipAction } from "@/features/live-rooms/room-admin-actions";
import { hueFromId } from "@/lib/profiles/profile";
import { canDo, type RoomRules } from "@/lib/rooms/permissions";
import type { LiveRoomMember } from "@/lib/rooms/types";
import { roleLabel, type RoomRole } from "@/types/rooms";
import { attempt } from "@/lib/actions/attempt";

type Pending = { kind: "remove" | "transfer"; member: LiveRoomMember } | null;

/**
 * Who is in the room. Membership comes from the database; the green dot (who has
 * the room open right now) comes from the live channel and is only shown while that
 * channel works. Hosts and moderators get the buttons their role allows; the
 * database enforces the same rules again.
 */
export function MembersPanel({
  members,
  viewerId,
  viewerRole,
  rules,
  roomId,
  maxMembers,
  onlineIds,
  presenceLive,
  onChanged,
}: {
  members: readonly LiveRoomMember[];
  viewerId: string;
  viewerRole: RoomRole;
  rules: RoomRules;
  roomId: string;
  maxMembers: number;
  onlineIds: ReadonlySet<string>;
  /** True while the live channel works, so the dots can be trusted. */
  presenceLive: boolean;
  onChanged: () => void;
}) {
  const toast = useToast();
  const reduceMotion = useReducedMotion();
  const [managing, setManaging] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const onlineCount = presenceLive ? members.filter((member) => onlineIds.has(member.userId)).length : 0;

  function changeRole(member: LiveRoomMember, role: "co_host" | "member") {
    setBusy(true);
    setProblem(null);
    startTransition(async () => {
      const result = await attempt(() => setMemberRoleAction({ roomId, userId: member.userId, role }));
      setBusy(false);
      if (!result.ok) setProblem(result.error.message);
      else toast({ title: role === "co_host" ? `${member.displayName} is now a moderator` : `${member.displayName} is a member again`, tone: "success" });
      onChanged();
    });
  }

  function confirm() {
    if (!pending) return;
    const { kind, member } = pending;
    setBusy(true);
    setProblem(null);
    startTransition(async () => {
      const result =
        kind === "remove"
          ? await attempt(() => removeMemberAction({ roomId, userId: member.userId }))
          : await attempt(() => transferOwnershipAction({ roomId, userId: member.userId }));
      setBusy(false);
      setPending(null);
      if (!result.ok) setProblem(result.error.message);
      else toast({ title: kind === "remove" ? `${member.displayName} was removed` : `${member.displayName} is the new host`, tone: "success" });
      setManaging(null);
      onChanged();
    });
  }

  return (
    <GlassCard as="section" aria-labelledby="members-heading" padded>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="members-heading" className="font-display text-2xl text-ink">
          In this room
        </h2>
        <p className="text-sm text-ink-muted" role="status">
          {members.length} / {maxMembers}
          {presenceLive ? ` · ${onlineCount} here now` : ""}
        </p>
      </div>
      {problem ? <FormAlert tone="danger" className="mt-3">{problem}</FormAlert> : null}
      <ul className="mt-4 space-y-1">
        {members.map((member) => {
          const canRole = canDo("change_role", viewerRole, rules, member.role);
          const canRemove = member.userId !== viewerId && canDo("remove_member", viewerRole, rules, member.role);
          const canTransfer = canDo("transfer_ownership", viewerRole, rules) && member.role !== "host";
          const canManage = member.userId !== viewerId && (canRole || canRemove || canTransfer);
          const open = managing === member.userId;
          const online = presenceLive && onlineIds.has(member.userId);
          return (
            <li key={member.userId} className="rounded-control px-2 py-2 transition-colors hover:bg-ink/5">
              <div className="flex items-center gap-3">
                <Avatar name={member.displayName} hue={hueFromId(member.userId)} src={member.avatarUrl} size="sm" status={presenceLive ? (online ? "online" : "offline") : undefined} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">
                    {member.displayName}
                    {member.userId === viewerId ? <span className="font-normal text-ink-muted"> (you)</span> : null}
                  </p>
                  <p className="flex min-w-0 items-center gap-2 text-xs text-ink-muted">
                    <span className="truncate">@{member.username}</span>
                    {member.role !== "member" ? (
                      <Badge tone="accent" className="shrink-0 px-2 py-0.5 text-[11px]">
                        {member.role === "host" ? <Crown className="size-3" aria-hidden="true" /> : <ShieldCheck className="size-3" aria-hidden="true" />}
                        {roleLabel(member.role)}
                      </Badge>
                    ) : null}
                  </p>
                </div>
                {canManage ? (
                  <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setManaging(open ? null : member.userId)}>
                    Manage<span className="sr-only"> {member.displayName}</span>
                  </Button>
                ) : null}
              </div>
              <AnimatePresence initial={false}>
                {open ? (
                  <motion.div
                    initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={reduceMotion ? undefined : { height: 0, opacity: 0 }}
                    transition={{ duration: 0.18 }}
                    className="overflow-hidden"
                  >
                    <div className="flex flex-wrap gap-2 pt-3 pl-11">
                      {canRole && member.role === "member" ? (
                        <Button size="sm" variant="secondary" disabled={busy} onClick={() => changeRole(member, "co_host")}>
                          <ShieldCheck className="size-4" aria-hidden="true" /> Make moderator
                        </Button>
                      ) : null}
                      {canRole && member.role === "co_host" ? (
                        <Button size="sm" variant="secondary" disabled={busy} onClick={() => changeRole(member, "member")}>
                          <ShieldOff className="size-4" aria-hidden="true" /> Remove moderator role
                        </Button>
                      ) : null}
                      {canTransfer ? (
                        <Button size="sm" variant="secondary" disabled={busy} onClick={() => setPending({ kind: "transfer", member })}>
                          <Crown className="size-4" aria-hidden="true" /> Make host
                        </Button>
                      ) : null}
                      {canRemove ? (
                        <Button size="sm" variant="danger" disabled={busy} onClick={() => setPending({ kind: "remove", member })}>
                          <UserMinus className="size-4" aria-hidden="true" /> Remove
                        </Button>
                      ) : null}
                    </div>
                  </motion.div>
                ) : null}
              </AnimatePresence>
            </li>
          );
        })}
      </ul>

      <ConfirmDialog
        open={pending !== null}
        onClose={() => setPending(null)}
        title={pending?.kind === "transfer" ? `Make ${pending.member.displayName} the host?` : `Remove ${pending?.member.displayName ?? "this person"}?`}
        description={
          pending?.kind === "transfer"
            ? "They become the host and can change settings, close or delete the room. You stay as a moderator. Only the new host can hand it back."
            : "They leave the room right away. If it is public they can join again; if it is private they need a new invitation."
        }
        confirmLabel={pending?.kind === "transfer" ? "Make host" : "Remove from room"}
        busyLabel="Working…"
        busy={busy}
        onConfirm={confirm}
      />
    </GlassCard>
  );
}
