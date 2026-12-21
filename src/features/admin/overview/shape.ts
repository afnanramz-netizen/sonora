/**
 * Turns what the database sent into the Overview's types, checking every field. Anything unexpected makes the whole
 * answer "unavailable"; a number is never guessed or defaulted to zero.
 */
import { ACTIVITY_KINDS, isRange, type ActivityEvent, type ActivityKind, type LiveRoomRow, type Overview, type Pair, type SeriesPoint } from "./types";

type Rec = Record<string, unknown>;

const rec = (value: unknown): Rec | null => (value && typeof value === "object" && !Array.isArray(value) ? (value as Rec) : null);
const num = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value)) return Number(value);
  return null;
};
const str = (value: unknown): string | null => (typeof value === "string" ? value : null);
const iso = (value: unknown): string | null => (typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null);

function pair(value: unknown): Pair | null {
  const r = rec(value);
  const current = r ? num(r.current) : null;
  const previous = r ? num(r.previous) : null;
  return current === null || previous === null ? null : { current, previous };
}

function numbers<K extends string>(value: unknown, keys: readonly K[]): Record<K, number> | null {
  const r = rec(value);
  if (!r) return null;
  const out = {} as Record<K, number>;
  for (const key of keys) {
    const n = num(r[key]);
    if (n === null) return null;
    out[key] = n;
  }
  return out;
}

export function parseOverview(value: unknown): Overview | null {
  const r = rec(value);
  if (!r || !isRange(r.range) || (r.bucket !== "hour" && r.bucket !== "day")) return null;
  const generatedAt = iso(r.generated_at);
  const totals = numbers(r.totals, ["users", "songs", "playlists", "listening_minutes"] as const);
  const today = numbers(r.today, ["new_users", "new_users_yesterday"] as const);
  const now = numbers(r.now, ["live_rooms", "online"] as const);
  const period = rec(r.period);
  const newUsers = pair(period?.new_users);
  const activeUsers = pair(period?.active_users);
  const playlists = pair(period?.playlists);
  const rooms = pair(period?.rooms);
  const sessions = pair(period?.sessions);
  const minutes = pair(period?.minutes);
  const songsPair = pair(period?.songs);
  const dist = rec(r.distribution);
  const roomDist = numbers(dist?.rooms, ["public", "private", "closed", "live"] as const);
  const engagement = numbers(dist?.engagement, ["frequent", "regular", "occasional", "inactive"] as const);
  const attention = rec(r.attention);
  const pending = attention ? num(attention.pending_reports) : null;
  if (!generatedAt || !totals || !today || !now || !newUsers || !activeUsers || !playlists || !rooms || !sessions || !minutes || !songsPair || !roomDist || !engagement || pending === null) return null;
  if (!Array.isArray(r.series) || !Array.isArray(r.peak_hours)) return null;

  const series: SeriesPoint[] = [];
  for (const raw of r.series) {
    const p = rec(raw);
    const t = p ? iso(p.t) : null;
    const nums = p ? numbers(p, ["new_users", "active_users", "sessions", "minutes", "playlists", "rooms"] as const) : null;
    if (!p || !t || !nums) return null;
    const songs = p.songs === null ? null : num(p.songs);
    if (p.songs !== null && songs === null) return null;
    series.push({ t, newUsers: nums.new_users, activeUsers: nums.active_users, sessions: nums.sessions, minutes: nums.minutes, songs, playlists: nums.playlists, rooms: nums.rooms });
  }
  const peakHours: { hour: number; sessions: number }[] = [];
  for (const raw of r.peak_hours) {
    const nums = numbers(raw, ["hour", "sessions"] as const);
    if (!nums) return null;
    peakHours.push(nums);
  }

  return {
    range: r.range,
    bucket: r.bucket,
    generatedAt,
    platformStarted: iso(r.platform_started),
    hasPrevious: r.has_previous === true,
    totals: { users: totals.users, songs: totals.songs, playlists: totals.playlists, listeningMinutes: totals.listening_minutes },
    period: { newUsers, activeUsers, playlists, rooms, sessions, minutes, songs: { ...songsPair, perDay: rec(period?.songs)?.per_day === true } },
    today: { newUsers: today.new_users, newUsersYesterday: today.new_users_yesterday },
    now: { liveRooms: now.live_rooms, online: now.online },
    series,
    peakHours,
    distribution: { rooms: roomDist, engagement },
    attention: { pendingReports: pending, sources: Array.isArray(attention?.report_sources) ? (attention!.report_sources as unknown[]).filter((s): s is string => typeof s === "string") : [] },
  };
}

export function parseLiveRoom(raw: unknown): { row: LiveRoomRow; total: number } | null {
  const r = rec(raw);
  if (!r) return null;
  const id = str(r.room_id);
  const createdAt = iso(r.created_at);
  const nums = numbers(r, ["members", "max_members", "listening", "in_voice", "total_count"] as const);
  const source = r.source === "youtube" || r.source === "spotify" || r.source === "sonora" ? r.source : null;
  if (!id || !createdAt || !nums || !source || typeof r.is_private !== "boolean") return null;
  return {
    total: nums.total_count,
    row: {
      id,
      name: str(r.name),
      owner: str(r.owner_name),
      isPrivate: r.is_private,
      source,
      createdAt,
      members: nums.members,
      maxMembers: nums.max_members,
      listening: nums.listening,
      inVoice: nums.in_voice,
      sharing: r.sharing === true,
      nowPlaying: str(r.now_playing),
    },
  };
}

const isKind = (value: unknown): value is ActivityKind => typeof value === "string" && (ACTIVITY_KINDS as readonly string[]).includes(value);

export function parseActivityEvent(raw: unknown): ActivityEvent | null {
  const r = rec(raw);
  if (!r || !isKind(r.kind)) return null;
  const at = iso(r.at);
  const entityId = str(r.entity_id);
  const entityType = r.entity_type === "user" || r.entity_type === "room" || r.entity_type === "playlist" ? r.entity_type : null;
  if (!at || !entityId || !entityType) return null;
  return {
    kind: r.kind,
    at,
    actorName: str(r.actor_name),
    actorUsername: str(r.actor_username),
    entityType,
    entityId,
    entityLabel: str(r.entity_label),
    isPrivate: r.is_private === true,
  };
}
