/**
 * What a live room looks like to the app (camelCase, ready to send to the
 * browser). These are views of database rows, never the rows themselves.
 * Nothing here holds audio, a provider token or any copy of a provider's
 * catalogue: a queue item is a provider name and an item id, plus a short
 * title a YouTube member typed.
 */
import type { MusicSourceId } from "@/lib/music/sources/capabilities";
import type { RepeatMode } from "@/lib/music/sources/playback-commands";
import type { RoomCategory } from "@/types/content";
import type { RoomRole } from "@/types/rooms";

import type { InvitePolicy, RoomStatus } from "./settings";

export interface LiveRoomSummary {
  readonly id: string;
  readonly name: string;
  readonly category: RoomCategory;
  readonly isPrivate: boolean;
  readonly source: MusicSourceId;
  readonly createdAt: string;
  /** Present on the list of open rooms. */
  readonly memberCount?: number;
  /** Present on the viewer's own rooms. */
  readonly coverUrl?: string | null;
  readonly status?: RoomStatus;
  readonly maxMembers?: number;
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
  /** What happens when a song ends. Part of the shared state, so everyone sees the same one. */
  readonly repeatMode: RepeatMode;
}

/** A person as other people see them: never an email, never anything private. */
export interface PersonView {
  readonly id: string;
  readonly username: string;
  readonly displayName: string;
  readonly avatarUrl: string | null;
}

export type RoomEventKind =
  | "joined"
  | "left"
  | "removed"
  | "role_changed"
  | "host_transferred"
  | "settings_updated"
  | "track_started"
  | "closed";

/** One line of a room's activity list. A name is null for a deleted account. */
export interface RoomEvent {
  readonly id: number;
  readonly kind: RoomEventKind;
  readonly actorId: string | null;
  readonly actorName: string | null;
  readonly subjectId: string | null;
  readonly subjectName: string | null;
  readonly detail: string | null;
  readonly createdAt: string;
}

export interface RoomSnapshot {
  readonly room: {
    readonly id: string;
    readonly name: string;
    readonly description: string | null;
    readonly coverUrl: string | null;
    readonly category: RoomCategory;
    readonly isPrivate: boolean;
    readonly source: MusicSourceId;
    readonly hostId: string;
    readonly maxMembers: number;
    readonly invitePolicy: InvitePolicy;
    readonly linksEnabled: boolean;
    readonly modsCanRemove: boolean;
    readonly status: RoomStatus;
    readonly closedAt: string | null;
    readonly createdAt: string;
  };
  readonly viewer: { readonly id: string; readonly role: RoomRole };
  readonly members: readonly LiveRoomMember[];
  readonly queue: readonly LiveQueueItem[];
  readonly playback: LivePlayback | null;
  /** Newest first. */
  readonly events: readonly RoomEvent[];
  /** Only the host and moderators can see the old permanent invite code (rooms made before invitation links). */
  readonly inviteCode: string | null;
  /** The server's clock when this was read, in epoch ms. */
  readonly serverNowMs: number;
  /** Every member may change what plays (true once migration 23 is run; before that, the host and moderators only). */
  readonly membersCanControl?: boolean;
}

/** A person who runs a public room: the host, or a moderator. */
export interface RoomModerator {
  readonly person: PersonView;
  readonly role: "host" | "co_host";
}

/** What a room's community looks like: its tags, who runs it, and how alive it is right now. */
export interface RoomCommunity {
  readonly tags: readonly string[];
  readonly moderators: readonly RoomModerator[];
  /** How many people are listening right now (a count, never names). */
  readonly listeningNow: number;
  /** How many different people joined in the last 24 hours. */
  readonly joinedToday: number;
  /** Your friends who are in it (only those who let you see their activity). */
  readonly friendsHere: { readonly count: number; readonly people: readonly PersonView[] };
}

/** A public room in the discovery list. */
export interface DiscoverRoom extends RoomCommunity {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly category: RoomCategory;
  readonly source: MusicSourceId;
  readonly coverUrl: string | null;
  readonly host: PersonView;
  readonly memberCount: number;
  readonly maxMembers: number;
  readonly hasSpace: boolean;
  readonly isMember: boolean;
  readonly createdAt: string;
}

export interface PopularTag {
  readonly tag: string;
  readonly count: number;
}

export interface DiscoverPage {
  readonly rooms: readonly DiscoverRoom[];
  /** The tags most used by public rooms (empty when they could not be read). */
  readonly popularTags: readonly PopularTag[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
}

/** An invitation waiting for the signed-in person. */
export interface MyInvitation {
  readonly id: string;
  readonly roomId: string;
  readonly roomName: string;
  readonly coverUrl: string | null;
  readonly source: MusicSourceId;
  readonly isPrivate: boolean;
  readonly memberCount: number;
  readonly maxMembers: number;
  readonly inviter: PersonView;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly state: "pending" | "expired";
}

/** An invitation sent from a room, as hosts and moderators see it. */
export interface RoomInvitationItem {
  readonly id: string;
  readonly invitee: PersonView;
  readonly inviterName: string;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly state: "pending" | "accepted" | "declined" | "revoked" | "expired";
}

/** A shareable link, without its token (the token is shown once, when it is made). */
export interface InviteLinkItem {
  readonly id: string;
  readonly createdBy: string;
  readonly creatorName: string;
  readonly maxUses: number;
  readonly useCount: number;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly revokedAt: string | null;
  readonly state: "active" | "used_up" | "expired" | "revoked";
}

export interface LinkPreview {
  readonly roomId: string;
  readonly roomName: string;
  readonly coverUrl: string | null;
  readonly source: MusicSourceId;
  readonly memberCount: number;
  readonly maxMembers: number;
  readonly state: "valid" | "closed" | "revoked" | "expired" | "used_up";
}
