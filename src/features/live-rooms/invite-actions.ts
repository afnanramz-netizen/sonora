"use server";

import { requireMember } from "@/features/library/require-member";
import { roomFailure } from "@/lib/rooms/failures";
import { hashInviteToken, makeInviteToken } from "@/lib/rooms/invite-secret";
import { joinPath } from "@/lib/rooms/invite-token";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ok } from "@/lib/utils/result";
import { parseInput } from "@/lib/validation/parse";
import {
  createInviteLinkSchema,
  inviteFriendSchema,
  invitationIdSchema,
  respondInvitationSchema,
  revokeInviteLinkSchema,
} from "@/lib/validation/room-admin";
import type { ActionResult } from "@/types/result";

/**
 * Invitations: to a friend directly, or by a link anyone can open. Each action
 * checks who is asking, validates the input again, then calls a database
 * function with the member's OWN login (supabase/migrations/20261214120000_rooms_invitations.sql).
 *
 * Links: the token is made HERE (256 random bits) and only its SHA-256 hash is
 * sent to the database. The token is in this one response and nowhere else:
 * it is not saved, not logged, and cannot be read back later.
 */

export async function inviteFriendAction(input: unknown): Promise<ActionResult<{ invitationId: string }>> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(inviteFriendSchema, input);
  if (!parsed.ok) return parsed;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("invite_to_room", { p_room_id: parsed.data.roomId, p_invitee: parsed.data.friendId });
  if (error) return roomFailure(error, "The invitation could not be sent. Try again in a moment.");
  return ok({ invitationId: String(data) });
}

/** Accept or decline an invitation sent to you. "expired" means it ran out before you answered. */
export async function respondInvitationAction(input: unknown): Promise<ActionResult<{ outcome: "accepted" | "declined" | "expired" }>> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(respondInvitationSchema, input);
  if (!parsed.ok) return parsed;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("respond_to_invitation", { p_id: parsed.data.invitationId, p_accept: parsed.data.accept });
  if (error) return roomFailure(error, "That could not be saved. Try again in a moment.");
  const outcome = data === "accepted" || data === "declined" ? data : "expired";
  return ok({ outcome });
}

/** Takes back an invitation (the person who sent it, the host or a moderator). */
export async function revokeInvitationAction(input: unknown): Promise<ActionResult> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(invitationIdSchema, input);
  if (!parsed.ok) return parsed;

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("revoke_invitation", { p_id: parsed.data.invitationId });
  if (error) return roomFailure(error, "The invitation could not be taken back. Try again in a moment.");
  return ok();
}

export interface CreatedInviteLink {
  readonly linkId: string;
  /** The page address, without the site: "/rooms/join/<token>". Shown once. */
  readonly path: string;
  readonly expiresAt: string;
  readonly maxUses: number;
}

export async function createInviteLinkAction(input: unknown): Promise<ActionResult<CreatedInviteLink>> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(createInviteLinkSchema, input);
  if (!parsed.ok) return parsed;
  const { roomId, maxUses, lifetimeHours } = parsed.data;

  const token = makeInviteToken();
  const expiresAt = new Date(Date.now() + lifetimeHours * 3_600_000).toISOString();

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_invite_link", {
    p_room_id: roomId,
    p_token_hash: hashInviteToken(token),
    p_max_uses: maxUses,
    p_expires_at: expiresAt,
  });
  if (error) return roomFailure(error, "The link could not be made. Try again in a moment.");
  return ok({ linkId: String(data), path: joinPath(token), expiresAt, maxUses });
}

/** Switches a link off. The person who made it, the host or a moderator can. */
export async function revokeInviteLinkAction(input: unknown): Promise<ActionResult> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(revokeInviteLinkSchema, input);
  if (!parsed.ok) return parsed;

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("revoke_invite_link", { p_link_id: parsed.data.linkId });
  if (error) return roomFailure(error, "The link could not be switched off. Try again in a moment.");
  return ok();
}
