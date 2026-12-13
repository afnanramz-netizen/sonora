/**
 * Database rows (snake_case, loosely typed by the Data API) to the app's own
 * types. Anything unexpected falls back to a safe value instead of throwing, so
 * one odd row can never take a room down.
 */
import { coverPublicUrl } from "./cover";
import { isMusicSourceId, type MusicSourceId } from "@/lib/music/sources/capabilities";
import { isRepeatMode } from "@/lib/music/sources/playback-commands";
import type { SyncedPlaybackState } from "@/lib/music/sync";
import { avatarPublicUrl } from "@/lib/profiles/profile";
import { ROOM_CATEGORIES, type RoomCategory } from "@/types/content";
import { ROOM_ROLES, type RoomRole } from "@/types/rooms";

import type {
  LivePlayback,
  LiveQueueItem,
  LiveRoomMember,
  LiveRoomSummary,
} from "./types";

export const ROOM_COLUMNS = "id, host_id, name, category, is_private, music_source, created_at";
/** The extra columns the room page needs (migration 7). */
export const ROOM_DETAIL_COLUMNS =
  "id, host_id, name, description, cover_path, category, is_private, music_source, max_members, invite_policy, links_enabled, mods_can_remove, status, closed_at, created_at";
export const QUEUE_COLUMNS = "id, provider, provider_item_id, label, added_by, created_at";
/** repeat_mode comes from migration 8. */
export const PLAYBACK_COLUMNS =
  "revision, queue_item_id, provider_item_id, status, position_ms, anchor_server_time_ms, updated_by, repeat_mode";

export interface RoomRow {
  id: string;
  host_id: string;
  name: string;
  category: string;
  is_private: boolean;
  music_source: string;
  created_at: string;
}

export interface RoomDetailRow extends RoomRow {
  description: string | null;
  cover_path: string | null;
  max_members: number;
  invite_policy: string;
  links_enabled: boolean;
  mods_can_remove: boolean;
  status: string;
  closed_at: string | null;
}

export interface MemberRow {
  user_id: string;
  role: string;
  joined_at: string;
  username: string;
  display_name: string;
  avatar_path: string | null;
}

export interface QueueRow {
  id: string;
  provider: string;
  provider_item_id: string;
  label: string | null;
  added_by: string | null;
  created_at: string;
}

export interface PlaybackRow {
  revision: number | string;
  queue_item_id: string | null;
  provider_item_id: string | null;
  status: string;
  position_ms: number | string;
  anchor_server_time_ms: number | string;
  updated_by: string | null;
  /** Absent in an old broadcast; treated as "off". */
  repeat_mode?: string | null;
}

export function toCategory(value: string): RoomCategory {
  return (ROOM_CATEGORIES as readonly string[]).includes(value) ? (value as RoomCategory) : "Music";
}

export function toRole(value: string): RoomRole {
  return (ROOM_ROLES as readonly string[]).includes(value) ? (value as RoomRole) : "member";
}

/** A source this version of the app does not know about is shown as SONORA Music (which cannot play). */
export function toSource(value: string): MusicSourceId {
  return isMusicSourceId(value) ? value : "sonora";
}

export function toRoomSummary(
  row: RoomRow,
  role: RoomRole | null,
  memberCount?: number,
): LiveRoomSummary {
  return {
    id: row.id,
    name: row.name,
    category: toCategory(row.category),
    isPrivate: row.is_private,
    source: toSource(row.music_source),
    createdAt: row.created_at,
    role,
    ...(memberCount === undefined ? {} : { memberCount }),
  };
}

/** The viewer's own room, with the picture and whether it is still open. */
export function toMyRoomSummary(row: RoomDetailRow, role: RoomRole, supabaseUrl: string): LiveRoomSummary {
  return {
    ...toRoomSummary(row, role),
    coverUrl: coverPublicUrl(supabaseUrl, row.cover_path),
    status: row.status === "closed" ? "closed" : "open",
    maxMembers: row.max_members,
  };
}

export function toMember(row: MemberRow, supabaseUrl: string): LiveRoomMember {
  return {
    userId: row.user_id,
    role: toRole(row.role),
    username: row.username,
    displayName: row.display_name,
    avatarUrl: avatarPublicUrl(supabaseUrl, row.avatar_path),
    joinedAt: row.joined_at,
  };
}

export function toQueueItem(row: QueueRow): LiveQueueItem {
  return {
    id: row.id,
    provider: toSource(row.provider),
    providerItemId: row.provider_item_id,
    label: row.label,
    addedBy: row.added_by,
    createdAt: row.created_at,
  };
}

export function toLivePlayback(row: PlaybackRow): LivePlayback {
  return {
    revision: Number(row.revision),
    queueItemId: row.queue_item_id,
    providerItemId: row.provider_item_id,
    status: row.status === "playing" ? "playing" : "paused",
    positionMs: Number(row.position_ms),
    anchorServerTimeMs: Number(row.anchor_server_time_ms),
    updatedBy: row.updated_by,
    repeatMode: isRepeatMode(row.repeat_mode) ? row.repeat_mode : "off",
  };
}

/** The shared state in the form the sync maths (src/lib/music/sync.ts) uses. */
export function toSyncedState(playback: LivePlayback, source: MusicSourceId): SyncedPlaybackState {
  return {
    revision: playback.revision,
    track: playback.providerItemId
      ? { providerId: source, providerTrackId: playback.providerItemId }
      : null,
    status: playback.status,
    positionMs: playback.positionMs,
    anchorServerTimeMs: playback.anchorServerTimeMs,
    updatedBy: playback.updatedBy,
  };
}
