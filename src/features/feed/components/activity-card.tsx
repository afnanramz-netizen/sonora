"use client";

import { DoorOpen, EyeOff, Headphones, Radio, UserPlus } from "lucide-react";
import Link from "next/link";

import { Avatar } from "@/components/ui/avatar";
import { GlassCard } from "@/components/ui/glass-card";
import { RelativeTime } from "@/components/ui/relative-time";
import { AchievementBadge } from "@/features/achievements/components/achievement-badge";
import { RARITY_LABEL } from "@/lib/achievements/present";
import { RELATIONSHIP_LABEL, sentenceOf, sentenceText } from "@/lib/feed/present";
import type { FeedItem, FeedPerson, FeedRoom } from "@/lib/feed/types";
import { hueFromId } from "@/lib/profiles/profile";

import { ReactionBar } from "./reaction-bar";

const SOURCE_LABEL: Record<FeedRoom["musicSource"], string> = { spotify: "Spotify", youtube: "YouTube", sonora: "SONORA Music" };

const profileHref = (person: FeedPerson, viewerId: string) => (person.id === viewerId ? "/profile" : `/u/${person.username}`);

/** The small round icon that says what kind of thing happened. */
function KindIcon({ kind }: { kind: FeedItem["kind"] }) {
  const Icon = kind === "room_opened" ? DoorOpen : kind === "room_listened" ? Headphones : kind === "followed" ? UserPlus : Radio;
  return (
    <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-border-strong bg-ink/5 text-accent-text" aria-hidden="true">
      <Icon className="size-5" />
    </span>
  );
}

/** The line itself: who did what, with names that open profiles and rooms. Plain text and links only. */
export function Sentence({ item, viewerId }: { item: FeedItem; viewerId: string }) {
  const sentence = sentenceOf(item, viewerId);
  return (
    <p className="text-sm leading-6 text-ink-muted">
      <Link href={profileHref(item.actor, viewerId)} className="font-bold text-ink hover:underline">
        {sentence.who}
      </Link>{" "}
      {sentence.verb}
      {sentence.what ? (
        <>
          {" "}
          {sentence.what.href ? (
            <Link href={sentence.what.href} className="font-semibold text-ink hover:underline">
              {sentence.what.label}
            </Link>
          ) : (
            <span className="font-semibold text-ink">{sentence.what.label}</span>
          )}
        </>
      ) : null}
    </p>
  );
}

/** What the item is about, as a small tile under the sentence. */
function Detail({ item, viewerId }: { item: FeedItem; viewerId: string }) {
  if (item.room) {
    const room = item.room;
    return (
      <Link
        href={`/rooms/${room.id}`}
        className="mt-4 flex items-center gap-3 rounded-2xl border border-border bg-ink/5 px-4 py-3 transition-colors hover:border-accent/50"
      >
        <KindIcon kind={item.kind} />
        <span className="min-w-0">
          <span className="block truncate font-semibold text-ink">{room.name}</span>
          <span className="block text-xs text-ink-faint">
            {room.category} · {SOURCE_LABEL[room.musicSource]} · {room.memberCount} {room.memberCount === 1 ? "member" : "members"}
          </span>
        </span>
      </Link>
    );
  }
  if (item.achievement) {
    const achievement = item.achievement;
    return (
      <div className="mt-4 flex items-center gap-3 rounded-2xl border border-border bg-ink/5 px-4 py-3">
        <AchievementBadge code={achievement.code} category={achievement.category} rarity={achievement.rarity} size="sm" />
        <span className="min-w-0">
          <span className="block truncate font-semibold text-ink">{achievement.name}</span>
          <span className="block text-xs text-ink-faint">{RARITY_LABEL[achievement.rarity]} achievement</span>
        </span>
      </div>
    );
  }
  if (item.target) {
    const target = item.target;
    return (
      <Link
        href={profileHref(target, viewerId)}
        className="mt-4 flex items-center gap-3 rounded-2xl border border-border bg-ink/5 px-4 py-3 transition-colors hover:border-accent/50"
      >
        <Avatar name={target.displayName} hue={hueFromId(target.id)} src={target.avatarUrl} size="md" />
        <span className="min-w-0">
          <span className="block truncate font-semibold text-ink">{target.id === viewerId ? "You" : target.displayName}</span>
          <span className="block text-xs text-ink-faint">@{target.username}</span>
        </span>
      </Link>
    );
  }
  return null;
}

/** One item of the feed: the person, what they did, what it was about, and reactions. */
export function ActivityCard({
  item,
  viewerId,
  onToggleReaction,
  onRemove,
}: {
  item: FeedItem;
  viewerId: string;
  onToggleReaction: (item: FeedItem, emoji: string) => void;
  onRemove: (item: FeedItem) => void;
}) {
  const mine = item.actor.id === viewerId;
  return (
    <GlassCard as="article" padded aria-label={sentenceText(item, viewerId)}>
      <div className="flex items-start gap-3">
        <Link href={profileHref(item.actor, viewerId)} className="shrink-0" aria-label={`Open ${mine ? "your" : `${item.actor.displayName}'s`} profile`}>
          <Avatar name={item.actor.displayName} hue={hueFromId(item.actor.id)} src={item.actor.avatarUrl} size="md" />
        </Link>
        <div className="min-w-0 flex-1">
          <Sentence item={item} viewerId={viewerId} />
          <p className="mt-0.5 text-xs text-ink-faint">
            <RelativeTime iso={item.createdAt} /> · {RELATIONSHIP_LABEL[item.relationship]}
          </p>
        </div>
        {mine ? (
          <button
            type="button"
            onClick={() => onRemove(item)}
            className="-mt-1 -mr-1 inline-flex size-9 shrink-0 items-center justify-center rounded-full text-ink-faint transition-colors hover:bg-ink/8 hover:text-ink"
            aria-label="Remove from feed"
          >
            <EyeOff className="size-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>
      <Detail item={item} viewerId={viewerId} />
      <ReactionBar item={item} onToggle={onToggleReaction} />
    </GlassCard>
  );
}
