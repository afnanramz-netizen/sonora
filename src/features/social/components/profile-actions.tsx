"use client";

import { Ban, Check, Clock, Flag, Loader2, MoreHorizontal, UserCheck, UserMinus, UserPlus, UserRoundPlus, UserRoundX } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { sendFriendRequestAction, removeFriendshipAction, respondFriendRequestAction } from "@/features/friends/actions";
import { MessageFriendButton } from "@/features/messaging/components/message-friend-button";
import { reportPersonAction } from "@/features/reports/actions";
import { ReportDialog } from "@/features/reports/components/report-dialog";
import type { ActionResult } from "@/types/result";
import type { FullProfile, LimitedProfile } from "@/lib/social/types";

import { blockUserAction, followUserAction, unfollowUserAction } from "../actions";
import { attempt } from "@/lib/actions/attempt";

type Subject = Pick<FullProfile | LimitedProfile, "id" | "username" | "displayName" | "relationship" | "friendshipId">;

/** Runs a server action, shows a plain sentence when it fails, and refreshes the page when it works. */
function useProfileAction() {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState(false);

  const run = (action: () => Promise<ActionResult<unknown>>, success?: { title: string; description?: string }) => {
    setBusy(true);
    startTransition(async () => {
      const result = await attempt(action);
      setBusy(false);
      if (!result.ok) {
        toast({ title: "That did not work", description: result.error.message, tone: "warning" });
        return;
      }
      if (success) toast({ ...success, tone: "success" });
      router.refresh();
    });
  };
  return { run, working: busy || pending };
}

/** Friend / request / accept, depending on what the two of you already are. */
export function FriendControl({ subject }: { subject: Subject }) {
  const { run, working } = useProfileAction();

  if (subject.relationship === "friend") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-success/35 bg-success/10 px-3.5 py-2 text-sm font-semibold text-success">
        <UserCheck className="size-4" aria-hidden="true" /> Friends
      </span>
    );
  }
  if (subject.relationship === "pending_out" && subject.friendshipId) {
    const id = subject.friendshipId;
    return (
      <Button variant="secondary" disabled={working} onClick={() => run(() => removeFriendshipAction({ friendshipId: id }), { title: "Request taken back" })}>
        <Clock className="size-4" aria-hidden="true" /> Request sent
        <span className="sr-only">. Press to take it back.</span>
      </Button>
    );
  }
  if (subject.relationship === "pending_in" && subject.friendshipId) {
    const id = subject.friendshipId;
    return (
      <span className="inline-flex flex-wrap gap-2">
        <Button disabled={working} onClick={() => run(() => respondFriendRequestAction({ friendshipId: id, accept: true }), { title: `You and ${subject.displayName} are friends` })}>
          <Check className="size-4" aria-hidden="true" /> Accept request
        </Button>
        <Button variant="ghost" disabled={working} onClick={() => run(() => respondFriendRequestAction({ friendshipId: id, accept: false }))}>
          Decline
        </Button>
      </span>
    );
  }
  if (subject.relationship === "none") {
    return (
      <Button variant="secondary" disabled={working} onClick={() => run(() => sendFriendRequestAction({ username: subject.username }), { title: "Friend request sent", description: `${subject.displayName} will see it on their Friends page.` })}>
        {working ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <UserPlus className="size-4" aria-hidden="true" />} Add friend
      </Button>
    );
  }
  return null;
}

/** Follow / Following. Only drawn for a profile that is open to followers (or that you already follow). */
export function FollowControl({ profile }: { profile: Pick<FullProfile, "id" | "displayName" | "following" | "canFollow"> }) {
  const { run, working } = useProfileAction();
  if (!profile.following && !profile.canFollow) return null;
  return profile.following ? (
    <Button variant="secondary" disabled={working} onClick={() => run(() => unfollowUserAction({ userId: profile.id }))} aria-pressed="true">
      <UserRoundX className="size-4" aria-hidden="true" /> Following
      <span className="sr-only">. Press to unfollow {profile.displayName}.</span>
    </Button>
  ) : (
    <Button disabled={working} onClick={() => run(() => followUserAction({ userId: profile.id }), { title: `You follow ${profile.displayName}` })}>
      {working ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <UserRoundPlus className="size-4" aria-hidden="true" />} Follow
    </Button>
  );
}

/** A small "more" menu with the hard-to-undo choices (block). */
export function MoreMenu({ subject, canRemoveFriend = false }: { subject: Subject; canRemoveFriend?: boolean }) {
  const { run, working } = useProfileAction();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState<"block" | "unfriend" | null>(null);
  const [reporting, setReporting] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  // A menu is used with the keyboard too: opening it puts the focus on its first choice, the arrow keys move between
  // the choices, Escape closes it and hands the focus back to its button, and a press anywhere else closes it.
  useEffect(() => {
    const element = root.current;
    if (!open || !element) return;
    const choices = () => [...element.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    choices()[0]?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        element.querySelector<HTMLElement>("button[aria-haspopup]")?.focus();
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const list = choices();
        const at = list.indexOf(document.activeElement as HTMLElement);
        list[(at + (event.key === "ArrowDown" ? 1 : -1) + list.length) % list.length]?.focus();
      }
    };
    const onPress = (event: PointerEvent) => {
      if (!element.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPress);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPress);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <Button variant="ghost" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)} className="px-3">
        <MoreHorizontal className="size-5" aria-hidden="true" />
        <span className="sr-only">More about {subject.displayName}</span>
      </Button>
      {open ? (
        <div role="menu" className="glass absolute right-0 z-20 mt-2 w-56 rounded-card p-1.5 shadow-lg">
          {canRemoveFriend && subject.friendshipId ? (
            <button role="menuitem" type="button" onClick={() => { setOpen(false); setConfirm("unfriend"); }} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-ink hover:bg-ink/10">
              <UserMinus className="size-4 text-ink-muted" aria-hidden="true" /> Remove friend
            </button>
          ) : null}
          <button role="menuitem" type="button" onClick={() => { setOpen(false); setReporting(true); }} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-ink hover:bg-ink/10">
            <Flag className="size-4 text-ink-muted" aria-hidden="true" /> Report {subject.displayName}
          </button>
          <button role="menuitem" type="button" onClick={() => { setOpen(false); setConfirm("block"); }} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-danger hover:bg-danger/10">
            <Ban className="size-4" aria-hidden="true" /> Block {subject.displayName}
          </button>
        </div>
      ) : null}

      <ReportDialog
        open={reporting}
        onClose={() => setReporting(false)}
        subject="person"
        title={`Report ${subject.displayName}`}
        description="Tell us what is wrong. A person reads every report. They are not told it was you, and nothing happens to them automatically."
        thanks="Thank you. A person will read it. You can also block them from this menu."
        send={({ reason, details }) => reportPersonAction({ userId: subject.id, reason, details })}
      />
      <ConfirmDialog
        open={confirm === "block"}
        onClose={() => setConfirm(null)}
        title={`Block ${subject.displayName}?`}
        description="They will not be able to find your profile, follow you or send you a friend request, and you will not see theirs. If you are friends, the friendship ends. They are not told. You can unblock them any time in Settings, Privacy."
        confirmLabel="Block"
        busyLabel="Blocking…"
        busy={working}
        onConfirm={() => {
          run(() => blockUserAction({ userId: subject.id }), { title: `${subject.displayName} is blocked` });
          setConfirm(null);
        }}
      />
      <ConfirmDialog
        open={confirm === "unfriend"}
        onClose={() => setConfirm(null)}
        title={`Remove ${subject.displayName} as a friend?`}
        description="You will no longer be friends. You can send a new request later."
        confirmLabel="Remove friend"
        busyLabel="Removing…"
        busy={working}
        onConfirm={() => {
          const id = subject.friendshipId;
          setConfirm(null);
          if (id) run(() => removeFriendshipAction({ friendshipId: id }), { title: "Friend removed" });
        }}
      />
    </div>
  );
}

/** The row of buttons under another person's name. */
export function OtherPersonActions({ profile }: { profile: FullProfile | LimitedProfile }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {!profile.limited ? <FollowControl profile={profile} /> : null}
      <FriendControl subject={profile} />
      {profile.relationship === "friend" ? <MessageFriendButton friendId={profile.id} name={profile.displayName} /> : null}
      <MoreMenu subject={profile} canRemoveFriend={profile.relationship === "friend"} />
    </div>
  );
}
