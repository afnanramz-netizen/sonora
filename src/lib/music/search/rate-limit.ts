/**
 * A small in-memory limiter: at most `max` actions per `windowMs` for each key.
 *
 * It protects the YouTube allowance (about 100 searches a day for the whole
 * app) and Spotify from one member's runaway typing. It lives in one server's
 * memory, so on a host that runs several copies each has its own count; that is
 * fine for this purpose. A shared limiter (Phase 12) can replace it.
 */
export interface RateLimiter {
  take(key: string, nowMs: number): { allowed: true } | { allowed: false; retryAfterSec: number };
}

export function createRateLimiter(options: { windowMs: number; max: number; maxKeys?: number }): RateLimiter {
  const { windowMs, max, maxKeys = 5000 } = options;
  const hits = new Map<string, number[]>();

  return {
    take(key, nowMs) {
      const recent = (hits.get(key) ?? []).filter((time) => nowMs - time < windowMs);
      if (recent.length >= max) {
        hits.set(key, recent);
        return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((recent[0]! + windowMs - nowMs) / 1000)) };
      }
      recent.push(nowMs);
      // Delete first so the key moves to the end: the map stays in least-recently-used order.
      hits.delete(key);
      hits.set(key, recent);
      if (hits.size > maxKeys) {
        const oldest = hits.keys().next().value;
        if (oldest !== undefined) hits.delete(oldest);
      }
      return { allowed: true };
    },
  };
}

/** A tiny time-limited cache for public data (no member information goes in). */
export interface TtlCache<T> {
  get(key: string, nowMs: number): T | undefined;
  set(key: string, value: T, nowMs: number): void;
}

export function createTtlCache<T>(options: { ttlMs: number; maxEntries: number }): TtlCache<T> {
  const entries = new Map<string, { value: T; expiresAt: number }>();
  return {
    get(key, nowMs) {
      const entry = entries.get(key);
      if (!entry) return undefined;
      if (entry.expiresAt <= nowMs) {
        entries.delete(key);
        return undefined;
      }
      return entry.value;
    },
    set(key, value, nowMs) {
      entries.delete(key);
      entries.set(key, { value, expiresAt: nowMs + options.ttlMs });
      if (entries.size > options.maxEntries) {
        const oldest = entries.keys().next().value;
        if (oldest !== undefined) entries.delete(oldest);
      }
    },
  };
}
