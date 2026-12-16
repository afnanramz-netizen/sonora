"use client";

import { Check, Copy, Link2, Send, UserPlus, X } from "lucide-react";
import { useState, useTransition } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FormAlert } from "@/components/ui/form-alert";
import { Modal } from "@/components/ui/modal";
import { RelativeTime } from "@/components/ui/relative-time";
import { SearchBar } from "@/components/ui/search-bar";
import { Tabs, panelId, tabId } from "@/components/ui/tabs";
import {
  createInviteLinkAction,
  inviteFriendAction,
  revokeInvitationAction,
  revokeInviteLinkAction,
  type CreatedInviteLink,
} from "@/features/live-rooms/invite-actions";
import { useRoomInvites } from "@/features/live-rooms/hooks/use-room-invites";
import { hueFromId } from "@/lib/profiles/profile";
import { canDo, type RoomRules } from "@/lib/rooms/permissions";
import { LINK_LIFETIME_OPTIONS } from "@/lib/rooms/settings";
import type { LiveRoomMember, RoomInvitationItem } from "@/lib/rooms/types";
import type { RoomRole } from "@/types/rooms";
import { attempt } from "@/lib/actions/attempt";

type InviteTab = "friends" | "link" | "sent";

const USE_CHOICES = [1, 5, 10, 25, 50, 100] as const;

const STATE_LABEL: Record<RoomInvitationItem["state"], string> = {
  pending: "Waiting",
  accepted: "Joined",
  declined: "Declined",
  revoked: "Taken back",
  expired: "Ran out",
};

/**
 * Invite people to a room: friends (a direct invitation they answer), or a link
 * for anyone else (it expires, has a use limit and can be switched off). The
 * window only offers what this person's role allows (src/lib/rooms/permissions.ts);
 * the database enforces the same rules whatever is clicked.
 */
export function InvitePanel({
  open,
  onClose,
  roomId,
  roomName,
  role,
  rules,
  members,
}: {
  open: boolean;
  onClose: () => void;
  roomId: string;
  roomName: string;
  role: RoomRole;
  rules: RoomRules;
  members: readonly LiveRoomMember[];
}) {
  const toast = useToast();
  const { state, reload } = useRoomInvites(roomId, open);
  const [tab, setTab] = useState<InviteTab>("friends");
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [maxUses, setMaxUses] = useState<number>(5);
  const [lifetimeHours, setLifetimeHours] = useState<number>(24);
  const [created, setCreated] = useState<{ url: string; link: CreatedInviteLink } | null>(null);
  const [, startTransition] = useTransition();

  const canInvite = canDo("invite_friend", role, rules);
  const canLink = canDo("create_link", role, rules);

  const memberIds = new Set(members.map((member) => member.userId));
  const waiting = new Set(state.invitations.filter((item) => item.state === "pending").map((item) => item.invitee.id));
  const candidates = state.friends.filter(
    (friend) => !memberIds.has(friend.userId) && `${friend.displayName} ${friend.username}`.toLowerCase().includes(query.trim().toLowerCase()),
  );

  function run(id: string, work: () => Promise<{ ok: boolean; message?: string }>, done?: () => void) {
    setBusyId(id);
    setProblem(null);
    startTransition(async () => {
      const result = await work();
      setBusyId(null);
      if (!result.ok) setProblem(result.message ?? "That did not work. Try again.");
      else done?.();
      void reload();
    });
  }

  function invite(friendId: string, name: string) {
    run(
      friendId,
      async () => {
        const result = await attempt(() => inviteFriendAction({ roomId, friendId }));
        return result.ok ? { ok: true } : { ok: false, message: result.error.message };
      },
      () => toast({ title: `Invited ${name}`, description: "They can accept from their Rooms page.", tone: "success" }),
    );
  }

  function makeLink() {
    run("new-link", async () => {
      const result = await attempt(() => createInviteLinkAction({ roomId, maxUses, lifetimeHours }));
      if (!result.ok) return { ok: false, message: result.error.message };
      // The token exists only in this answer: show it now, once.
      setCreated({ url: `${window.location.origin}${result.data.path}`, link: result.data });
      return { ok: true };
    });
  }

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: "Link copied", description: "Anyone signed in to SONORA who opens it can join, until it expires or runs out.", tone: "success" });
    } catch {
      toast({ title: "Could not copy the link", description: "Select it and copy it by hand.", tone: "warning" });
    }
  }

  const tabs = [
    { id: "friends", label: "Friends" },
    { id: "link", label: "Link" },
    { id: "sent", label: `Sent${state.invitations.filter((item) => item.state === "pending").length ? ` (${state.invitations.filter((item) => item.state === "pending").length})` : ""}` },
  ];

  return (
    <Modal open={open} onClose={onClose} title="Invite people" description={`Bring people into ${roomName}.`} size="lg">
      <Tabs tabs={tabs} value={tab} onChange={(id) => setTab(id as InviteTab)} prefix="invite" label="Ways to invite" />
      {problem ? <FormAlert tone="danger" className="mt-4">{problem}</FormAlert> : null}
      {state.phase === "failed" ? <FormAlert tone="danger" className="mt-4">{state.failure}</FormAlert> : null}

      <div role="tabpanel" id={panelId("invite", tab)} aria-labelledby={tabId("invite", tab)} className="mt-5">
        {tab === "friends" ? (
          !canInvite ? (
            <EmptyState icon={<UserPlus className="size-6" />} title="You cannot invite friends here" description="The host chose who can invite people to this room." />
          ) : state.phase === "loading" ? (
            <p className="text-sm text-ink-muted" role="status">Loading your friends…</p>
          ) : state.friends.length === 0 ? (
            <EmptyState icon={<UserPlus className="size-6" />} title="No friends to invite yet" description="Add friends on the Friends page, then invite them here. Or share a link from the Link tab." />
          ) : (
            <div className="space-y-4">
              <SearchBar value={query} onChange={setQuery} label="Search friends" placeholder="Search your friends..." />
              {candidates.length === 0 ? (
                <p className="text-sm text-ink-muted" role="status">
                  {query.trim() ? "No friends match." : "All your friends are already in this room."}
                </p>
              ) : (
                <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {candidates.map((friend) => {
                    const invited = waiting.has(friend.userId);
                    return (
                      <li key={friend.userId} className="glass flex items-center gap-3 rounded-control p-3">
                        <Avatar name={friend.displayName} hue={hueFromId(friend.userId)} src={friend.avatarUrl} size="md" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-ink">{friend.displayName}</p>
                          <p className="truncate text-xs text-ink-muted">@{friend.username}</p>
                        </div>
                        {invited ? (
                          <Badge tone="pending">
                            <Check className="size-3" aria-hidden="true" /> Invited
                          </Badge>
                        ) : (
                          <Button size="sm" disabled={busyId === friend.userId} onClick={() => invite(friend.userId, friend.displayName)}>
                            <Send className="size-4" aria-hidden="true" /> Invite
                            <span className="sr-only"> {friend.displayName}</span>
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )
        ) : null}

        {tab === "link" ? (
          <div className="space-y-5">
            {!rules.linksEnabled ? (
              <FormAlert tone="info">Invitation links are switched off for this room. The host can turn them back on in the room&apos;s settings.</FormAlert>
            ) : !canLink ? (
              <FormAlert tone="info">The host chose who can invite people to this room, and that does not include you.</FormAlert>
            ) : (
              <div className="glass space-y-4 rounded-control p-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block text-sm font-semibold text-ink">
                    How many people can use it
                    <select className="glass field-edge mt-2 h-11 w-full rounded-control px-3 text-sm font-normal text-ink" value={maxUses} onChange={(event) => setMaxUses(Number(event.target.value))}>
                      {USE_CHOICES.map((choice) => (
                        <option key={choice} value={choice}>
                          {choice === 1 ? "1 person (single use)" : `${choice} people`}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-sm font-semibold text-ink">
                    It expires after
                    <select className="glass field-edge mt-2 h-11 w-full rounded-control px-3 text-sm font-normal text-ink" value={lifetimeHours} onChange={(event) => setLifetimeHours(Number(event.target.value))}>
                      {LINK_LIFETIME_OPTIONS.map((choice) => (
                        <option key={choice.hours} value={choice.hours}>
                          {choice.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <Button disabled={busyId === "new-link"} onClick={makeLink}>
                  <Link2 className="size-4" aria-hidden="true" /> {busyId === "new-link" ? "Making link…" : "Make a link"}
                </Button>
              </div>
            )}

            {created ? (
              <FormAlert tone="success">
                <p className="font-semibold">Your link is ready. This is the only time it is shown.</p>
                <p className="mt-1 text-xs text-ink-muted">
                  It works for {created.link.maxUses === 1 ? "one person" : `up to ${created.link.maxUses} people`} and expires <RelativeTime iso={created.link.expiresAt} />. Copy it now: SONORA keeps only a scrambled fingerprint of it and cannot show it again.
                </p>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <input readOnly value={created.url} aria-label="Invitation link" onFocus={(event) => event.currentTarget.select()} className="glass field-edge h-11 min-w-0 flex-1 rounded-control px-3 font-mono text-xs text-ink" />
                  <Button onClick={() => void copy(created.url)}>
                    <Copy className="size-4" aria-hidden="true" /> Copy link
                  </Button>
                </div>
              </FormAlert>
            ) : null}

            <div>
              <h3 className="text-sm font-semibold text-ink">Links made for this room</h3>
              {state.links.length === 0 ? (
                <p className="mt-2 text-sm text-ink-muted">None yet.</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {state.links.map((link) => (
                    <li key={link.id} className="glass flex flex-wrap items-center gap-3 rounded-control p-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-ink">
                          {link.useCount} of {link.maxUses} used
                          <span className="font-normal text-ink-muted"> · by {link.creatorName}</span>
                        </p>
                        <p className="text-xs text-ink-muted">
                          {link.state === "expired" ? "Expired " : "Expires "}
                          <RelativeTime iso={link.expiresAt} />
                        </p>
                      </div>
                      <Badge tone={link.state === "active" ? "ready" : "pending"}>
                        {link.state === "active" ? "Active" : link.state === "used_up" ? "Used up" : link.state === "expired" ? "Expired" : "Switched off"}
                      </Badge>
                      {link.state === "active" ? (
                        <Button size="sm" variant="secondary" disabled={busyId === link.id} onClick={() => run(link.id, async () => { const result = await attempt(() => revokeInviteLinkAction({ linkId: link.id })); return result.ok ? { ok: true } : { ok: false, message: result.error.message }; })}>
                          <X className="size-4" aria-hidden="true" /> Switch off
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}

        {tab === "sent" ? (
          state.invitations.length === 0 ? (
            <EmptyState icon={<Send className="size-6" />} title="No invitations sent" description="Invitations you send to friends are listed here until they answer." />
          ) : (
            <ul className="max-h-80 space-y-2 overflow-y-auto pr-1">
              {state.invitations.map((item) => (
                <li key={item.id} className="glass flex items-center gap-3 rounded-control p-3">
                  <Avatar name={item.invitee.displayName} hue={hueFromId(item.invitee.id)} src={item.invitee.avatarUrl} size="md" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">{item.invitee.displayName}</p>
                    <p className="truncate text-xs text-ink-muted">
                      Invited by {item.inviterName} · <RelativeTime iso={item.createdAt} />
                    </p>
                  </div>
                  <Badge tone={item.state === "pending" ? "accent" : item.state === "accepted" ? "ready" : "pending"}>{STATE_LABEL[item.state]}</Badge>
                  {item.state === "pending" ? (
                    <Button size="sm" variant="secondary" disabled={busyId === item.id} onClick={() => run(item.id, async () => { const result = await attempt(() => revokeInvitationAction({ invitationId: item.id })); return result.ok ? { ok: true } : { ok: false, message: result.error.message }; })}>
                      Take back<span className="sr-only"> the invitation to {item.invitee.displayName}</span>
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )
        ) : null}
      </div>
    </Modal>
  );
}
