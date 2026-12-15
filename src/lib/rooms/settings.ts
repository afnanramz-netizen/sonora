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
/**
 * How public rooms can be ordered. "active" is the database's old name for "the most
 * people inside" (kept so older pages keep working); the screen calls it "Popular".
 * "trending" is the most people who joined in the last 24 hours; "listening" is the
 * most people listening right now.
 */
export const DISCOVER_SORTS = ["newest", "active", "trending", "listening"] as const;
export type DiscoverSort = (typeof DISCOVER_SORTS)[number];
export const DISCOVER_SORT_LABEL: Record<DiscoverSort, string> = {
  newest: "Newest",
  active: "Popular",
  trending: "Trending",
  listening: "Listening now",
};

/** A room's tags (genres and moods the host chooses). The database enforces the same rules. */
export const ROOM_TAGS_MAX = 5;
export const ROOM_TAG_MIN_LENGTH = 2;
export const ROOM_TAG_MAX_LENGTH = 24;

/** Lower-case, trimmed, one space between words: how a tag is stored. */
export function normalizeRoomTag(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").toLowerCase();
}

/** True when a tag is already in stored form and obeys the database's rules. */
export function isValidRoomTag(tag: string): boolean {
  const length = Array.from(tag).length;
  return (
    tag === normalizeRoomTag(tag) &&
    length >= ROOM_TAG_MIN_LENGTH &&
    length <= ROOM_TAG_MAX_LENGTH &&
    !/[\u0000-\u001f\u007f<>"/\\]/.test(tag)
  );
}

/** Tidies a list the way it will be stored: normalised, no blanks, no repeats, in the order given. */
export function normalizeRoomTags(raw: readonly string[]): string[] {
  const out: string[] = [];
  for (const item of raw) {
    const tag = normalizeRoomTag(item);
    if (tag !== "" && !out.includes(tag)) out.push(tag);
  }
  return out;
}

/** Why a room can be reported. The database accepts exactly these. */
export const REPORT_REASONS = [
  { value: "spam", label: "Spam or scams", hint: "Advertising, repeated junk or something that tries to trick people." },
  { value: "inappropriate", label: "Inappropriate content", hint: "Sexual, graphic or otherwise unsuitable for a music room." },
  { value: "harassment", label: "Harassment or bullying", hint: "The room targets or insults people." },
  { value: "hate", label: "Hate", hint: "Attacks people for who they are." },
  { value: "illegal", label: "Something illegal", hint: "For example sharing music that is not theirs to share." },
  { value: "other", label: "Something else", hint: "Tell us what is wrong in a few words." },
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number]["value"];
export const REPORT_DETAILS_MAX = 500;
export function isReportReason(value: unknown): value is ReportReason {
  return REPORT_REASONS.some((reason) => reason.value === value);
}

export function isInvitePolicy(value: unknown): value is InvitePolicy {
  return (INVITE_POLICIES as readonly unknown[]).includes(value);
}
