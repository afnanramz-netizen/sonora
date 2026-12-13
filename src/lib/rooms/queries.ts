import "server-only";

import { getSupabasePublicConfig } from "@/config/env.public";
import { createSupabaseServerClient } from "@/lib/supabase/server";

import {
  PLAYBACK_COLUMNS,
  QUEUE_COLUMNS,
  ROOM_COLUMNS,
  toLivePlayback,
  toMember,
  toQueueItem,
  toRole,
  toRoomSummary,
  type MemberRow,
  type PlaybackRow,
  type QueueRow,
  type RoomRow,
} from "./mappers";
import type { LiveRoomSummary, RoomSnapshot } from "./types";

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
  | { readonly kind: "none" };

export async function loadRoomAccess(roomId: string, viewerId: string): Promise<RoomAccess> {
  const supabase = await createSupabaseServerClient();
  const { url } = getSupabasePublicConfig();

  const { data: roomRow } = await supabase
    .from("rooms")
    .select(ROOM_COLUMNS)
    .eq("id", roomId)
    .maybeSingle<RoomRow>();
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
  const [members, queue, playback, invite] = await Promise.all([
    supabase.rpc("list_room_members", { p_room_id: roomId }),
    supabase
      .from("room_queue_items")
      .select(QUEUE_COLUMNS)
      .eq("room_id", roomId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true }),
    supabase.from("room_playback_state").select(PLAYBACK_COLUMNS).eq("room_id", roomId).maybeSingle<PlaybackRow>(),
    supabase.from("room_invites").select("code").eq("room_id", roomId).maybeSingle<{ code: string }>(),
  ]);

  const summary = toRoomSummary(roomRow, role);
  return {
    kind: "member",
    snapshot: {
      room: {
        id: summary.id,
        name: summary.name,
        category: summary.category,
        isPrivate: summary.isPrivate,
        source: summary.source,
        hostId: roomRow.host_id,
        createdAt: summary.createdAt,
      },
      viewer: { id: viewerId, role },
      members: ((members.data ?? []) as MemberRow[]).map((row) => toMember(row, url)),
      queue: ((queue.data ?? []) as QueueRow[]).map(toQueueItem),
      playback: playback.data ? toLivePlayback(playback.data) : null,
      inviteCode: invite.data?.code ?? null,
      serverNowMs: Date.now(),
    },
  };
}

/** Rooms the viewer is in, newest first. */
export async function listMyRooms(viewerId: string): Promise<LiveRoomSummary[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("room_members")
    .select(`role, room:rooms(${ROOM_COLUMNS})`)
    .eq("user_id", viewerId);

  const rows = (data ?? []) as unknown as { role: string; room: RoomRow | null }[];
  return rows
    .filter((row): row is { role: string; room: RoomRow } => row.room !== null)
    .map((row) => toRoomSummary(row.room, toRole(row.role)))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Public rooms anyone signed in can join, newest first. */
export async function listOpenRooms(limit = 12): Promise<LiveRoomSummary[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("list_open_rooms", { p_limit: limit });
  const rows = (data ?? []) as {
    id: string;
    name: string;
    category: string;
    music_source: string;
    member_count: number | string;
    created_at: string;
    is_member: boolean;
  }[];
  return rows.map((row) =>
    toRoomSummary(
      {
        id: row.id,
        host_id: "",
        name: row.name,
        category: row.category,
        is_private: false,
        music_source: row.music_source,
        created_at: row.created_at,
      },
      row.is_member ? "member" : null,
      Number(row.member_count),
    ),
  );
}
