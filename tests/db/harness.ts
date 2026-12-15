/**
 * Shared set-up for the database tests that came after migration 2: an in-memory
 * Postgres (PGlite) with small stand-ins for Supabase's auth, storage and
 * Realtime parts, the real migrations applied in order, and helpers to act as
 * a particular signed-in person.
 *
 * What this proves: the SQL is valid and its rules hold. What it does NOT
 * prove: anything about a live Supabase project (the real Realtime service,
 * Storage, the dashboard settings). Those are tested separately and reported
 * separately.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { PGlite } from "@electric-sql/pglite";

const root = process.cwd();
const read = (file: string) => readFileSync(join(root, file), "utf8");

export const MIGRATIONS = {
  profiles: read("supabase/migrations/20261212190000_profiles_and_avatars.sql"),
  rooms: read("supabase/migrations/20261213150000_rooms_queue_playback.sql"),
  friends: read("supabase/migrations/20261214100000_friends.sql"),
  invitations: read("supabase/migrations/20261214120000_rooms_invitations.sql"),
  listening: read("supabase/migrations/20261214180000_listening_engine.sql"),
  voice: read("supabase/migrations/20261214200000_voice_chat.sql"),
  screen: read("supabase/migrations/20261214210000_screen_share.sql"),
  messaging: read("supabase/migrations/20261214230000_messaging.sql"),
  stickersGifs: read("supabase/migrations/20261214240000_stickers_gifs.sql"),
  socialFoundations: read("supabase/migrations/20261214250000_social_foundations.sql"),
  listeningRecord: read("supabase/migrations/20261214260000_listening_record.sql"),
  achievements: read("supabase/migrations/20261214270000_achievements.sql"),
  socialFeed: read("supabase/migrations/20261214280000_social_feed.sql"),
  discovery: read("supabase/migrations/20261214290000_discovery.sql"),
  notifications: read("supabase/migrations/20261214300000_notifications.sql"),
  // Library tables the profile reads (recent plays, followed artists). Not part of the older stacks.
  library: read("supabase/migrations/20261213190000_liked_and_recent_tracks.sql"),
  catalog: read("supabase/migrations/20261213230000_saved_albums_followed_artists.sql"),
} as const;

/** Reads a migration file that may not exist yet (so one test file can run on its own). */
export const migrationFile = (name: string) => read(`supabase/migrations/${name}`);

export async function createDb(migrations: string[]): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(read("tests/db/supabase-stub.sql"));
  await db.exec(read("tests/db/realtime-stub.sql"));
  for (const sql of migrations) await db.exec(sql);
  return db;
}

export function harness(getDb: () => PGlite) {
  /** Runs `fn` as the signed-in person (RLS applies), then goes back to the owner role. */
  async function asUser<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    const db = getDb();
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${userId}', false);`);
    try {
      return await fn();
    } finally {
      await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
    }
  }

  /** Runs `fn` as a visitor who is not signed in (the anon role). */
  async function asAnon<T>(fn: () => Promise<T>): Promise<T> {
    const db = getDb();
    await db.exec(`set role anon; select set_config('request.jwt.claim.sub', '', false);`);
    try {
      return await fn();
    } finally {
      await db.exec(`reset role;`);
    }
  }

  async function errorCode(run: () => Promise<unknown>): Promise<string | null> {
    try {
      await run();
      return null;
    } catch (error) {
      return (error as { code?: string }).code ?? "unknown";
    }
  }

  async function errorMessage(run: () => Promise<unknown>): Promise<string | null> {
    try {
      await run();
      return null;
    } catch (error) {
      return (error as Error).message;
    }
  }

  /** A new account (the database makes the profile and picks a username). */
  async function signUp(name: string): Promise<string> {
    const result = await getDb().query<{ id: string }>(
      `insert into auth.users (email, raw_user_meta_data) values ($1, $2::jsonb) returning id`,
      [`u${Math.random().toString(16).slice(2)}@example.com`, JSON.stringify({ full_name: name })],
    );
    return result.rows[0]!.id;
  }

  async function usernameOf(userId: string): Promise<string> {
    const result = await getDb().query<{ username: string }>(`select username from public.profiles where id = $1`, [userId]);
    return result.rows[0]!.username;
  }

  return { asUser, asAnon, errorCode, errorMessage, signUp, usernameOf };
}
