import type { AchievementCategory, Rarity } from "@/lib/achievements/types";

/** The four views of the feed. The database knows the same four. */
export const FEED_FILTERS = ["all", "friends", "rooms", "achievements"] as const;
export type FeedFilter = (typeof FEED_FILTERS)[number];

/** What an item can be about. Kept in step with the check on activity_events (a test compares). */
export const FEED_KINDS = ["room_opened", "room_joined", "room_listened", "achievement", "followed"] as const;
export type FeedKind = (typeof FEED_KINDS)[number];

/** How the viewer is connected to the person who did it. */
export type FeedRelationship = "self" | "friend" | "following";

export interface FeedPerson {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface FeedRoom {
  id: string;
  name: string;
  category: string;
  musicSource: "sonora" | "spotify" | "youtube";
  memberCount: number;
}

export interface FeedAchievement {
  code: string;
  name: string;
  category: AchievementCategory;
  rarity: Rarity;
}

/** One thing a person did, as the viewer is allowed to see it. */
export interface FeedItem {
  id: string;
  kind: FeedKind;
  createdAt: string;
  relationship: FeedRelationship;
  actor: FeedPerson;
  room: FeedRoom | null;
  target: FeedPerson | null;
  achievement: FeedAchievement | null;
  /** How many people gave each reaction (people you blocked are left out). */
  reactions: Record<string, number>;
  /** The reactions that are yours. */
  mine: string[];
}

/** Where the next page starts (the database hands it back; the browser only returns it). */
export interface FeedCursor {
  score: number;
  id: string;
}

export interface FeedPage {
  items: FeedItem[];
  next: FeedCursor | null;
}

/** Someone who is listening in a public room right now. Shows the room, never the song. */
export interface ListeningNowEntry {
  user: FeedPerson;
  relationship: "friend" | "following";
  room: FeedRoom;
  since: string;
}

/** The reactions on one item after a press. */
export interface ReactionState {
  id: string;
  reactions: Record<string, number>;
  mine: string[];
}

/** The four reactions offered on a card (all from the eight chat reactions). */
export const QUICK_REACTIONS = ["❤️", "🔥", "🎉", "👍"] as const;
