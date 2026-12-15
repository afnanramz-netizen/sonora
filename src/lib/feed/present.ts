import { REACTION_LABEL, type ReactionEmoji } from "@/lib/messaging/reactions";

import type { FeedFilter, FeedItem, FeedKind, FeedPage, FeedRelationship } from "./types";

/** The words on the filter pills. */
export const FILTER_LABEL: Record<FeedFilter, string> = {
  all: "All",
  friends: "Friends",
  rooms: "Rooms",
  achievements: "Achievements",
};

export function filterFromLabel(label: string): FeedFilter | null {
  for (const [filter, text] of Object.entries(FILTER_LABEL)) if (text === label) return filter as FeedFilter;
  return null;
}

/** What to say when a view has nothing in it. Honest: nothing is invented to fill it. */
export const EMPTY_TEXT: Record<FeedFilter, { title: string; description: string }> = {
  all: {
    title: "Nothing here yet",
    description: "When you, your friends or people you follow open or join public rooms, listen together or unlock achievements, it shows up here.",
  },
  friends: { title: "No friend activity yet", description: "Friends' activity shows up here once they open or join a public room or unlock something." },
  rooms: { title: "No room activity yet", description: "Public rooms that you, your friends or people you follow open, join or listen in appear here." },
  achievements: { title: "No achievements yet", description: "Achievements you and your friends unlock appear here, if their owners share them." },
};

export const RELATIONSHIP_LABEL: Record<FeedRelationship, string> = { self: "You", friend: "Friend", following: "Following" };

/** The sentence's action word for each kind. */
const VERB: Record<FeedKind, string> = {
  room_opened: "opened the room",
  room_joined: "joined",
  room_listened: "listened in",
  achievement: "unlocked",
  followed: "started following",
};

export interface ItemSentence {
  /** Who: "You" for yourself, otherwise the display name. */
  who: string;
  verb: string;
  /** What it was about, with where a click should go (null when it is only text). */
  what: { label: string; href: string | null } | null;
}

/** The pieces of a card's sentence. Plain text and addresses only, never HTML. */
export function sentenceOf(item: FeedItem, viewerId: string): ItemSentence {
  const who = item.actor.id === viewerId ? "You" : item.actor.displayName;
  switch (item.kind) {
    case "room_opened":
    case "room_joined":
    case "room_listened":
      return { who, verb: VERB[item.kind], what: item.room ? { label: item.room.name, href: `/rooms/${item.room.id}` } : null };
    case "achievement":
      return { who, verb: VERB.achievement, what: item.achievement ? { label: item.achievement.name, href: null } : null };
    case "followed": {
      if (!item.target) return { who, verb: VERB.followed, what: null };
      if (item.target.id === viewerId) return { who, verb: VERB.followed, what: { label: "you", href: null } };
      return { who, verb: VERB.followed, what: { label: item.target.displayName, href: `/u/${item.target.username}` } };
    }
  }
}

/** The same sentence as one line of plain text (screen readers, tests). */
export function sentenceText(item: FeedItem, viewerId: string): string {
  const s = sentenceOf(item, viewerId);
  return s.what ? `${s.who} ${s.verb} ${s.what.label}` : `${s.who} ${s.verb}`;
}

/** The spoken name of a reaction button. */
export function reactionName(emoji: string): string {
  return REACTION_LABEL[emoji as ReactionEmoji] ?? "reaction";
}

/** Total reactions on an item. */
export function reactionTotal(item: FeedItem): number {
  return Object.values(item.reactions).reduce((sum, n) => sum + n, 0);
}

/** An item with its reactions replaced (the answer from the server, or a guess shown at once). */
export function withReactions(item: FeedItem, reactions: Record<string, number>, mine: string[]): FeedItem {
  return { ...item, reactions, mine };
}

/** Your press, shown before the server answers: add the emoji if you do not have it, take it away if you do. */
export function guessReaction(item: FeedItem, emoji: string): FeedItem {
  const has = item.mine.includes(emoji);
  const reactions = { ...item.reactions };
  const next = (reactions[emoji] ?? 0) + (has ? -1 : 1);
  if (next > 0) reactions[emoji] = next;
  else delete reactions[emoji];
  const mine = has ? item.mine.filter((e) => e !== emoji) : [...item.mine, emoji];
  return withReactions(item, reactions, mine);
}

/** Adds a later page to what is already shown, leaving out anything already there. */
export function appendPage(shown: readonly FeedItem[], page: FeedPage): FeedItem[] {
  const have = new Set(shown.map((item) => item.id));
  return [...shown, ...page.items.filter((item) => !have.has(item.id))];
}

/** True when the first page holds something the shown list does not have (a "new activity" notice). */
export function hasNewer(shown: readonly FeedItem[], firstPage: readonly FeedItem[]): boolean {
  const have = new Set(shown.map((item) => item.id));
  return firstPage.some((item) => !have.has(item.id));
}
