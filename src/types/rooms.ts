/** Roles inside a listening room. The host owns the room; moderators help run it. */
export const ROOM_ROLES = ["host", "co_host", "member"] as const;

export type RoomRole = (typeof ROOM_ROLES)[number];

/**
 * What a role is called on screen. The database keeps the older value "co_host"
 * (renaming it would touch live data for no benefit); people see "Moderator".
 */
export const ROOM_ROLE_LABELS: Record<RoomRole, string> = {
  host: "Host",
  co_host: "Moderator",
  member: "Member",
};

export function roleLabel(role: RoomRole): string {
  return ROOM_ROLE_LABELS[role];
}
