/**
 * Database rows to the app's own types, for discovery, invitations, links,
 * activity and friends. Like mappers.ts, an odd value falls back to a safe one
 * instead of throwing, so one strange row cannot take a page down.
 */
import { z } from "zod";

import { avatarPublicUrl } from "@/lib/profiles/profile";
import type { Friend, FriendRequest, FriendsOverview } from "@/types/friends";

import { coverPublicUrl } from "./cover";
import { toCategory, toSource } from "./mappers";
import type {
  DiscoverRoom,
  InviteLinkItem,
  LinkPreview,
  MyInvitation,
  PersonView,
  RoomEvent,
  RoomCommunity,
  RoomEventKind,
  RoomInvitationItem,
  RoomModerator,
} from "./types";
import { isValidRoomTag } from "./settings";

const EVENT_KINDS: readonly RoomEventKind[] = ["joined", "left", "removed", "role_changed", "host_transferred", "settings_updated", "closed", "track_started"];

function person(url: string, id: string, username: string, displayName: string, avatarPath: string | null): PersonView {
  return { id, username, displayName, avatarUrl: avatarPublicUrl(url, avatarPath) };
}

export interface DiscoverRow {
  id: string;
  name: string;
  description: string | null;
  category: string;
  music_source: string;
  cover_path: string | null;
  host_id: string;
  host_username: string;
  host_display_name: string;
  host_avatar_path: string | null;
  member_count: number | string;
  max_members: number;
  has_space: boolean;
  is_member: boolean;
  created_at: string;
  total_count: number | string;
  /** The community columns: older servers do not send them. */
  tags?: string[] | null;
  moderators?: unknown;
  listening_now?: number | string | null;
  joined_24h?: number | string | null;
  friends_here?: unknown;
}

const personRow = z.object({
  id: z.string().uuid(),
  username: z.string().min(1).max(40),
  display_name: z.string().min(1).max(80),
  avatar_path: z.string().nullable(),
});
const moderatorsRow = z.array(personRow.extend({ role: z.enum(["host", "co_host"]) }));
const friendsRow = z.object({ count: z.coerce.number().int().min(0), people: z.array(personRow) });
const countOf = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
};

/** The community part of a discovery row, or of get_room_community: odd values become empty ones, never errors. */
export function toCommunity(raw: { tags?: unknown; moderators?: unknown; listening_now?: unknown; joined_24h?: unknown; friends_here?: unknown }, url: string): RoomCommunity {
  const tags = Array.isArray(raw.tags) ? raw.tags.filter((tag): tag is string => typeof tag === "string" && isValidRoomTag(tag)).slice(0, 5) : [];
  const moderatorsParsed = moderatorsRow.safeParse(raw.moderators);
  const moderators: RoomModerator[] = moderatorsParsed.success
    ? moderatorsParsed.data.map((m) => ({ person: person(url, m.id, m.username, m.display_name, m.avatar_path), role: m.role }))
    : [];
  const friendsParsed = friendsRow.safeParse(raw.friends_here);
  return {
    tags,
    moderators,
    listeningNow: countOf(raw.listening_now),
    joinedToday: countOf(raw.joined_24h),
    friendsHere: friendsParsed.success
      ? { count: friendsParsed.data.count, people: friendsParsed.data.people.map((p) => person(url, p.id, p.username, p.display_name, p.avatar_path)) }
      : { count: 0, people: [] },
  };
}

export function toDiscoverRoom(row: DiscoverRow, url: string): DiscoverRoom {
  return {
    ...toCommunity(row, url),
    id: row.id,
    name: row.name,
    description: row.description,
    category: toCategory(row.category),
    source: toSource(row.music_source),
    coverUrl: coverPublicUrl(url, row.cover_path),
    host: person(url, row.host_id, row.host_username, row.host_display_name, row.host_avatar_path),
    memberCount: Number(row.member_count),
    maxMembers: row.max_members,
    hasSpace: row.has_space,
    isMember: row.is_member,
    createdAt: row.created_at,
  };
}

export interface MyInvitationRow {
  id: string;
  room_id: string;
  room_name: string;
  room_cover_path: string | null;
  music_source: string;
  is_private: boolean;
  member_count: number | string;
  max_members: number;
  inviter_id: string;
  inviter_username: string;
  inviter_display_name: string;
  inviter_avatar_path: string | null;
  created_at: string;
  expires_at: string;
  state: string;
}

export function toMyInvitation(row: MyInvitationRow, url: string): MyInvitation {
  return {
    id: row.id,
    roomId: row.room_id,
    roomName: row.room_name,
    coverUrl: coverPublicUrl(url, row.room_cover_path),
    source: toSource(row.music_source),
    isPrivate: row.is_private,
    memberCount: Number(row.member_count),
    maxMembers: row.max_members,
    inviter: person(url, row.inviter_id, row.inviter_username, row.inviter_display_name, row.inviter_avatar_path),
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    state: row.state === "expired" ? "expired" : "pending",
  };
}

export interface RoomInvitationRow {
  id: string;
  invitee_id: string;
  invitee_username: string;
  invitee_display_name: string;
  invitee_avatar_path: string | null;
  inviter_display_name: string;
  created_at: string;
  expires_at: string;
  state: string;
}

const INVITATION_STATES = ["pending", "accepted", "declined", "revoked", "expired"] as const;

export function toRoomInvitation(row: RoomInvitationRow, url: string): RoomInvitationItem {
  return {
    id: row.id,
    invitee: person(url, row.invitee_id, row.invitee_username, row.invitee_display_name, row.invitee_avatar_path),
    inviterName: row.inviter_display_name,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    state: (INVITATION_STATES as readonly string[]).includes(row.state) ? (row.state as RoomInvitationItem["state"]) : "expired",
  };
}

export interface InviteLinkRow {
  id: string;
  created_by: string;
  creator_display_name: string;
  max_uses: number;
  use_count: number;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
  state: string;
}

const LINK_STATES = ["active", "used_up", "expired", "revoked"] as const;

export function toInviteLink(row: InviteLinkRow): InviteLinkItem {
  return {
    id: row.id,
    createdBy: row.created_by,
    creatorName: row.creator_display_name,
    maxUses: row.max_uses,
    useCount: row.use_count,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    state: (LINK_STATES as readonly string[]).includes(row.state) ? (row.state as InviteLinkItem["state"]) : "expired",
  };
}

export interface LinkPreviewRow {
  room_id: string;
  room_name: string;
  room_cover_path: string | null;
  music_source: string;
  member_count: number | string;
  max_members: number;
  state: string;
}

const PREVIEW_STATES = ["valid", "closed", "revoked", "expired", "used_up"] as const;

export function toLinkPreview(row: LinkPreviewRow, url: string): LinkPreview {
  return {
    roomId: row.room_id,
    roomName: row.room_name,
    coverUrl: coverPublicUrl(url, row.room_cover_path),
    source: toSource(row.music_source),
    memberCount: Number(row.member_count),
    maxMembers: row.max_members,
    state: (PREVIEW_STATES as readonly string[]).includes(row.state) ? (row.state as LinkPreview["state"]) : "expired",
  };
}

export interface RoomEventRow {
  id: number | string;
  kind: string;
  actor_id: string | null;
  actor_display_name: string | null;
  subject_id: string | null;
  subject_display_name: string | null;
  detail: string | null;
  created_at: string;
}

/** An event kind this version of the app does not know is shown as a settings change. */
export function toRoomEvent(row: RoomEventRow): RoomEvent {
  return {
    id: Number(row.id),
    kind: (EVENT_KINDS as readonly string[]).includes(row.kind) ? (row.kind as RoomEventKind) : "settings_updated",
    actorId: row.actor_id,
    actorName: row.actor_display_name,
    subjectId: row.subject_id,
    subjectName: row.subject_display_name,
    detail: row.detail,
    createdAt: row.created_at,
  };
}

export interface FriendshipRow {
  id: string;
  kind: string;
  user_id: string;
  username: string;
  display_name: string;
  avatar_path: string | null;
  created_at: string;
}

export function toFriendsOverview(rows: readonly FriendshipRow[], url: string): FriendsOverview {
  const friends: Friend[] = [];
  const incoming: FriendRequest[] = [];
  const outgoing: FriendRequest[] = [];
  for (const row of rows) {
    const common = { userId: row.user_id, username: row.username, displayName: row.display_name, avatarUrl: avatarPublicUrl(url, row.avatar_path) };
    if (row.kind === "friend") friends.push({ ...common, friendshipId: row.id, since: row.created_at });
    else if (row.kind === "incoming") incoming.push({ ...common, requestId: row.id, sentAt: row.created_at });
    else if (row.kind === "outgoing") outgoing.push({ ...common, requestId: row.id, sentAt: row.created_at });
  }
  friends.sort((a, b) => a.displayName.localeCompare(b.displayName));
  return { friends, incoming, outgoing };
}
