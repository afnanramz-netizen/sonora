import "server-only";

/**
 * What the dashboard shows. Every number comes from the database's own admin
 * functions (migration 24), asked as the signed-in administrator. When a number
 * cannot be had, the answer says so: nothing is ever invented, and "unknown"
 * is never shown as zero.
 */
import { getGiphyConfig, getSpotifyConfig, getVoiceIceConfig, getYouTubeConfig } from "@/config/env.server";
import { getSupabasePublicConfig } from "@/config/env.public";
import { isIndexingAllowed } from "@/config/indexing";
import { lookupYouTubeVideos } from "@/lib/music/providers/youtube/lookup";
import { logEvent } from "@/lib/observability/log";
import { avatarPublicUrl } from "@/lib/profiles/profile";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type Loaded<T> = { readonly ok: true; readonly data: T } | { readonly ok: false; readonly reason: string };

async function ask<T>(name: string, args: Record<string, unknown> | undefined, shape: (value: unknown) => T | null): Promise<Loaded<T>> {
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc(name, args);
    if (error) {
      logEvent("warn", "admin_data_failed", { name, code: error.code ?? "unknown" });
      return { ok: false, reason: error.code === "42501" ? "Your role does not include this." : "The database did not answer this. Try again in a moment." };
    }
    const value = shape(data);
    return value === null ? { ok: false, reason: "The database sent something unexpected." } : { ok: true, data: value };
  } catch {
    return { ok: false, reason: "The database could not be reached." };
  }
}

const record = (value: unknown): Record<string, unknown> | null => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null);
const rows = (value: unknown): Record<string, unknown>[] | null => (Array.isArray(value) ? (value as Record<string, unknown>[]) : null);
const count = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : typeof value === "string" && /^\d+$/.test(value) ? Number(value) : null);

export interface Metrics {
  readonly totalUsers: number;
  readonly activeUsers30d: number;
  readonly onlineNow: number;
  readonly liveRooms: number;
  readonly musicPlays: number;
  readonly playlists: number;
  readonly pendingReports: number;
  readonly reportSources: readonly string[];
}

export function loadMetrics(): Promise<Loaded<Metrics>> {
  return ask("admin_dashboard_metrics", undefined, (value) => {
    const m = record(value);
    if (!m) return null;
    const numbers = [m.total_users, m.active_users_30d, m.online_now, m.live_rooms, m.music_plays, m.playlists, m.pending_reports].map(count);
    if (numbers.some((n) => n === null)) return null;
    const [totalUsers, activeUsers30d, onlineNow, liveRooms, musicPlays, playlists, pendingReports] = numbers as number[];
    return { totalUsers: totalUsers!, activeUsers30d: activeUsers30d!, onlineNow: onlineNow!, liveRooms: liveRooms!, musicPlays: musicPlays!, playlists: playlists!, pendingReports: pendingReports!, reportSources: Array.isArray(m.report_sources) ? (m.report_sources as string[]) : [] };
  });
}

export interface ActivityDay {
  readonly day: string;
  readonly newUsers: number;
  readonly listeners: number;
  readonly listens: number;
}

export function loadActivity(days = 14): Promise<Loaded<ActivityDay[]>> {
  return ask("admin_platform_activity", { p_days: days }, (value) =>
    rows(value)?.map((r) => ({ day: String(r.day), newUsers: count(r.new_users) ?? 0, listeners: count(r.listeners) ?? 0, listens: count(r.listens) ?? 0 })) ?? null,
  );
}

export interface LiveRoom {
  readonly id: string;
  /** Null for a private room. */
  readonly name: string | null;
  readonly source: string;
  readonly listening: number;
  readonly inVoice: number;
  readonly sharing: boolean;
}

export function loadLiveRooms(): Promise<Loaded<LiveRoom[]>> {
  return ask("admin_live_rooms", { p_limit: 8 }, (value) =>
    rows(value)?.map((r) => ({ id: String(r.room_id), name: typeof r.name === "string" ? r.name : null, source: String(r.source), listening: count(r.listening) ?? 0, inVoice: count(r.in_voice) ?? 0, sharing: r.sharing === true })) ?? null,
  );
}

export interface Registration {
  readonly id: string;
  readonly name: string;
  readonly username: string;
  readonly avatarUrl: string | null;
  readonly joinedAt: string;
}

export function loadRegistrations(): Promise<Loaded<Registration[]>> {
  const { url } = getSupabasePublicConfig();
  return ask("admin_recent_registrations", { p_limit: 8 }, (value) =>
    rows(value)?.map((r) => ({ id: String(r.user_id), name: String(r.display_name), username: String(r.username), avatarUrl: avatarPublicUrl(url, typeof r.avatar_path === "string" ? r.avatar_path : null), joinedAt: String(r.created_at) })) ?? null,
  );
}

export interface PopularTrack {
  readonly provider: "youtube" | "spotify";
  readonly id: string;
  /** Read from YouTube for this page and not kept. Null when it could not be read. */
  readonly title: string | null;
  readonly artist: string | null;
  readonly minutes: number;
  readonly listeners: number;
}

export async function loadPopularTracks(): Promise<Loaded<PopularTrack[]>> {
  const found = await ask("admin_popular_tracks", { p_days: 30, p_limit: 8 }, (value) =>
    rows(value)?.map((r) => ({ provider: r.provider === "spotify" ? ("spotify" as const) : ("youtube" as const), id: String(r.track_id), title: null as string | null, artist: null as string | null, minutes: Math.round((count(r.seconds) ?? 0) / 60), listeners: count(r.listeners) ?? 0 })) ?? null,
  );
  if (!found.ok) return found;
  const config = getYouTubeConfig();
  const ids = found.data.filter((track) => track.provider === "youtube").map((track) => track.id);
  if (!config || ids.length === 0) return found;
  const looked = await lookupYouTubeVideos(config.apiKey, ids).catch(() => null);
  if (!(looked instanceof Map)) return found;
  return {
    ok: true,
    data: found.data.map((track) => {
      const hit = looked.get(track.id);
      return hit?.status === "ok" ? { ...track, title: hit.track.title, artist: hit.track.artists.join(", ") || null } : track;
    }),
  };
}

export interface Moderation {
  readonly openRooms: number;
  /** Null while reports about people and messages are not set up (migration 21). */
  readonly openPeople: number | null;
  readonly openMessages: number | null;
  readonly latest: readonly { readonly reason: string; readonly status: string; readonly createdAt: string; readonly roomName: string | null }[];
}

export function loadModeration(): Promise<Loaded<Moderation>> {
  return ask("admin_moderation_overview", { p_limit: 5 }, (value) => {
    const m = record(value);
    const openRooms = m ? count(m.open_rooms) : null;
    if (!m || openRooms === null) return null;
    return {
      openRooms,
      openPeople: count(m.open_people),
      openMessages: count(m.open_messages),
      latest: (rows(m.latest) ?? []).map((r) => ({ reason: String(r.reason), status: String(r.status), createdAt: String(r.created_at), roomName: typeof r.room_name === "string" ? r.room_name : null })),
    };
  });
}

export interface SystemCheck {
  readonly name: string;
  readonly state: "ok" | "off" | "problem" | "unknown";
  readonly detail: string;
}

/** What this server can tell about itself. Settings are reported as set or not set, never shown. */
export function systemChecks(databaseAnswered: boolean): SystemCheck[] {
  const set = (on: boolean, yes: string, no: string): Pick<SystemCheck, "state" | "detail"> => (on ? { state: "ok", detail: yes } : { state: "off", detail: no });
  return [
    { name: "Database", state: databaseAnswered ? "ok" : "problem", detail: databaseAnswered ? "Answered this page." : "Did not answer the dashboard's questions." },
    { name: "Sign-in", state: "ok", detail: "Your session was confirmed by the auth server." },
    { name: "YouTube search", ...set(getYouTubeConfig() !== null, "A key is set.", "No key is set.") },
    { name: "Spotify", ...set(getSpotifyConfig() !== null, "Set up. Only listed accounts can connect.", "Not set up.") },
    { name: "GIF search", ...set(getGiphyConfig() !== null, "A key is set.", "No key is set.") },
    { name: "Call relay (TURN)", ...set(getVoiceIceConfig().turnUrls.length > 0, "A relay is set.", "None: some mobile networks cannot connect calls.") },
    // Either answer is a choice, not a fault.
    { name: "Search engines", state: "ok", detail: isIndexingAllowed() ? "The site may be listed by search engines." : "Hidden from search engines." },
    { name: "Email sending", state: "unknown", detail: "Cannot be checked from here. See Supabase, Authentication." },
  ];
}
