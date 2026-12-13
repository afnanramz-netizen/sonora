/**
 * What a live room looks like to the app (camelCase, ready to send to the
 * browser). These are views of database rows, never the rows themselves.
 * Nothing here holds audio, a provider token or any copy of a provider's
 * catalogue: a queue item is a provider name and an item id, plus a short
 * title a YouTube member typed.
 */
import type { MusicSourceId } from "@/lib/music/sources/capabilities";
import type { RoomCategory } from "@/types/content";
import type { RoomRole } from "@/types/rooms";

export interface LiveRoomSummary {
  readonly id: string;
  readonly name: string;
  readonly category: RoomCategory;
  readonly isPrivate: boolean;
  readonly source: MusicSourceId;
  readonly createdAt: string;
  /** Present on the list of open rooms. */
  readonly memberCount?: number;
  /** The viewer's role, or null when they are not in the room. */
  readonly role: RoomRole | null;
}

export interface LiveRoomMember {
  readonly userId: string;
  readonly role: RoomRole;
  readonly username: string;
  readonly displayName: string;
  readonly avatarUrl: string | null;
  readonly joinedAt: string;
}

export interface LiveQueueItem {
  readonly id: string;
  readonly provider: MusicSourceId;
  readonly providerItemId: string;
  /** A short title typed by the member who added it (YouTube only). */
  readonly label: string | null;
  readonly addedBy: string | null;
  readonly createdAt: string;
}

/** The shared playback state, as stored. Only SONORA Music and YouTube rooms have one. */
export interface LivePlayback {
  readonly revision: number;
  readonly queueItemId: string | null;
  readonly providerItemId: string | null;
  readonly status: "playing" | "paused";
  readonly positionMs: number;
  /** Server time, in epoch ms, at which positionMs was true. */
  readonly anchorServerTimeMs: number;
  readonly updatedBy: string | null;
}

export interface RoomSnapshot {
  readonly room: {
    readonly id: string;
    readonly name: string;
    readonly category: RoomCategory;
    readonly isPrivate: boolean;
    readonly source: MusicSourceId;
    readonly hostId: string;
    readonly createdAt: string;
  };
  readonly viewer: { readonly id: string; readonly role: RoomRole };
  readonly members: readonly LiveRoomMember[];
  readonly queue: readonly LiveQueueItem[];
  readonly playback: LivePlayback | null;
  /** Only the host and co-hosts can see the invite code. */
  readonly inviteCode: string | null;
  /** The server's clock when this was read, in epoch ms. */
  readonly serverNowMs: number;
}
