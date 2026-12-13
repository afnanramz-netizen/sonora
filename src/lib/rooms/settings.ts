/**
 * The limits and choices for a room's settings. The database enforces the same
 * numbers (supabase/migrations/20261214120000_rooms_invitations.sql); these
 * copies exist so forms can explain them and refuse early with a clear sentence.
 */
export const ROOM_DESCRIPTION_MAX = 280;
export const ROOM_CAPACITY_MIN = 2;
export const ROOM_CAPACITY_MAX = 50;
export const ROOM_CAPACITY_DEFAULT = 50;

export const INVITE_POLICIES = ["host_only", "managers", "members"] as const;
export type InvitePolicy = (typeof INVITE_POLICIES)[number];
export const DEFAULT_INVITE_POLICY: InvitePolicy = "managers";

export const INVITE_POLICY_OPTIONS: readonly { value: InvitePolicy; label: string; hint: string }[] = [
  { value: "host_only", label: "Only me", hint: "Only the host can invite people." },
  { value: "managers", label: "Host and moderators", hint: "The host and the moderators can invite people." },
  { value: "members", label: "Everyone in the room", hint: "Any member can invite their friends." },
];

export const ROOM_STATUSES = ["open", "closed"] as const;
export type RoomStatus = (typeof ROOM_STATUSES)[number];

/** Invitation links: how long they last and how many people may use them. */
export const LINK_USES_MIN = 1;
export const LINK_USES_MAX = 100;
export const LINK_ACTIVE_MAX = 20;
export const LINK_LIFETIME_OPTIONS: readonly { hours: number; label: string }[] = [
  { hours: 1, label: "1 hour" },
  { hours: 24, label: "1 day" },
  { hours: 24 * 7, label: "7 days" },
  { hours: 24 * 30, label: "30 days" },
];
export const LINK_LIFETIME_MAX_HOURS = 24 * 30;

export const DISCOVER_PAGE_SIZE = 12;
export const DISCOVER_SORTS = ["newest", "active"] as const;
export type DiscoverSort = (typeof DISCOVER_SORTS)[number];

export function isInvitePolicy(value: unknown): value is InvitePolicy {
  return (INVITE_POLICIES as readonly unknown[]).includes(value);
}
