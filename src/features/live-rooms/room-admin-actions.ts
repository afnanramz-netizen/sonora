"use server";

import { requireMember } from "@/features/library/require-member";
import { checkRoomSource } from "@/lib/music/sources/capabilities";
import { roomFailure } from "@/lib/rooms/failures";
import { toSource } from "@/lib/rooms/mappers";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, ok } from "@/lib/utils/result";
import { parseInput } from "@/lib/validation/parse";
import { memberTargetSchema, setMemberRoleSchema, updateRoomSettingsSchema } from "@/lib/validation/room-admin";
import { roomIdSchema } from "@/lib/validation/rooms";
import type { ActionResult } from "@/types/result";

/**
 * Running a room: its settings, who holds which role, who is in it, handing it on
 * and closing it. Each action: (1) who is asking (checked here, never trusted from
 * the browser), (2) validate the input again, (3) act with the member's OWN login,
 * so the database decides as well. The rules live in
 * supabase/migrations/20261214120000_rooms_invitations.sql: only the host changes
 * settings, roles, ownership and closure; a moderator may remove ordinary members
 * only when the host allows it; nobody can give themselves a role.
 */

/** Saves the room's settings. The music source and the host never change here. */
export async function updateRoomSettingsAction(input: unknown): Promise<ActionResult> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(updateRoomSettingsSchema, input);
  if (!parsed.ok) return parsed;
  const { roomId, name, description, isPrivate, maxMembers, invitePolicy, linksEnabled, modsCanRemove, tags } = parsed.data;

  const supabase = await createSupabaseServerClient();
  const { data: room } = await supabase.from("rooms").select("music_source").eq("id", roomId).maybeSingle<{ music_source: string }>();
  if (!room) return fail("not_found", "That room does not exist, or you are not in it.");

  // The same rule the database enforces (a YouTube room must stay private), said in a sentence.
  const allowed = checkRoomSource(toSource(room.music_source), isPrivate);
  if (!allowed.ok) return fail("validation_failed", allowed.message, { isPrivate: [allowed.message] });

  const { data, error } = await supabase
    .from("rooms")
    .update({
      name,
      description,
      is_private: isPrivate,
      max_members: maxMembers,
      invite_policy: invitePolicy,
      links_enabled: linksEnabled,
      mods_can_remove: modsCanRemove,
      // Sent only when the form had a tags field (the server has the tags update).
      ...(tags !== undefined ? { tags } : {}),
    })
    .eq("id", roomId)
    .select("id");
  if (error) return roomFailure(error, "The settings could not be saved. Try again in a moment.");
  if (!data || data.length === 0) return fail("forbidden", "Only the host can change a room's settings.");
  return ok();
}

/** Makes a member a moderator, or takes that back. Host only. */
export async function setMemberRoleAction(input: unknown): Promise<ActionResult> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(setMemberRoleSchema, input);
  if (!parsed.ok) return parsed;

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_member_role", {
    p_room_id: parsed.data.roomId,
    p_user_id: parsed.data.userId,
    p_role: parsed.data.role,
  });
  if (error) return roomFailure(error, "The role could not be changed. Try again in a moment.");
  return ok();
}

/** Removes a person from the room. The host may remove anyone but themselves; a moderator only ordinary members, if the host allows it. */
export async function removeMemberAction(input: unknown): Promise<ActionResult> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(memberTargetSchema, input);
  if (!parsed.ok) return parsed;
  if (parsed.data.userId === who.userId) return fail("validation_failed", "Use Leave room to leave.");

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("room_members")
    .delete()
    .eq("room_id", parsed.data.roomId)
    .eq("user_id", parsed.data.userId)
    .select("user_id");
  if (error) return roomFailure(error, "That person could not be removed. Try again in a moment.");
  if (!data || data.length === 0) return fail("forbidden", "You are not allowed to remove that person.");
  return ok();
}

/** Hands the room to another member. The old host becomes a moderator. Host only. */
export async function transferOwnershipAction(input: unknown): Promise<ActionResult> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(memberTargetSchema, input);
  if (!parsed.ok) return parsed;

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("transfer_room_ownership", { p_room_id: parsed.data.roomId, p_new_host: parsed.data.userId });
  if (error) return roomFailure(error, "The room could not be handed over. Try again in a moment.");
  return ok();
}

/** Closes the room: it stays readable for its members but takes no new people, songs or invitations. Host only. */
export async function closeRoomAction(input: unknown): Promise<ActionResult> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(roomIdSchema, input);
  if (!parsed.ok) return parsed;

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("close_room", { p_room_id: parsed.data.roomId });
  if (error) return roomFailure(error, "The room could not be closed. Try again in a moment.");
  return ok();
}

/** Switches off the old permanent code of a room made before invitation links. Host only. */
export async function retireRoomCodeAction(input: unknown): Promise<ActionResult> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(roomIdSchema, input);
  if (!parsed.ok) return parsed;

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("retire_room_code", { p_room_id: parsed.data.roomId });
  if (error) return roomFailure(error, "The old code could not be switched off. Try again in a moment.");
  return ok();
}
