/**
 * Who may do what in a room: the permission matrix, written once.
 *
 * This is for SHOWING the right buttons. It is never what protects anything: the
 * database (Row Level Security and the room functions in
 * supabase/migrations/20261214120000_rooms_invitations.sql) decides every action
 * again, and the same table is tested there. Keeping the two in step is what
 * tests/unit/room-permissions.test.ts is for.
 */
import type { RoomRole } from "@/types/rooms";

import type { InvitePolicy, RoomStatus } from "./settings";

export interface RoomRules {
  readonly status: RoomStatus;
  readonly invitePolicy: InvitePolicy;
  readonly linksEnabled: boolean;
  readonly modsCanRemove: boolean;
}

export type RoomAction =
  | "edit_settings"
  | "invite_friend"
  | "create_link"
  | "see_invitations"
  | "change_role"
  | "remove_member"
  | "transfer_ownership"
  | "close_room"
  | "delete_room"
  | "leave_room"
  | "add_songs"
  | "control_playback";

/** The person acting, then (for actions on another member) the person acted on. */
export function canDo(
  action: RoomAction,
  actor: RoomRole | null,
  rules: RoomRules,
  target: RoomRole | null = null,
): boolean {
  if (!actor) return false;
  const open = rules.status === "open";
  const manager = actor === "host" || actor === "co_host";

  switch (action) {
    case "edit_settings":
    case "close_room":
    case "transfer_ownership":
      return actor === "host" && open;
    case "change_role":
      return actor === "host" && open && target !== null && target !== "host";
    case "delete_room":
      return actor === "host";
    case "leave_room":
      return actor !== "host";
    case "invite_friend":
      return open && mayInvite(actor, rules.invitePolicy);
    case "create_link":
      return open && rules.linksEnabled && mayInvite(actor, rules.invitePolicy);
    case "see_invitations":
      return manager;
    case "remove_member":
      if (target === null || target === "host") return false;
      if (actor === "host") return true;
      return actor === "co_host" && target === "member" && rules.modsCanRemove;
    case "add_songs":
      return open;
    case "control_playback":
      return open && manager;
  }
}

function mayInvite(actor: RoomRole, policy: InvitePolicy): boolean {
  if (actor === "host") return true;
  if (actor === "co_host") return policy === "managers" || policy === "members";
  return policy === "members";
}
