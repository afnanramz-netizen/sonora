"use client";

import { Check, Clock, Lock, Users, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { useViewer } from "@/components/providers/auth-provider";
import { useToast } from "@/components/providers/toast-provider";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";
import { RelativeTime } from "@/components/ui/relative-time";
import { respondInvitationAction } from "@/features/live-rooms/invite-actions";
import { useInvitations } from "@/features/live-rooms/hooks/use-invitations";
import { hueFromId } from "@/lib/profiles/profile";
import type { MyInvitation } from "@/lib/rooms/types";

import { RoomCover } from "./room-cover";
import { SourceBadge } from "./source-badge";
import { attempt } from "@/lib/actions/attempt";

/**
 * Invitations to rooms: who sent each, what the room is, accept or decline. An
 * invitation that ran out says so and can only be dismissed by asking again.
 * Nothing appears here for people who were not invited, and a private room's
 * details are only shown to the person invited to it.
 */
export function InvitationsInbox({ initial }: { initial: readonly MyInvitation[] }) {
  const router = useRouter();
  const toast = useToast();
  const { viewer } = useViewer();
  const reduceMotion = useReducedMotion();
  const { invitations, failure, reload } = useInvitations(initial, viewer.id);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  if (invitations.length === 0 && !failure) return null;

  function answer(invitation: MyInvitation, accept: boolean) {
    setBusyId(invitation.id);
    startTransition(async () => {
      const result = await attempt(() => respondInvitationAction({ invitationId: invitation.id, accept }));
      setBusyId(null);
      if (!result.ok) {
        toast({ title: result.error.message, tone: "warning" });
        void reload();
        return;
      }
      if (result.data.outcome === "accepted") {
        toast({ title: `You joined ${invitation.roomName}`, tone: "success" });
        router.push(`/rooms/${invitation.roomId}`);
        return;
      }
      toast(
        result.data.outcome === "declined"
          ? { title: `Declined the invitation to ${invitation.roomName}`, tone: "info" }
          : { title: "That invitation ran out", description: "Ask for a new one.", tone: "warning" },
      );
      void reload();
    });
  }

  return (
    <section aria-labelledby="invitations-heading">
      <h2 id="invitations-heading" className="font-display text-3xl text-ink">
        Invitations
        <span className="ml-3 inline-flex min-w-6 items-center justify-center rounded-full bg-danger px-2 align-middle text-xs font-bold text-danger-ink">
          {invitations.length}
          <span className="sr-only"> waiting</span>
        </span>
      </h2>
      {failure ? <p className="mt-3 text-sm text-danger">{failure}</p> : null}
      <ul className="mt-4 grid gap-4 md:grid-cols-2">
        <AnimatePresence initial={false}>
          {invitations.map((invitation) => {
            const expired = invitation.state === "expired";
            return (
              <motion.li
                key={invitation.id}
                layout={!reduceMotion}
                initial={reduceMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduceMotion ? undefined : { opacity: 0, scale: 0.97 }}
                transition={{ duration: 0.2 }}
              >
                <GlassCard strong className="flex gap-4 p-3">
                  <RoomCover roomId={invitation.roomId} coverUrl={invitation.coverUrl} className="size-24 shrink-0 rounded-control" />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <div className="flex flex-wrap items-center gap-2">
                      <SourceBadge source={invitation.source} />
                      {invitation.isPrivate ? (
                        <Badge tone="neutral">
                          <Lock className="size-3" aria-hidden="true" /> Private
                        </Badge>
                      ) : null}
                    </div>
                    <h3 className="mt-1.5 truncate text-base font-bold text-ink">{invitation.roomName}</h3>
                    <p className="mt-1 flex items-center gap-2 text-xs text-ink-muted">
                      <Avatar name={invitation.inviter.displayName} hue={hueFromId(invitation.inviter.id)} src={invitation.inviter.avatarUrl} size="xs" />
                      <span className="truncate">
                        <span className="font-semibold text-ink">{invitation.inviter.displayName}</span> invited you
                      </span>
                    </p>
                    <p className="mt-1 flex items-center gap-3 text-xs text-ink-faint">
                      <span className="inline-flex items-center gap-1">
                        <Users className="size-3" aria-hidden="true" /> {invitation.memberCount}/{invitation.maxMembers}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="size-3" aria-hidden="true" />
                        {expired ? "Ran out" : "Sent"} <RelativeTime iso={expired ? invitation.expiresAt : invitation.createdAt} />
                      </span>
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {expired ? (
                        <Button size="sm" variant="secondary" disabled={busyId === invitation.id} onClick={() => answer(invitation, false)}>
                          <X className="size-4" aria-hidden="true" /> Dismiss
                          <span className="sr-only"> the invitation to {invitation.roomName}</span>
                        </Button>
                      ) : (
                        <>
                          <Button size="sm" disabled={busyId === invitation.id} onClick={() => answer(invitation, true)}>
                            <Check className="size-4" aria-hidden="true" /> Accept
                            <span className="sr-only"> the invitation to {invitation.roomName}</span>
                          </Button>
                          <Button size="sm" variant="secondary" disabled={busyId === invitation.id} onClick={() => answer(invitation, false)}>
                            <X className="size-4" aria-hidden="true" /> Decline
                            <span className="sr-only"> the invitation to {invitation.roomName}</span>
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                </GlassCard>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>
    </section>
  );
}
