import { z } from "zod";

import { ACHIEVEMENT_CATEGORIES, RARITIES, type AchievementItem, type UnseenAchievement } from "./types";

const category = z.enum(ACHIEVEMENT_CATEGORIES);
const rarity = z.enum(RARITIES);
const code = z.string().regex(/^[a-z][a-z0-9_]{2,40}$/);
const count = z.coerce.number().int().min(0);

const itemSchema = z.object({
  code,
  name: z.string().min(1).max(40),
  description: z.string().min(1).max(200),
  category,
  rarity,
  target: count.min(1),
  unit: z.string().min(1).max(30),
  progress: count,
  unlocked_at: z.string().nullable(),
  seen: z.boolean(),
});

const unseenSchema = z.object({
  code,
  name: z.string().min(1).max(40),
  description: z.string().min(1).max(200),
  category,
  rarity,
  unlocked_at: z.string(),
});

/**
 * What get_my_achievements returns, checked. A row that does not fit is dropped,
 * never drawn half; a progress beyond the target is shown as the target.
 */
export function parseAchievements(raw: unknown): AchievementItem[] | null {
  if (typeof raw !== "object" || raw === null || !Array.isArray((raw as { items?: unknown }).items)) return null;
  return (raw as { items: unknown[] }).items.flatMap((entry) => {
    const parsed = itemSchema.safeParse(entry);
    if (!parsed.success) return [];
    const row = parsed.data;
    return [{ code: row.code, name: row.name, description: row.description, category: row.category, rarity: row.rarity, target: row.target, unit: row.unit, progress: Math.min(row.progress, row.target), unlockedAt: row.unlocked_at, seen: row.seen }];
  });
}

export function parseUnseen(raw: unknown): UnseenAchievement[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    const parsed = unseenSchema.safeParse(entry);
    if (!parsed.success) return [];
    const row = parsed.data;
    return [{ code: row.code, name: row.name, description: row.description, category: row.category, rarity: row.rarity, unlockedAt: row.unlocked_at }];
  });
}
