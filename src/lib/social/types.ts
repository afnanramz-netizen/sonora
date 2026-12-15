/** Who may see a part of a profile. The same words the database uses. */
export const PROFILE_VISIBILITIES = ["everyone", "friends", "private"] as const;
export type ProfileVisibility = (typeof PROFILE_VISIBILITIES)[number];

export const SECTION_VISIBILITIES = ["everyone", "friends", "nobody"] as const;
export type SectionVisibility = (typeof SECTION_VISIBILITIES)[number];

export interface PrivacySettings {
  profileVisibility: ProfileVisibility;
  artistsVisibility: SectionVisibility;
  historyVisibility: SectionVisibility;
  /** Who sees your badges. Null when the server has not had the achievements update yet. */
  achievementsVisibility: SectionVisibility | null;
  /** Who sees what you do (rooms, achievements, listening now). Null when the server has not had the feed update. */
  activityVisibility: SectionVisibility | null;
}

/** What the database says the viewer is to the person whose profile they open. */
export type Relationship = "self" | "friend" | "pending_out" | "pending_in" | "none";

/** A small person card: enough to show a name and picture and open their profile. */
export interface PersonLite {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

/** The card a viewer gets when the owner's settings do not let them in. */
export interface LimitedProfile {
  limited: true;
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  relationship: Relationship;
  /** The request to answer or take back, when there is one. */
  friendshipId: string | null;
}

import type { ProfileBadge } from "@/lib/achievements/types";

export interface RecentPlay {
  provider: "spotify" | "youtube" | "sonora";
  id: string;
  playedAt: string;
}

export interface FullProfile {
  limited: false;
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  coverUrl: string | null;
  bio: string;
  favoriteGenres: string[];
  listeningInterests: string[];
  createdAt: string;
  relationship: Relationship;
  friendshipId: string | null;
  following: boolean;
  followedBy: boolean;
  canFollow: boolean;
  counts: { friends: number; followers: number; following: number };
  mutual: { count: number; people: PersonLite[] };
  /** Spotify artist ids; null when the owner does not share them with this viewer. */
  artistIds: string[] | null;
  /** Null when the owner does not share them with this viewer. */
  recent: RecentPlay[] | null;
  /** The newest badges; null when the owner does not share them with this viewer (or the server has not had the update). */
  achievements: ProfileBadge[] | null;
  /** How many badges in all, when they are shared. */
  achievementCount: number | null;
  /** Only ever present on your own profile. */
  privacy: PrivacySettings | null;
}

export type PublicProfile = LimitedProfile | FullProfile;

/** A person on a follower, following or blocked list. */
export interface FollowPerson extends PersonLite {
  followedAt: string;
  isFriend: boolean;
}

export interface BlockedPerson extends PersonLite {
  blockedAt: string;
}
