"use client";

import { Check, Clock, Headphones, Loader2, UserCheck, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { Avatar } from "@/components/ui/avatar";
import { Button, buttonClasses } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";
import { sendFriendRequestAction } from "@/features/friends/actions";
import { followUserAction, unfollowUserAction } from "@/features/social/actions";
import { reasonLines, type ReasonLine } from "@/lib/people/present";
import type { PersonRelationship, SuggestedPerson } from "@/lib/people/types";
import { hueFromId } from "@/lib/profiles/profile";
import { attempt } from "@/lib/actions/attempt";

const REASON_ICON: Record<ReasonLine["kind"], typeof Users> = {
  mutual: Users,
  tags: Headphones,
  rooms: Headphones,
  artists: Headphones,
  follows_you: UserCheck,
};

/**
 * One person: who they are, WHY they are shown (every reason is real data), and the
 * ways to connect: follow (only when their profile is open to followers) and add as
 * a friend. What each button does is decided by the database; a refusal is said in
 * plain words.
 */
export function PersonCard({ person }: { person: SuggestedPerson }) {
  const toast = useToast();
  const [following, setFollowing] = useState(person.following);
  const [relationship, setRelationship] = useState<PersonRelationship>(person.relationship);
  const [busy, setBusy] = useState<"follow" | "friend" | null>(null);
  const lines = reasonLines(person);

  async function toggleFollow() {
    setBusy("follow");
    const result = await (following ? unfollowUserAction({ userId: person.id }) : followUserAction({ userId: person.id }));
    setBusy(null);
    if (!result.ok) {
      toast({ title: "That did not work", description: result.error.message, tone: "warning" });
      return;
    }
    setFollowing(!following);
    toast({ title: following ? `You unfollowed ${person.displayName}` : `You follow ${person.displayName}`, tone: "success" });
  }

  async function addFriend() {
    setBusy("friend");
    const result = await attempt(() => sendFriendRequestAction({ username: person.username }));
    setBusy(null);
    if (!result.ok) {
      toast({ title: "That did not work", description: result.error.message, tone: "warning" });
      return;
    }
    setRelationship("pending_out");
    toast({ title: "Friend request sent", description: `${person.displayName} will see it on their Friends page.`, tone: "success" });
  }

  return (
    <GlassCard as="article" padded className="flex h-full flex-col">
      <div className="flex items-start gap-3">
        <Link href={`/u/${person.username}`} className="shrink-0" aria-label={`Open ${person.displayName}'s profile`}>
          <Avatar name={person.displayName} hue={hueFromId(person.id)} src={person.avatarUrl} size="lg" />
        </Link>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-bold text-ink">
            <Link href={`/u/${person.username}`} className="hover:underline">
              {person.displayName}
            </Link>
          </h3>
          <p className="truncate text-xs text-ink-faint">@{person.username}</p>
          {person.bio ? <p className="mt-1.5 line-clamp-2 text-sm leading-5 text-ink-muted">{person.bio}</p> : null}
        </div>
      </div>

      {lines.length > 0 ? (
        <ul className="mt-4 space-y-1.5" aria-label={`Why ${person.displayName} is shown`}>
          {lines.map((line) => {
            const Icon = REASON_ICON[line.kind];
            return (
              <li key={line.kind} className="flex items-start gap-2 text-xs leading-5 text-ink-muted">
                <Icon className="mt-0.5 size-3.5 shrink-0 text-accent-text" aria-hidden="true" />
                <span>{line.text}</span>
              </li>
            );
          })}
        </ul>
      ) : null}

      <div className="mt-auto flex flex-wrap items-center gap-2 pt-5">
        {person.canFollow ? (
          <Button size="sm" variant={following ? "secondary" : "primary"} disabled={busy !== null} onClick={() => void toggleFollow()} aria-pressed={following}>
            {busy === "follow" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : following ? <Check className="size-4" aria-hidden="true" /> : <UserPlus className="size-4" aria-hidden="true" />}
            {following ? "Following" : "Follow"}
            <span className="sr-only"> {person.displayName}</span>
          </Button>
        ) : null}
        {relationship === "none" ? (
          <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => void addFriend()}>
            {busy === "friend" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <UserPlus className="size-4" aria-hidden="true" />} Add friend
            <span className="sr-only"> {person.displayName}</span>
          </Button>
        ) : relationship === "friend" ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-success/35 bg-success/10 px-3 py-1.5 text-xs font-semibold text-success">
            <UserCheck className="size-3.5" aria-hidden="true" /> Friends
          </span>
        ) : relationship === "pending_out" ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-ink-muted">
            <Clock className="size-3.5" aria-hidden="true" /> Request sent
          </span>
        ) : (
          <Link href="/friends" className={buttonClasses({ variant: "secondary", size: "sm" })}>
            <Clock className="size-4" aria-hidden="true" /> Answer their request
          </Link>
        )}
        <Link href={`/u/${person.username}`} className={buttonClasses({ variant: "ghost", size: "sm" })}>
          View profile<span className="sr-only"> of {person.displayName}</span>
        </Link>
      </div>
    </GlassCard>
  );
}
