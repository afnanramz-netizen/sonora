"use server";

import { requireMember } from "@/features/library/require-member";
import { roomFailure } from "@/lib/rooms/failures";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ok } from "@/lib/utils/result";
import { parseInput } from "@/lib/validation/parse";
import { friendRequestSchema, friendshipIdSchema, respondFriendSchema } from "@/lib/validation/room-admin";
import type { ActionResult } from "@/types/result";

import { checkFriendRequestAllowance } from "./limits";

/**
 * Everything that changes friendships. Each action: (1) is the service set up and
 * who is asking (checked here, never trusted from the browser), (2) validate the
 * input again, (3) call a database function with the member's OWN login. The
 * functions (supabase/migrations/20261214100000_friends.sql) decide who may do
 * what; nobody can write the friendships table directly.
 */

/** Asks someone (by username) to be a friend. If they already asked you, you become friends. */
export async function sendFriendRequestAction(input: unknown): Promise<ActionResult<{ outcome: "requested" | "accepted" }>> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(friendRequestSchema, input);
  if (!parsed.ok) return parsed;
  const slowDown = await checkFriendRequestAllowance(who.userId);
  if (slowDown) return slowDown;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("send_friend_request", { p_username: parsed.data.username });
  if (error) return roomFailure(error, "The request could not be sent. Try again in a moment.");
  return ok({ outcome: data === "accepted" ? "accepted" : "requested" });
}

/** Accepts or declines a request someone sent you. */
export async function respondFriendRequestAction(input: unknown): Promise<ActionResult<{ outcome: "accepted" | "declined" }>> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(respondFriendSchema, input);
  if (!parsed.ok) return parsed;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("respond_friend_request", { p_id: parsed.data.friendshipId, p_accept: parsed.data.accept });
  if (error) return roomFailure(error, "That could not be saved. Try again in a moment.");
  return ok({ outcome: data === "accepted" ? "accepted" : "declined" });
}

/** Removes a friend, or takes back a request you sent. Either person can do it. */
export async function removeFriendshipAction(input: unknown): Promise<ActionResult> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(friendshipIdSchema, input);
  if (!parsed.ok) return parsed;

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("remove_friendship", { p_id: parsed.data.friendshipId });
  if (error) return roomFailure(error, "That could not be removed. Try again in a moment.");
  return ok();
}
