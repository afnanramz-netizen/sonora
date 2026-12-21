import "server-only";

/**
 * What SONORA can actually verify about its services, from this server. A service is called "operational" only when
 * a real request to it just succeeded; nothing is assumed. Realtime needs a browser socket, so the page itself
 * reports that one (see use-admin-pulse.ts). Keys and addresses are never put in an answer.
 */
import { getSupabasePublicConfig, isSupabaseConfigured } from "@/config/env.public";
import { getSpotifyConfig, getYouTubeConfig } from "@/config/env.server";
import { createVideoCache, lookupYouTubeVideos } from "@/lib/music/providers/youtube/lookup";

import type { HealthReport, ServiceHealth } from "./types";

const TIMEOUT_MS = 5_000;
const SLOW_MS = 2_000;
const REMEMBER_MS = 20_000;
/** A well-known public video, used only to ask YouTube "does the key work?". */
const PROBE_VIDEO = "dQw4w9WgXcQ";

interface Probe {
  readonly status: number;
  readonly body: string;
  readonly ms: number;
}

async function probe(url: string, headers: Record<string, string> = {}): Promise<Probe | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const started = Date.now();
  try {
    const response = await fetch(url, { headers: { Accept: "application/json", ...headers }, cache: "no-store", signal: controller.signal });
    const body = (await response.text()).slice(0, 400);
    return { status: response.status, body, ms: Date.now() - started };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const slow = (ms: number) => (ms > SLOW_MS ? ` Answering slowly (${ms} ms).` : "");

type Check = Omit<ServiceHealth, "id" | "name">;

async function checkDatabase(url: string, key: string): Promise<Check> {
  // The same question /api/health/ready asks: a table browsers may not read must say "permission denied" (42501).
  const got = await probe(`${url}/rest/v1/profiles?select=id&limit=1`, { apikey: key });
  if (!got) return { state: "disconnected", detail: "Did not answer within 5 seconds.", latencyMs: null };
  const code = (() => {
    try {
      return (JSON.parse(got.body) as { code?: unknown }).code;
    } catch {
      return null;
    }
  })();
  const answered = got.status === 200 || ((got.status === 401 || got.status === 403) && code === "42501");
  if (!answered) return { state: "degraded", detail: `Answered with an unexpected reply (${got.status}).`, latencyMs: got.ms };
  return { state: got.ms > SLOW_MS ? "degraded" : "operational", detail: `The database answered a real question.${slow(got.ms)}`, latencyMs: got.ms };
}

async function checkAuth(url: string, key: string): Promise<Check> {
  const got = await probe(`${url}/auth/v1/health`, { apikey: key });
  if (!got) return { state: "disconnected", detail: "Did not answer within 5 seconds.", latencyMs: null };
  if (got.status !== 200) return { state: "degraded", detail: `Reported a problem (${got.status}).`, latencyMs: got.ms };
  return { state: got.ms > SLOW_MS ? "degraded" : "operational", detail: `The sign-in service reports healthy.${slow(got.ms)}`, latencyMs: got.ms };
}

async function checkStorage(url: string, key: string): Promise<Check> {
  // Asks for a file that does not exist in the profile-pictures bucket. "No such file" proves the service is up AND the
  // bucket exists; "no such bucket" means the bucket is missing. Nothing is read or written.
  const got = await probe(`${url}/storage/v1/object/public/avatars/health-check`, { apikey: key });
  if (!got) return { state: "disconnected", detail: "Did not answer within 5 seconds.", latencyMs: null };
  if (got.body.includes("NoSuchKey")) return { state: got.ms > SLOW_MS ? "degraded" : "operational", detail: `File storage answered and the picture bucket exists.${slow(got.ms)}`, latencyMs: got.ms };
  if (got.body.includes("NoSuchBucket")) return { state: "degraded", detail: "File storage answered, but the picture bucket is missing.", latencyMs: got.ms };
  return { state: "degraded", detail: `Answered with an unexpected reply (${got.status}).`, latencyMs: got.ms };
}

async function checkYouTube(): Promise<Check> {
  const config = getYouTubeConfig();
  if (!config) return { state: "not_configured", detail: "No YouTube key is set.", latencyMs: null };
  const started = Date.now();
  // A fresh, empty cache each time: the answer must come from YouTube now, not from an earlier lookup.
  const outcome = await lookupYouTubeVideos(config.apiKey, [PROBE_VIDEO], { cache: createVideoCache() }).catch(() => "unavailable" as const);
  const ms = Date.now() - started;
  if (outcome === "unavailable") return { state: "disconnected", detail: "YouTube did not answer, or refused the key.", latencyMs: null };
  if (outcome === "rate_limited") return { state: "degraded", detail: "YouTube's daily allowance for the key is used up.", latencyMs: ms };
  if (outcome === "not_configured") return { state: "not_configured", detail: "No YouTube key is set.", latencyMs: null };
  if (outcome.get(PROBE_VIDEO)?.status !== "ok") return { state: "degraded", detail: "YouTube answered, but did not return the test video.", latencyMs: ms };
  return { state: "operational", detail: "The key was accepted by a real request to YouTube.", latencyMs: ms };
}

async function checkSpotify(): Promise<Check> {
  if (!getSpotifyConfig()) return { state: "not_configured", detail: "Spotify is not set up.", latencyMs: null };
  // Members connect their own accounts, so SONORA has no app-wide login to test. An unsigned question to Spotify's API
  // must come back "401 unauthorised": that proves the service is up and answering.
  const got = await probe("https://api.spotify.com/v1/tracks/11dFghVXANMlKmJXsNCbNl");
  if (!got) return { state: "disconnected", detail: "Spotify did not answer within 5 seconds.", latencyMs: null };
  if (got.status === 401) return { state: "operational", detail: "Spotify is reachable and the app is set up. Members' own sign-ins are not tested here.", latencyMs: got.ms };
  return { state: "degraded", detail: `Spotify answered with an unexpected reply (${got.status}).`, latencyMs: got.ms };
}

let remembered: { at: number; report: HealthReport } | null = null;
let running: Promise<HealthReport> | null = null;

async function runChecks(): Promise<HealthReport> {
  const checkedAt = new Date().toISOString();
  const config = isSupabaseConfigured() ? getSupabasePublicConfig() : null;
  const none: Check = { state: "not_configured", detail: "Accounts are not set up.", latencyMs: null };
  const [database, auth, storage, youtube, spotify] = await Promise.all([
    config ? checkDatabase(config.url, config.publishableKey) : none,
    config ? checkAuth(config.url, config.publishableKey) : none,
    config ? checkStorage(config.url, config.publishableKey) : none,
    checkYouTube(),
    checkSpotify(),
  ]);

  // The project as a whole: every part answering is "operational", some is "degraded", none is "disconnected".
  const parts = [database, auth, storage];
  const answering = parts.filter((part) => part.state === "operational" || part.state === "degraded");
  const supabase: Check = !config
    ? none
    : answering.length === 0
      ? { state: "disconnected", detail: "None of its services answered.", latencyMs: null }
      : parts.every((part) => part.state === "operational")
        ? { state: "operational", detail: "The project answers on its database, sign-in and file storage.", latencyMs: Math.max(...parts.map((part) => part.latencyMs ?? 0)) }
        : { state: "degraded", detail: "The project answers, but not every part is healthy.", latencyMs: Math.max(...answering.map((part) => part.latencyMs ?? 0)) };

  return {
    checkedAt,
    services: [
      { id: "supabase", name: "Supabase", ...supabase },
      { id: "database", name: "Database", ...database },
      { id: "auth", name: "Authentication", ...auth },
      { id: "storage", name: "Storage", ...storage },
      { id: "youtube", name: "YouTube", ...youtube },
      { id: "spotify", name: "Spotify", ...spotify },
    ],
  };
}

/** The checks run at most once every 20 seconds per server, however often this is asked (so a busy refresh button cannot hammer YouTube's allowance). */
export async function checkServices(): Promise<HealthReport> {
  if (remembered && Date.now() - remembered.at < REMEMBER_MS) return remembered.report;
  running ??= runChecks()
    .then((report) => {
      remembered = { at: Date.now(), report };
      return report;
    })
    .finally(() => {
      running = null;
    });
  return running;
}
