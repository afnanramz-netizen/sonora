/** The shapes user management works with. Plain data only, so they can travel from the server to the browser and be tested. */
import type { AdminRole } from "../roles";

export type AccountState = "active" | "suspended" | "deactivated";
export type RoleFilter = AdminRole | "member";
export type Verification = "verified" | "unverified" | "na";

export interface UserRow {
  readonly id: string;
  readonly username: string;
  readonly name: string;
  readonly avatarPath: string | null;
  /** Null when this administrator's role does not include e-mail addresses (or the account has none). */
  readonly email: string | null;
  readonly status: AccountState;
  readonly statusUntil: string | null;
  readonly role: AdminRole | null;
  /** Null: no e-mail address, so "verified" does not apply. */
  readonly verified: boolean | null;
  readonly createdAt: string;
  readonly lastActive: string | null;
}

export interface UserPage {
  readonly rows: readonly UserRow[];
  readonly total: number;
}

export interface UsersSummary {
  readonly generatedAt: string;
  readonly total: number;
  readonly active30d: number;
  readonly newToday: number;
  readonly newMonth: number;
  readonly suspended: number;
  readonly deactivated: number;
  readonly verified: number;
  readonly withEmail: number;
}

export interface UsersInsights {
  readonly range: "24h" | "7d" | "30d" | "90d";
  readonly bucket: "hour" | "day";
  readonly generatedAt: string;
  readonly series: readonly { readonly t: string; readonly newUsers: number; readonly total: number }[];
  readonly status: { readonly active: number; readonly suspended: number; readonly deactivated: number };
  readonly verification: { readonly verified: number; readonly unverified: number; readonly notApplicable: number };
  readonly roles: Readonly<Record<RoleFilter, number>>;
  readonly engagement: {
    readonly recorded: { readonly frequent: number; readonly regular: number; readonly occasional: number; readonly noRecord: number };
    readonly listened30d: number;
    readonly seenOnline30d: number;
    readonly signedIn30d: number;
  };
  readonly recentActive: readonly { readonly id: string; readonly name: string; readonly username: string; readonly avatarPath: string | null; readonly at: string }[];
}

export interface UserDetail {
  readonly viewerRole: AdminRole;
  readonly id: string;
  readonly username: string;
  readonly name: string;
  readonly avatarPath: string | null;
  readonly bio: string | null;
  readonly createdAt: string;
  readonly profileUpdatedAt: string;
  readonly email: string | null;
  readonly emailVisible: boolean;
  readonly verified: boolean | null;
  readonly lastSignInAt: string | null;
  readonly lastSeenAt: string | null;
  readonly status: { readonly state: AccountState; readonly until: string | null; readonly reason: string | null; readonly since: string | null; readonly by: string | null };
  readonly role: AdminRole | null;
  readonly activity: {
    readonly listeningSessions: number;
    readonly listeningMinutes: number;
    readonly lastListenedAt: string | null;
    readonly songsListened: number;
    readonly roomsHosted: number;
    readonly roomsJoined: number;
    readonly playlists: number;
    readonly songsLiked: number;
    readonly friends: number;
    readonly followers: number;
    readonly following: number;
    readonly messagesSent: number;
  };
  readonly recent: readonly { readonly kind: "room_created" | "room_joined" | "playlist_created" | "listened"; readonly at: string; readonly label: string | null; readonly isPrivate: boolean; readonly minutes: number | null }[];
  /** False for your own account and for anyone of your rank or above: their notes and history are not shown to you, and the counts below are then 0. */
  readonly recordsVisible: boolean;
  readonly counts: { readonly warnings: number; readonly suspensions: number; readonly notes: number };
}

export type HistoryKind = "suspended" | "restored" | "reactivated" | "deactivated" | "warned" | "role_changed";

export interface HistoryItem {
  readonly id: number;
  readonly kind: HistoryKind;
  readonly category: string | null;
  readonly reason: string | null;
  readonly metadata: Readonly<Record<string, unknown>>;
  readonly actorName: string | null;
  readonly actorRole: AdminRole | null;
  readonly at: string;
}

export interface AdminNote {
  readonly id: string;
  readonly note: string;
  readonly authorName: string | null;
  readonly authorRole: AdminRole | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly mine: boolean;
}

export const WARNING_CATEGORIES = ["spam", "harassment", "inappropriate_content", "copyright", "impersonation", "other"] as const;
export type WarningCategory = (typeof WARNING_CATEGORIES)[number];
export const WARNING_LABEL: Record<WarningCategory, string> = {
  spam: "Spam",
  harassment: "Harassment",
  inappropriate_content: "Inappropriate content",
  copyright: "Copyright",
  impersonation: "Impersonation",
  other: "Something else",
};

export const SUSPENSION_DAYS = [1, 3, 7, 14, 30, 90, 365] as const;
