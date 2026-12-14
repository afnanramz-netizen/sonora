/**
 * STUN and TURN settings for voice, built from the server's environment.
 *
 * STUN lets two browsers find each other's public addresses. TURN relays the audio
 * when a direct path is impossible (strict company or mobile-carrier networks).
 * TURN is optional and its credentials never leave the server except as the short
 * list handed to a signed-in member of the room (see /api/v1/voice/ice).
 *
 * TURN can be set up two ways:
 *  - VOICE_TURN_SECRET: a coturn "shared secret" (use-auth-secret). Credentials are
 *    made fresh for each request and expire (default 1 hour). Best choice.
 *  - VOICE_TURN_USERNAME + VOICE_TURN_CREDENTIAL: fixed credentials, for a hosted
 *    TURN service that issues them. They are shown to every signed-in member.
 *
 * Pure apart from the HMAC, so it is tested without a server.
 */
import { createHmac } from "node:crypto";

import { FALLBACK_STUN_URLS } from "./constants";

export const DEFAULT_STUN_URLS: readonly string[] = FALLBACK_STUN_URLS;
export const DEFAULT_TURN_TTL_SECONDS = 3_600;
const MIN_TTL_SECONDS = 300;
const MAX_TTL_SECONDS = 86_400;

const STUN_PATTERN = /^stuns?:[A-Za-z0-9.\-_]+(:\d{1,5})?$/;
const TURN_PATTERN = /^turns?:[A-Za-z0-9.\-_]+(:\d{1,5})?(\?transport=(udp|tcp))?$/;

/** Splits a comma-separated list and keeps only well-formed addresses of the right kind. */
export function parseIceUrlList(value: string | undefined, kind: "stun" | "turn"): string[] {
  if (!value) return [];
  const pattern = kind === "stun" ? STUN_PATTERN : TURN_PATTERN;
  return value
    .split(",")
    .map((part) => part.trim())
    .filter((part) => pattern.test(part));
}

export interface VoiceIceConfig {
  readonly stunUrls: readonly string[];
  readonly turnUrls: readonly string[];
  readonly turnUsername?: string;
  readonly turnCredential?: string;
  readonly turnSecret?: string;
  readonly ttlSeconds: number;
}

export interface VoiceIceEnv {
  readonly VOICE_STUN_URLS?: string;
  readonly VOICE_TURN_URLS?: string;
  readonly VOICE_TURN_USERNAME?: string;
  readonly VOICE_TURN_CREDENTIAL?: string;
  readonly VOICE_TURN_SECRET?: string;
  readonly VOICE_TURN_TTL_SECONDS?: number;
}

export function readVoiceIceConfig(env: VoiceIceEnv): VoiceIceConfig {
  const stun = parseIceUrlList(env.VOICE_STUN_URLS, "stun");
  const ttl = env.VOICE_TURN_TTL_SECONDS ?? DEFAULT_TURN_TTL_SECONDS;
  return {
    stunUrls: stun.length > 0 ? stun : DEFAULT_STUN_URLS,
    turnUrls: parseIceUrlList(env.VOICE_TURN_URLS, "turn"),
    turnUsername: env.VOICE_TURN_USERNAME,
    turnCredential: env.VOICE_TURN_CREDENTIAL,
    turnSecret: env.VOICE_TURN_SECRET,
    ttlSeconds: Math.min(MAX_TTL_SECONDS, Math.max(MIN_TTL_SECONDS, Math.round(ttl))),
  };
}

export interface IceServerEntry {
  urls: string[];
  username?: string;
  credential?: string;
}

export interface IceServersResult {
  readonly iceServers: IceServerEntry[];
  /** A TURN relay is configured, so connections that cannot go direct can still work. */
  readonly relayAvailable: boolean;
  /** When the TURN credentials stop working (epoch ms), or null when they do not expire. */
  readonly expiresAt: number | null;
}

/** coturn's REST scheme: username "<expiry unix seconds>:<user>", credential base64(HMAC-SHA1(secret, username)). */
export function turnRestCredentials(secret: string, userId: string, nowMs: number, ttlSeconds: number): { username: string; credential: string; expiresAt: number } {
  const expirySeconds = Math.floor(nowMs / 1000) + ttlSeconds;
  const username = `${expirySeconds}:${userId}`;
  const credential = createHmac("sha1", secret).update(username).digest("base64");
  return { username, credential, expiresAt: expirySeconds * 1000 };
}

export function buildIceServers(config: VoiceIceConfig, userId: string, nowMs: number): IceServersResult {
  const iceServers: IceServerEntry[] = [{ urls: [...config.stunUrls] }];
  let relayAvailable = false;
  let expiresAt: number | null = null;

  if (config.turnUrls.length > 0) {
    if (config.turnSecret) {
      const issued = turnRestCredentials(config.turnSecret, userId, nowMs, config.ttlSeconds);
      iceServers.push({ urls: [...config.turnUrls], username: issued.username, credential: issued.credential });
      relayAvailable = true;
      expiresAt = issued.expiresAt;
    } else if (config.turnUsername && config.turnCredential) {
      iceServers.push({ urls: [...config.turnUrls], username: config.turnUsername, credential: config.turnCredential });
      relayAvailable = true;
    }
  }
  return { iceServers, relayAvailable, expiresAt };
}
