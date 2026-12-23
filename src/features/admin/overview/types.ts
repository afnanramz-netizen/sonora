/**
 * The shapes the Overview works with. Plain data only, so they can travel from the server to the browser and be
 * tested without either.
 */
export const RANGES = ["24h", "7d", "30d", "90d"] as const;
export type Range = (typeof RANGES)[number];
export const DEFAULT_RANGE: Range = "7d";

export const RANGE_LABEL: Record<Range, string> = { "24h": "24 Hours", "7d": "7 Days", "30d": "30 Days", "90d": "90 Days" };
export const RANGE_PHRASE: Record<Range, string> = { "24h": "the last 24 hours", "7d": "the last 7 days", "30d": "the last 30 days", "90d": "the last 90 days" };

export function isRange(value: unknown): value is Range {
  return typeof value === "string" && (RANGES as readonly string[]).includes(value);
}

export interface Pair {
  readonly current: number;
  readonly previous: number;
}

export interface SeriesPoint {
  /** The start of the hour or day, in UTC (an ISO time). */
  readonly t: string;
  readonly newUsers: number;
  readonly activeUsers: number;
  readonly sessions: number;
  readonly minutes: number;
  /** Null when songs are not recorded at this resolution (they are recorded per day, so never per hour). */
  readonly songs: number | null;
  readonly playlists: number;
  readonly rooms: number;
}

export interface Overview {
  readonly range: Range;
  readonly bucket: "hour" | "day";
  readonly generatedAt: string;
  readonly platformStarted: string | null;
  /** True only when the platform already existed through the whole previous period, so a comparison is fair. */
  readonly hasPrevious: boolean;
  readonly totals: { readonly users: number; readonly songs: number; readonly playlists: number; readonly listeningMinutes: number };
  readonly period: {
    readonly newUsers: Pair;
    readonly activeUsers: Pair;
    readonly playlists: Pair;
    readonly rooms: Pair;
    readonly sessions: Pair;
    readonly minutes: Pair;
    readonly songs: Pair & { readonly perDay: boolean };
  };
  readonly today: { readonly newUsers: number; readonly newUsersYesterday: number };
  readonly now: { readonly liveRooms: number; readonly online: number };
  readonly series: readonly SeriesPoint[];
  readonly peakHours: readonly { readonly hour: number; readonly sessions: number }[];
  readonly distribution: {
    readonly rooms: { readonly public: number; readonly private: number; readonly closed: number; readonly live: number };
    readonly engagement: { readonly frequent: number; readonly regular: number; readonly occasional: number; readonly inactive: number };
  };
  readonly attention: { readonly pendingReports: number; readonly sources: readonly string[] };
}

export interface LiveRoomRow {
  readonly id: string;
  /** Null for a private room: its name stays private. */
  readonly name: string | null;
  readonly owner: string | null;
  readonly isPrivate: boolean;
  readonly source: "spotify" | "youtube" | "sonora";
  readonly createdAt: string;
  readonly members: number;
  readonly maxMembers: number;
  readonly listening: number;
  readonly inVoice: number;
  readonly sharing: boolean;
  /** The provider's id of the song, when SONORA knows it (only rooms that play in sync). */
  readonly nowPlaying: string | null;
}

export interface LiveRoomsPage {
  readonly rows: readonly LiveRoomRow[];
  readonly total: number;
  readonly offset: number;
  readonly limit: number;
}

export const ACTIVITY_KINDS = ["user_registered", "room_created", "room_joined", "playlist_created", "song_played", "room_closed"] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export interface ActivityEvent {
  readonly kind: ActivityKind;
  readonly at: string;
  /** Null when the event is in a private room or playlist. */
  readonly actorName: string | null;
  readonly actorUsername: string | null;
  readonly entityType: "user" | "room" | "playlist";
  readonly entityId: string;
  readonly entityLabel: string | null;
  readonly isPrivate: boolean;
}

export interface ActivityPage {
  readonly events: readonly ActivityEvent[];
  /** True when there may be older events to load. */
  readonly more: boolean;
}

export type ServiceState = "operational" | "degraded" | "disconnected" | "not_configured" | "checking" | "unknown";

export interface ServiceHealth {
  readonly id: "supabase" | "database" | "auth" | "storage" | "realtime" | "youtube" | "spotify";
  readonly name: string;
  readonly state: ServiceState;
  readonly detail: string;
  readonly latencyMs: number | null;
}

export interface HealthReport {
  readonly checkedAt: string;
  readonly services: readonly ServiceHealth[];
}

export type Loaded<T> = { readonly ok: true; readonly data: T } | { readonly ok: false; readonly reason: string; /** The database's error code, when it gave one (P0002: not found). */ readonly code?: string };
