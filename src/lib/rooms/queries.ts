import "server-only";

import { getSupabasePublicConfig } from "@/config/env.public";
import { createSupabaseServerClient } from "@/lib/supabase/server";

import { coverPublicUrl } from "./cover";
import {
  PLAYBACK_COLUMNS,
  QUEUE_COLUMNS,
  ROOM_DETAIL_COLUMNS,
  toLivePlayback,
  toMember,
  toQueueItem,
  toRole,
  toMyRoomSummary,
  toRoomSummary,
  type MemberRow,
  type PlaybackRow,
  type QueueRow,
  type RoomDetailRow,
} from "./mappers";
import {
  toCommunity,
  toDiscoverRoom,
  toFriendsOverview,
  toInviteLink,
  toLinkPreview,
  toMyInvitation,
  toRoomEvent,
  toRoomInvitation,
  type DiscoverRow,
  type FriendshipRow,
  type InviteLinkRow,
  type LinkPreviewRow,
  type MyInvitationRow,
  type RoomEventRow,
  type RoomInvitationRow,
} from "./mappers-social";
import { DISCOVER_PAGE_SIZE, isInvitePolicy, type DiscoverSort, type InvitePolicy } from "./settings";
import type {
  DiscoverPage,
  InviteLinkItem,
  LinkPreview,
  LiveRoomSummary,
  MyInvitation,
  RoomCommunity,
  RoomInvitationItem,
  RoomSnapshot,
} from "./types";
import type { FriendsOverview } from "@/types/friends";

/**
 * Reads for the room pages. Every call is made with the signed-in person's own
 * login, so Row Level Security decides what comes back: a room, its members, its
 * queue and its playback state are only returned to people in the room, and the
 * invite code only to its host and co-hosts.
 */

export type RoomAccess =
  | { readonly kind: "member"; readonly snapshot: RoomSnapshot }
  /** A public room the viewer has not joined yet. */
  | { readonly kind: "joinable"; readonly room: LiveRoomSummary }
  | { readonly kind: "none" }
  /** The room could not be read at all (for example the database update has not been run yet). Not the same as "no such room". */
  | { readonly kind: "unavailable" };

export async function loadRoomAccess(roomId: string, viewerId: string): Promise<RoomAccess> {
  const supabase = await createSupabaseServerClient();
  const { url } = getSupabasePublicConfig();

  const { data: roomRow, error: roomError } = await supabase
    .from("rooms")
    .select(ROOM_DETAIL_COLUMNS)
    .eq("id", roomId)
    .maybeSingle<RoomDetailRow>();
  if (roomError) return { kind: "unavailable" };
  if (!roomRow) return { kind: "none" };

  const { data: membership } = await supabase
    .from("room_members")
    .select("role")
    .eq("room_id", roomId)
    .eq("user_id", viewerId)
    .maybeSingle<{ role: string }>();

  if (!membership) {
    // Visible but not joined: only possible for a public room.
    return roomRow.is_private ? { kind: "none" } : { kind: "joinable", room: toRoomSummary(roomRow, null) };
  }

  const role = toRole(membership.role);
  const [members, queue, playback, invite, events, openControl] = await Promise.all([
    supabase.rpc("list_room_members", { p_room_id: roomId }),
    supabase
      .from("room_queue_items")
      .select(QUEUE_COLUMNS)
      .eq("room_id", roomId)
      .order("sort_key", { ascending: true })
      .order("created_at", { ascending: true })
      .order("id", { ascending: true }),
    supabase.from("room_playback_state").select(PLAYBACK_COLUMNS).eq("room_id", roomId).maybeSingle<PlaybackRow>(),
    supabase.from("room_invites").select("code").eq("room_id", roomId).maybeSingle<{ code: string }>(),
    supabase.rpc("list_room_events", { p_room_id: roomId, p_limit: 30 }),
    // Exists only once migration 23 has been run; an error means the old rule still applies.
    supabase.rpc("members_can_control_playback"),
  ]);

  const summary = toRoomSummary(roomRow, role);
  return {
    kind: "member",
    snapshot: {
      room: {
        id: summary.id,
        name: summary.name,
        category: summary.category,
        description: roomRow.description,
        coverUrl: coverPublicUrl(url, roomRow.cover_path),
        isPrivate: summary.isPrivate,
        source: summary.source,
        hostId: roomRow.host_id,
        maxMembers: roomRow.max_members,
        invitePolicy: toInvitePolicy(roomRow.invite_policy),
        linksEnabled: roomRow.links_enabled,
        modsCanRemove: roomRow.mods_can_remove,
        status: roomRow.status === "closed" ? "closed" : "open",
        closedAt: roomRow.closed_at,
        createdAt: summary.createdAt,
      },
      viewer: { id: viewerId, role },
      members: ((members.data ?? []) as MemberRow[]).map((row) => toMember(row, url)),
      queue: ((queue.data ?? []) as QueueRow[]).map(toQueueItem),
      playback: playback.data ? toLivePlayback(playback.data) : null,
      events: ((events.data ?? []) as RoomEventRow[]).map(toRoomEvent),
      inviteCode: invite.data?.code ?? null,
      serverNowMs: Date.now(),
      membersCanControl: openControl.error === null && openControl.data === true,
    },
  };
}

function toInvitePolicy(value: string): InvitePolicy {
  return isInvitePolicy(value) ? value : "managers";
}

/** Rooms the viewer is in, newest first. Null when they could not be read (so "none yet" is never claimed wrongly). */
export async function listMyRooms(viewerId: string): Promise<LiveRoomSummary[] | null> {
  const supabase = await createSupabaseServerClient();
  const { url } = getSupabasePublicConfig();
  const { data, error } = await supabase
    .from("room_members")
    .select(`role, room:rooms(${ROOM_DETAIL_COLUMNS})`)
    .eq("user_id", viewerId);
  if (error) return null;

  const rows = (data ?? []) as unknown as { role: string; room: RoomDetailRow | null }[];
  return rows
    .filter((row): row is { role: string; room: RoomDetailRow } => row.room !== null)
    .map((row) => toMyRoomSummary(row.room, toRole(row.role), url))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/* ---- Discovery, invitations, links and friends ------------------------------ */

export interface DiscoverQuery {
  readonly query: string | null;
  readonly source: string | null;
  readonly category?: string | null;
  readonly tag?: string | null;
  readonly sort: DiscoverSort;
  /** 1-based. */
  readonly page: number;
}

/** Public, open rooms matching a search. Private and closed rooms are never returned (the database decides). */
export async function discoverRooms(input: DiscoverQuery): Promise<DiscoverPage | null> {
  const supabase = await createSupabaseServerClient();
  const { url } = getSupabasePublicConfig();
  const { data, error } = await supabase.rpc("discover_rooms", {
    p_query: input.query,
    p_source: input.source,
    p_sort: input.sort,
    p_limit: DISCOVER_PAGE_SIZE,
    p_offset: (input.page - 1) * DISCOVER_PAGE_SIZE,
    ...(input.category ? { p_category: input.category } : {}),
    ...(input.tag ? { p_tag: input.tag } : {}),
  });
  if (error) return null;
  const rows = (data ?? []) as DiscoverRow[];
  // The most used tags, for the filter chips. A server without the update, or a failure, just means no chips.
  const tagRows = await supabase.rpc("list_room_tags", { p_limit: 16 });
  const popularTags = tagRows.error
    ? []
    : ((tagRows.data ?? []) as { tag: unknown; room_count: unknown }[])
        .filter((row): row is { tag: string; room_count: number | string } => typeof row.tag === "string")
        .map((row) => ({ tag: row.tag, count: Number(row.room_count) }));
  return {
    rooms: rows.map((row) => toDiscoverRoom(row, url)),
    popularTags,
    total: rows.length > 0 ? Number(rows[0]!.total_count) : 0,
    page: input.page,
    pageSize: DISCOVER_PAGE_SIZE,
  };
}

/** Invitations waiting for the viewer (and ones that just expired). */
export async function listMyInvitations(): Promise<MyInvitation[] | null> {
  const supabase = await createSupabaseServerClient();
  const { url } = getSupabasePublicConfig();
  const { data, error } = await supabase.rpc("list_my_invitations");
  if (error) return null;
  return ((data ?? []) as MyInvitationRow[]).map((row) => toMyInvitation(row, url));
}

/** Invitations sent from one room. Hosts and moderators see all of them; the database decides. */
export async function listRoomInvitations(roomId: string): Promise<RoomInvitationItem[] | null> {
  const supabase = await createSupabaseServerClient();
  const { url } = getSupabasePublicConfig();
  const { data, error } = await supabase.rpc("list_room_invitations", { p_room_id: roomId });
  if (error) return null;
  return ((data ?? []) as RoomInvitationRow[]).map((row) => toRoomInvitation(row, url));
}

/** Links made for one room (never their tokens). */
export async function listRoomInviteLinks(roomId: string): Promise<InviteLinkItem[] | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("list_room_invite_links", { p_room_id: roomId });
  if (error) return null;
  return ((data ?? []) as InviteLinkRow[]).map(toInviteLink);
}

/** What a link points at, for the page that opens when someone clicks it. */
export async function peekInviteLink(tokenHash: string): Promise<LinkPreview | null> {
  const supabase = await createSupabaseServerClient();
  const { url } = getSupabasePublicConfig();
  const { data, error } = await supabase.rpc("peek_invite_link", { p_token_hash: tokenHash });
  if (error) return null;
  const row = ((data ?? []) as LinkPreviewRow[])[0];
  return row ? toLinkPreview(row, url) : null;
}

export async function listFriends(): Promise<FriendsOverview | null> {
  const supabase = await createSupabaseServerClient();
  const { url } = getSupabasePublicConfig();
  const { data, error } = await supabase.rpc("list_friendships");
  if (error) return null;
  return toFriendsOverview((data ?? []) as FriendshipRow[], url);
}

/** One room's community (tags, moderators, how alive it is). Null when the person may not see the room or the server has not had the update. */
export async function getRoomCommunity(roomId: string): Promise<RoomCommunity | null> {
  const supabase = await createSupabaseServerClient();
  const { url } = getSupabasePublicConfig();
  const { data, error } = await supabase.rpc("get_room_community", { p_room: roomId });
  if (error || data === null || typeof data !== "object") return null;
  return toCommunity(data as Record<string, unknown>, url);
}
