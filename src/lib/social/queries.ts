import "server-only";

import { getSupabasePublicConfig, isSupabaseConfigured } from "@/config/env.public";
import { createSupabaseServerClient } from "@/lib/supabase/server";

import { parsePrivacy } from "./privacy";
import { parseBlockRows, parsePublicProfile } from "./public-profile";
import type { BlockedPerson, PrivacySettings, PublicProfile } from "./types";

/** The result of reading something that may not be there yet, or may be hidden from this viewer. */
export type Loaded<T> =
  | { status: "ok"; data: T }
  | { status: "not_found" }
  | { status: "rate_limited" }
  | { status: "unavailable" };

/**
 * Someone's profile, as the signed-in viewer is allowed to see it. The database
 * function decides everything (settings, friendship, blocks); this only reads its
 * answer. "not_found" covers a person who does not exist AND one who blocked you
 * or whom you blocked: the two look the same on purpose.
 */
export async function loadProfile(username: string): Promise<Loaded<PublicProfile>> {
  if (!isSupabaseConfigured()) return { status: "unavailable" };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("get_profile", { p_username: username });
  if (error) {
    if (error.code === "54000" || (error.message ?? "").includes("rate_limited")) return { status: "rate_limited" };
    return { status: "unavailable" };
  }
  if (data === null || data === undefined) return { status: "not_found" };
  const profile = parsePublicProfile(data, getSupabasePublicConfig().url);
  return profile ? { status: "ok", data: profile } : { status: "unavailable" };
}

export async function loadMyPrivacy(): Promise<Loaded<PrivacySettings>> {
  if (!isSupabaseConfigured()) return { status: "unavailable" };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("get_my_privacy");
  if (error) return { status: "unavailable" };
  const parsed = parsePrivacy(data);
  return parsed ? { status: "ok", data: parsed } : { status: "unavailable" };
}

export async function loadBlocks(): Promise<Loaded<BlockedPerson[]>> {
  if (!isSupabaseConfigured()) return { status: "unavailable" };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("list_blocks");
  if (error) return { status: "unavailable" };
  return { status: "ok", data: parseBlockRows(data, getSupabasePublicConfig().url) };
}
