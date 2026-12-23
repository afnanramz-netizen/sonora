/**
 * Turns what the database sent into user management's types, checking every field. Anything unexpected makes the whole
 * answer "unavailable"; a number is never guessed or defaulted to zero.
 */
import { isAdminRole, type AdminRole } from "../roles";
import type { AccountState, AdminNote, HistoryItem, HistoryKind, RoleFilter, UserDetail, UserRow, UsersInsights, UsersSummary } from "./types";

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : null);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const time = (v: unknown): string | null => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v : null);
const role = (v: unknown): AdminRole | null => (isAdminRole(v) ? v : null);
const STATES: readonly string[] = ["active", "suspended", "deactivated"];
const state = (v: unknown): AccountState | null => (typeof v === "string" && STATES.includes(v) ? (v as AccountState) : null);

function numbers<K extends string>(v: unknown, keys: readonly K[]): Record<K, number> | null {
  const r = rec(v);
  if (!r) return null;
  const out = {} as Record<K, number>;
  for (const key of keys) {
    const n = num(r[key]);
    if (n === null) return null;
    out[key] = n;
  }
  return out;
}

export function parseUserRow(raw: unknown): { row: UserRow; total: number } | null {
  const r = rec(raw);
  if (!r) return null;
  const id = str(r.user_id);
  const username = str(r.username);
  const name = str(r.display_name);
  const status = state(r.status);
  const createdAt = time(r.created_at);
  const total = num(r.total_count);
  if (!id || !username || !name || !status || !createdAt || total === null) return null;
  if (r.role !== null && r.role !== undefined && !isAdminRole(r.role)) return null;
  if (r.verified !== null && typeof r.verified !== "boolean") return null;
  return {
    total,
    row: {
      id,
      username,
      name,
      avatarPath: str(r.avatar_path),
      email: str(r.email),
      status,
      statusUntil: time(r.status_until),
      role: role(r.role),
      verified: r.verified === null ? null : (r.verified as boolean),
      createdAt,
      lastActive: time(r.last_active),
    },
  };
}

export function parseSummary(v: unknown): UsersSummary | null {
  const r = rec(v);
  const n = numbers(v, ["total", "active_30d", "new_today", "new_month", "suspended", "deactivated", "verified", "with_email"] as const);
  const generatedAt = r ? time(r.generated_at) : null;
  if (!n || !generatedAt) return null;
  return { generatedAt, total: n.total, active30d: n.active_30d, newToday: n.new_today, newMonth: n.new_month, suspended: n.suspended, deactivated: n.deactivated, verified: n.verified, withEmail: n.with_email };
}

export function parseInsights(v: unknown): UsersInsights | null {
  const r = rec(v);
  if (!r || !["24h", "7d", "30d", "90d"].includes(String(r.range)) || (r.bucket !== "hour" && r.bucket !== "day")) return null;
  const generatedAt = time(r.generated_at);
  const status = numbers(r.status, ["active", "suspended", "deactivated"] as const);
  const verification = numbers(r.verification, ["verified", "unverified", "not_applicable"] as const);
  const roles = numbers(r.roles, ["member", "super_admin", "admin", "moderator", "content_manager", "support"] as const);
  const eng = rec(r.engagement);
  const tiers = numbers(eng?.recorded_activity_30d, ["frequent", "regular", "occasional", "no_record"] as const);
  const rest = numbers(eng, ["listened_30d", "seen_online_30d", "signed_in_30d"] as const);
  if (!generatedAt || !status || !verification || !roles || !tiers || !rest || !Array.isArray(r.series) || !Array.isArray(r.recent_active)) return null;
  const series: { t: string; newUsers: number; total: number }[] = [];
  for (const raw of r.series) {
    const p = rec(raw);
    const t = p ? time(p.t) : null;
    const nn = numbers(p, ["new_users", "total"] as const);
    if (!t || !nn) return null;
    series.push({ t, newUsers: nn.new_users, total: nn.total });
  }
  const recentActive: UsersInsights["recentActive"][number][] = [];
  for (const raw of r.recent_active) {
    const p = rec(raw);
    const id = p ? str(p.user_id) : null;
    const name = p ? str(p.display_name) : null;
    const username = p ? str(p.username) : null;
    const at = p ? time(p.at) : null;
    if (!p || !id || !name || !username || !at) return null;
    recentActive.push({ id, name, username, avatarPath: str(p.avatar_path), at });
  }
  return {
    range: r.range as UsersInsights["range"],
    bucket: r.bucket,
    generatedAt,
    series,
    status,
    verification: { verified: verification.verified, unverified: verification.unverified, notApplicable: verification.not_applicable },
    roles: roles as Readonly<Record<RoleFilter, number>>,
    engagement: { recorded: { frequent: tiers.frequent, regular: tiers.regular, occasional: tiers.occasional, noRecord: tiers.no_record }, listened30d: rest.listened_30d, seenOnline30d: rest.seen_online_30d, signedIn30d: rest.signed_in_30d },
    recentActive,
  };
}

const RECENT_KINDS = ["room_created", "room_joined", "playlist_created", "listened"] as const;

export function parseDetail(v: unknown): UserDetail | null {
  const r = rec(v);
  const profile = rec(r?.profile);
  const account = rec(r?.account);
  const status = rec(r?.status);
  const viewer = rec(r?.viewer);
  const act = numbers(r?.activity, ["listening_sessions", "listening_minutes", "songs_listened", "rooms_hosted", "rooms_joined", "playlists", "songs_liked", "friends", "followers", "following", "messages_sent"] as const);
  const counts = numbers(r?.counts, ["warnings", "suspensions", "notes"] as const);
  const viewerRole = role(viewer?.role);
  const id = str(profile?.id);
  const username = str(profile?.username);
  const name = str(profile?.display_name);
  const createdAt = time(profile?.created_at);
  const updatedAt = time(profile?.updated_at);
  const st = state(status?.state);
  if (!r || !profile || !account || !status || !act || !counts || !viewerRole || !id || !username || !name || !createdAt || !updatedAt || !st || !Array.isArray(r.recent)) return null;
  const recent: UserDetail["recent"][number][] = [];
  for (const raw of r.recent) {
    const e = rec(raw);
    const at = e ? time(e.at) : null;
    if (!e || !at || !(RECENT_KINDS as readonly unknown[]).includes(e.kind)) return null;
    recent.push({ kind: e.kind as UserDetail["recent"][number]["kind"], at, label: str(e.label), isPrivate: e.is_private === true, minutes: num(e.minutes) });
  }
  const activity = rec(r.activity)!;
  return {
    viewerRole,
    id,
    username,
    name,
    avatarPath: str(profile.avatar_path),
    bio: str(profile.bio),
    createdAt,
    profileUpdatedAt: updatedAt,
    email: str(account.email),
    emailVisible: account.email_visible === true,
    verified: account.verified === null ? null : account.verified === true,
    lastSignInAt: time(account.last_sign_in_at),
    lastSeenAt: time(account.last_seen_at),
    status: { state: st, until: time(status.until), reason: str(status.reason), since: time(status.since), by: str(status.by) },
    role: role(r.role),
    activity: {
      listeningSessions: act.listening_sessions,
      listeningMinutes: act.listening_minutes,
      lastListenedAt: time(activity.last_listened_at),
      songsListened: act.songs_listened,
      roomsHosted: act.rooms_hosted,
      roomsJoined: act.rooms_joined,
      playlists: act.playlists,
      songsLiked: act.songs_liked,
      friends: act.friends,
      followers: act.followers,
      following: act.following,
      messagesSent: act.messages_sent,
    },
    recent,
    recordsVisible: r.records_visible === true,
    counts: { warnings: counts.warnings, suspensions: counts.suspensions, notes: counts.notes },
  };
}

const KINDS: readonly string[] = ["suspended", "restored", "reactivated", "deactivated", "warned", "role_changed"];

export function parseHistory(raw: unknown): HistoryItem | null {
  const r = rec(raw);
  const id = r ? num(r.id) : null;
  const at = r ? time(r.created_at) : null;
  if (!r || id === null || !at || typeof r.action_type !== "string" || !KINDS.includes(r.action_type)) return null;
  return { id, kind: r.action_type as HistoryKind, category: str(r.category), reason: str(r.reason), metadata: rec(r.metadata) ?? {}, actorName: str(r.actor_name), actorRole: role(r.actor_role), at };
}

export function parseNote(raw: unknown): AdminNote | null {
  const r = rec(raw);
  const id = r ? str(r.id) : null;
  const note = r ? str(r.note) : null;
  const createdAt = r ? time(r.created_at) : null;
  const updatedAt = r ? time(r.updated_at) : null;
  if (!r || !id || note === null || !createdAt || !updatedAt) return null;
  return { id, note, authorName: str(r.author_name), authorRole: role(r.author_role), createdAt, updatedAt, mine: r.mine === true };
}
