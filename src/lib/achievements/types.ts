export const ACHIEVEMENT_CATEGORIES = ["listening", "social", "rooms", "voice", "community"] as const;
export type AchievementCategory = (typeof ACHIEVEMENT_CATEGORIES)[number];

export const RARITIES = ["common", "uncommon", "rare", "epic"] as const;
export type Rarity = (typeof RARITIES)[number];

/** One achievement with the person's own progress. Locked ones have `unlockedAt` null. */
export interface AchievementItem {
  code: string;
  name: string;
  description: string;
  category: AchievementCategory;
  rarity: Rarity;
  target: number;
  unit: string;
  /** Already capped at the target. */
  progress: number;
  unlockedAt: string | null;
  /** Has the person seen the "unlocked" reveal? */
  seen: boolean;
}

/** An unlock the person has not seen yet. */
export interface UnseenAchievement {
  code: string;
  name: string;
  description: string;
  category: AchievementCategory;
  rarity: Rarity;
  unlockedAt: string;
}

/** A badge on a profile. */
export interface ProfileBadge {
  code: string;
  name: string;
  category: AchievementCategory;
  rarity: Rarity;
  unlockedAt: string;
}
