import type { AchievementCategory, AchievementItem, Rarity } from "./types";

export const RARITY_LABEL: Record<Rarity, string> = { common: "Common", uncommon: "Uncommon", rare: "Rare", epic: "Epic" };

export const CATEGORY_LABEL: Record<AchievementCategory, string> = {
  listening: "Listening",
  social: "Social",
  rooms: "Rooms",
  voice: "Voice",
  community: "Community",
};

/**
 * The colour of each rarity. Calm metals, not neon: silver, arctic blue,
 * periwinkle and champagne gold. Used for the medal's ring and glow.
 */
export const RARITY_COLOR: Record<Rarity, { ring: string; glow: string; text: string }> = {
  common: { ring: "#b9c9d3", glow: "rgb(185 201 211 / 0.35)", text: "#c9d7df" },
  uncommon: { ring: "#6daec8", glow: "rgb(109 174 200 / 0.4)", text: "#9bd0e4" },
  rare: { ring: "#9aa5f5", glow: "rgb(154 165 245 / 0.42)", text: "#b9c1fb" },
  epic: { ring: "#e7bd77", glow: "rgb(231 189 119 / 0.45)", text: "#f0d29c" },
};

/** "3 of 5 friends"; once earned, "5 of 5 friends". */
export function progressText(item: Pick<AchievementItem, "progress" | "target" | "unit">): string {
  return `${item.progress} of ${item.target} ${item.unit}`;
}

/** 0 to 100, whole numbers. */
export function progressPercent(item: Pick<AchievementItem, "progress" | "target">): number {
  if (item.target <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((item.progress / item.target) * 100)));
}

export function isUnlocked(item: Pick<AchievementItem, "unlockedAt">): boolean {
  return item.unlockedAt !== null;
}

/** Earned ones first (newest first), then the rest in their usual order. */
export function collectionOrder(items: readonly AchievementItem[]): AchievementItem[] {
  const earned = items.filter(isUnlocked).sort((a, b) => (b.unlockedAt ?? "").localeCompare(a.unlockedAt ?? "") || a.code.localeCompare(b.code));
  const locked = items.filter((item) => !isUnlocked(item));
  return [...earned, ...locked];
}

/** Newest unlock first, for the history list. */
export function historyOrder(items: readonly AchievementItem[]): AchievementItem[] {
  return items.filter(isUnlocked).sort((a, b) => (b.unlockedAt ?? "").localeCompare(a.unlockedAt ?? "") || a.code.localeCompare(b.code));
}

export function summarize(items: readonly AchievementItem[]): { unlocked: number; total: number; unseen: number } {
  return { unlocked: items.filter(isUnlocked).length, total: items.length, unseen: items.filter((item) => isUnlocked(item) && !item.seen).length };
}

export function filterByCategory(items: readonly AchievementItem[], category: AchievementCategory | "all"): AchievementItem[] {
  return category === "all" ? [...items] : items.filter((item) => item.category === category);
}
