import "server-only";

import { getSupabasePublicConfig, isSupabaseConfigured } from "@/config/env.public";
import { createSupabaseServerClient } from "@/lib/supabase/server";

import { parseSummary } from "./parse";
import type { ListeningSummary } from "./types";

export type InsightsLoaded<T> = { status: "ok"; data: T } | { status: "rate_limited" } | { status: "unavailable" };

/** The person's saved time zone, or null when they never chose one. "unavailable" when the server has not had the update. */
export async function loadTimeZone(): Promise<InsightsLoaded<string | null>> {
  if (!isSupabaseConfigured()) return { status: "unavailable" };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("get_my_time_zone");
  if (error) return { status: "unavailable" };
  return { status: "ok", data: typeof data === "string" ? data : null };
}

/** The person's own listening between two dates (both included). The database answers only for the person asking. */
export async function loadSummary(from: string, to: string): Promise<InsightsLoaded<ListeningSummary>> {
  if (!isSupabaseConfigured()) return { status: "unavailable" };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("get_listening_summary", { p_from: from, p_to: to });
  if (error) return error.code === "54000" || (error.message ?? "").includes("rate_limited") ? { status: "rate_limited" } : { status: "unavailable" };
  const summary = parseSummary(data, getSupabasePublicConfig().url);
  return summary ? { status: "ok", data: summary } : { status: "unavailable" };
}
