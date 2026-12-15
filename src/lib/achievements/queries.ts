import "server-only";

import { isSupabaseConfigured } from "@/config/env.public";
import { createSupabaseServerClient } from "@/lib/supabase/server";

import { parseAchievements } from "./parse";
import type { AchievementItem } from "./types";

export type AchievementsLoaded = { status: "ok"; items: AchievementItem[] } | { status: "rate_limited" } | { status: "unavailable" };

/**
 * Your own achievements with your own progress. Reading also unlocks anything you
 * have already reached (the database does that, from the real records), so an
 * achievement is never missed because it was earned before it existed.
 */
export async function loadAchievements(): Promise<AchievementsLoaded> {
  if (!isSupabaseConfigured()) return { status: "unavailable" };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("get_my_achievements");
  if (error) return error.code === "54000" || (error.message ?? "").includes("rate_limited") ? { status: "rate_limited" } : { status: "unavailable" };
  const items = parseAchievements(data);
  return items ? { status: "ok", items } : { status: "unavailable" };
}
