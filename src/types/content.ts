/**
 * Shapes of the content the Phase 2 interface shows.
 *
 * Every value of these types comes from demo modules in `src/lib/mock-data`.
 * Nothing here is real: there are no accounts, rooms or music yet. When the
 * database arrives (Phase 3 onwards) these types are replaced or derived from
 * the real schema, and only the modules that create the demo values go away.
 *
 * `src/lib/music/types.ts` is different: it describes licensed provider
 * tracks. A `TrackSummary` here is only what the interface needs to draw a row.
 */

export type PresenceStatus = "online" | "away" | "offline";

export interface UserSummary {
  readonly id: string;
  readonly name: string;
  readonly username: string;
  /** Colour hue (0-360) used to draw the generated avatar. */
  readonly hue: number;
}

export interface Friend extends UserSummary {
  readonly status: PresenceStatus;
  /** Short line shown under the name, e.g. what they are listening to. */
  readonly statusLine: string;
  readonly trackId?: string;
  readonly roomId?: string;
}

export interface FriendInvitation extends UserSummary {
  readonly mutualFriends: number;
  readonly note: string;
}

export interface MyProfile extends UserSummary {
  readonly bio: string;
  readonly favouriteGenres: readonly string[];
  readonly interests: readonly string[];
  readonly followers: number;
  readonly following: number;
  readonly totalListens: number;
  readonly roomsHosted: number;
  readonly friendsCount: number;
  readonly verified: boolean;
  readonly memberSince: string;
}

/* ---- Generated artwork ------------------------------------------------ */

export type CoverScene =
  | "aurora"
  | "mountains"
  | "orb"
  | "city"
  | "waves"
  | "rings"
  | "stars"
  | "dunes";

export interface CoverSpec {
  /** Decides every random detail, so the same spec always draws the same art. */
  readonly seed: number;
  readonly scene: CoverScene;
  /** Main and accent hues (0-360). */
  readonly hue: number;
  readonly hue2: number;
}

/* ---- Music ------------------------------------------------------------ */

export interface ArtistSummary {
  readonly id: string;
  readonly name: string;
  readonly genre: string;
  readonly followers: number;
  readonly hue: number;
}

export interface TrackSummary {
  readonly id: string;
  readonly title: string;
  readonly artistId: string;
  readonly album?: string;
  readonly durationSec: number;
  readonly genre: string;
  /** Demo play count. */
  readonly plays: number;
  readonly cover: CoverSpec;
}

export interface PlaylistSummary {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly ownerId: string;
  readonly trackIds: readonly string[];
  /** Shown on the card; may be larger than trackIds (demo). */
  readonly trackCount: number;
  readonly cover: CoverSpec;
}

export interface AlbumSummary {
  readonly id: string;
  readonly title: string;
  readonly artistId: string;
  readonly year: number;
  readonly trackCount: number;
  readonly cover: CoverSpec;
}

export interface GenreSummary {
  readonly id: string;
  readonly name: string;
  readonly hue: number;
  readonly icon: "chill" | "electronic" | "indie" | "hiphop" | "lofi" | "ambient";
}

export interface Collection {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly cover: CoverSpec;
}

/* ---- Rooms ------------------------------------------------------------ */

export const ROOM_CATEGORIES = [
  "Music",
  "Chill",
  "Party",
  "Focus",
  "Gaming",
] as const;
export type RoomCategory = (typeof ROOM_CATEGORIES)[number];

export interface RoomSummary {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly hostId: string;
  readonly category: RoomCategory;
  /** Demo listener count. */
  readonly listeners: number;
  readonly live: boolean;
  readonly isPrivate: boolean;
  readonly trackId: string;
  readonly cover: CoverSpec;
  /** Users shown in the room's participant list. */
  readonly participantIds: readonly string[];
}

export type RoomMemberRole = "host" | "co_host" | "member";

export interface RoomParticipant {
  readonly userId: string;
  readonly role: RoomMemberRole;
  /** Demo only: whether this person starts out muted. */
  readonly muted: boolean;
}

export interface ChatMessage {
  readonly id: string;
  readonly authorId: string;
  readonly text: string;
  readonly minutesAgo: number;
}

/* ---- Notifications and activity -------------------------------------- */

export type NotificationKind = "friend_request" | "room_invite" | "activity" | "system";

export interface AppNotification {
  readonly id: string;
  readonly kind: NotificationKind;
  readonly title: string;
  readonly body: string;
  readonly minutesAgo: number;
  readonly read: boolean;
}

export interface ActivityItem {
  readonly id: string;
  readonly userId: string;
  readonly text: string;
  readonly minutesAgo: number;
}
