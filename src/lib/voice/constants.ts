/**
 * Numbers that must agree between the browser and the database
 * (supabase/migrations/20261214200000_voice_chat.sql) are marked "database".
 */

/** database: at most this many people in voice per room (a full mesh stops being sensible beyond it). */
export const VOICE_MAX_PARTICIPANTS = 8;
/** How often a person in voice says "I am still here". */
export const VOICE_HEARTBEAT_MS = 15_000;
/** database: a session with no heartbeat for this long is dropped. Three beats of slack. */
export const VOICE_STALE_AFTER_MS = 45_000;
/** database: signals one person may send per minute. */
export const VOICE_SIGNALS_PER_MINUTE = 600;
/** database: the biggest signaling message. */
export const MAX_SIGNAL_BYTES = 16_384;
/** database: the most ICE candidates in one message. */
export const MAX_CANDIDATES_PER_SIGNAL = 25;

/** Wait before rebuilding a failed connection: 1, 2, 4, 8, 15 seconds, then give up. */
export const RECONNECT_DELAYS_MS: readonly number[] = [1_000, 2_000, 4_000, 8_000, 15_000];
/** A connection that is "disconnected" this long gets an ICE restart (offerer side). */
export const ICE_RESTART_AFTER_MS = 4_000;
/** A connection that has not become connected after this long counts as failed. */
export const CONNECT_TIMEOUT_MS = 15_000;
/** Mono voice: 32 kbps of Opus is clear speech and keeps a full mesh affordable. */
export const OPUS_MAX_BITRATE_BPS = 32_000;
/** Candidates are sent in small batches so a burst does not spend the signal budget. */
export const CANDIDATE_BATCH_MS = 120;

/** Public STUN servers used when none are configured (and when the ICE route cannot be reached). */
export const FALLBACK_STUN_URLS: readonly string[] = ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"];

/** Level analysis runs at about this many times a second. */
export const LEVEL_SAMPLES_PER_SECOND = 30;
