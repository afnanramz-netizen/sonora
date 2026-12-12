/** Roles inside a listening room. The host owns the room; co-hosts help run it. */
export const ROOM_ROLES = ["host", "co_host", "member"] as const;

export type RoomRole = (typeof ROOM_ROLES)[number];
