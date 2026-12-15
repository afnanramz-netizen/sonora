"use server";

import { getSupabasePublicConfig } from "@/config/env.public";
import { requireMember } from "@/features/library/require-member";
import { parsePrivacy, privacyInputSchema } from "@/lib/social/privacy";
import { parseFollowRows } from "@/lib/social/public-profile";
import { socialFailure } from "@/lib/social/failures";
import { followListSchema, userIdSchema } from "@/lib/social/schemas";
import type { FollowPerson, PrivacySettings } from "@/lib/social/types";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, ok } from "@/lib/utils/result";
import { parseInput } from "@/lib/validation/parse";
import type { ActionResult } from "@/types/result";

/**
 * Everything that changes follows, blocks and privacy. Each action: (1) is the
 * service set up and who is asking (checked here, never trusted from the
 * browser), (2) validate the input again, (3) call a database function with the
 * person's OWN login. The functions (supabase/migrations/20261214250000_social_foundations.sql)
 * decide who may do what; nobody can write these tables directly.
 */

export async function followUserAction(input: unknown): Promise<ActionResult> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(userIdSchema, input);
  if (!parsed.ok) return parsed;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("follow_user", { p_user: parsed.data.userId });
  if (error) return socialFailure(error, "That could not be saved. Try again in a moment.");
  return ok();
}

export async function unfollowUserAction(input: unknown): Promise<ActionResult> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(userIdSchema, input);
  if (!parsed.ok) return parsed;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("unfollow_user", { p_user: parsed.data.userId });
  if (error) return socialFailure(error, "That could not be saved. Try again in a moment.");
  return ok();
}

/** Blocking also ends a friendship or waiting request and any follows between the two. */
export async function blockUserAction(input: unknown): Promise<ActionResult> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(userIdSchema, input);
  if (!parsed.ok) return parsed;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("block_user", { p_user: parsed.data.userId });
  if (error) return socialFailure(error, "That could not be saved. Try again in a moment.");
  return ok();
}

export async function unblockUserAction(input: unknown): Promise<ActionResult> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(userIdSchema, input);
  if (!parsed.ok) return parsed;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("unblock_user", { p_user: parsed.data.userId });
  if (error) return socialFailure(error, "That could not be saved. Try again in a moment.");
  return ok();
}

/** Saves all three privacy choices at once and returns what the database now holds. */
export async function setPrivacyAction(input: unknown): Promise<ActionResult<PrivacySettings>> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(privacyInputSchema, input);
  if (!parsed.ok) return parsed;
  const supabase = await createSupabaseServerClient();
  // The fourth and fifth choices are sent only when the server has those updates (the page only offers them then).
  const { data, error } = await supabase.rpc("set_my_privacy", {
    p_profile: parsed.data.profileVisibility,
    p_artists: parsed.data.artistsVisibility,
    p_history: parsed.data.historyVisibility,
    ...(parsed.data.achievementsVisibility ? { p_achievements: parsed.data.achievementsVisibility } : {}),
    ...(parsed.data.activityVisibility ? { p_activity: parsed.data.activityVisibility } : {}),
  });
  if (error) return socialFailure(error, "Your privacy choices could not be saved. Try again in a moment.");
  const saved = parsePrivacy(data);
  if (!saved) return fail("internal", "Your privacy choices could not be saved. Try again in a moment.");
  return ok(saved);
}

/** Your own followers or the people you follow (nobody else's). */
export async function listFollowsAction(input: unknown): Promise<ActionResult<{ people: FollowPerson[] }>> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(followListSchema, input);
  if (!parsed.ok) return parsed;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("list_my_follows", { p_kind: parsed.data.kind });
  if (error) return socialFailure(error, "That list could not be loaded. Try again in a moment.");
  return ok({ people: parseFollowRows(data, getSupabasePublicConfig().url) });
}
