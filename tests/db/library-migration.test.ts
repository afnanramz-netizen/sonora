/**
 * Tests the REAL migration 3 (liked songs and recently played) in an embedded
 * Postgres (PGlite), after migrations 1 and 2, with the small Supabase stand-ins
 * in tests/db/.
 *
 * What this proves: the SQL is valid and can be run twice; each member can read,
 * add and remove ONLY their own rows (two different members); nobody can read or
 * change another member's library, and signed-out visitors can read nothing; ids
 * must have the right shape for their provider, so no free text can be stored;
 * duplicates are one like; the 5000-like limit holds; plays can only be recorded
 * through the function, repeat plays update one row, and only the newest 50 stay.
 *
 * What this does NOT prove: anything about a live Supabase project. That is
 * tested separately, by running the migration there and trying it as real people.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const root = process.cwd();
const read = (file: string) => readFileSync(join(root, file), "utf8");
const stubSql = read("tests/db/supabase-stub.sql");
const realtimeStubSql = read("tests/db/realtime-stub.sql");
const profilesMigration = read("supabase/migrations/20261212190000_profiles_and_avatars.sql");
const roomsMigration = read("supabase/migrations/20261213150000_rooms_queue_playback.sql");
const libraryMigration = read("supabase/migrations/20261213190000_liked_and_recent_tracks.sql");

let db: PGlite;

async function asUser<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${userId}', false);`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
  }
}

/** Runs as a visitor who is not signed in (the anon role, no user id). */
async function asAnon<T>(fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role anon; select set_config('request.jwt.claim.sub', '', false);`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role;`);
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

async function signUp(name: string): Promise<string> {
  const result = await db.query<{ id: string }>(
    `insert into auth.users (email, raw_user_meta_data) values ($1, $2::jsonb) returning id`,
    [`u${Math.random().toString(16).slice(2)}@example.com`, JSON.stringify({ full_name: name })],
  );
  return result.rows[0]!.id;
}

const SP_A = "4uLU6hMCjMI75M1A2tKUQC";
const SP_B = "7ouMYWpwJ422jRcDASZB7P";
const YT_A = "dQw4w9WgXcQ";
const YT_B = "9bZkp7q19f0";

async function like(userId: string, provider: string, id: string, asId = userId) {
  return asUser(userId, () =>
    db.query(`insert into public.user_liked_tracks (user_id, provider, provider_track_id) values ($1, $2, $3)`, [asId, provider, id]),
  );
}

async function likedBy(userId: string): Promise<string[]> {
  return asUser(userId, async () => {
    const result = await db.query<{ provider: string; provider_track_id: string }>(
      `select provider, provider_track_id from public.user_liked_tracks order by created_at, id`,
    );
    return result.rows.map((row) => `${row.provider}:${row.provider_track_id}`);
  });
}

async function play(userId: string, provider: string, id: string) {
  return asUser(userId, () => db.query(`select public.record_recent_play($1, $2)`, [provider, id]));
}

async function recentOf(userId: string): Promise<string[]> {
  return asUser(userId, async () => {
    const result = await db.query<{ provider: string; provider_track_id: string }>(
      `select provider, provider_track_id from public.user_recently_played order by played_at desc, provider_track_id`,
    );
    return result.rows.map((row) => `${row.provider}:${row.provider_track_id}`);
  });
}

let alice: string;
let bob: string;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(stubSql);
  await db.exec(realtimeStubSql);
  await db.exec(profilesMigration);
  await db.exec(roomsMigration);
  await db.exec(libraryMigration);
});

beforeEach(async () => {
  alice = await signUp("Alice");
  bob = await signUp("Bob");
});

afterAll(async () => {
  await db.close();
});

describe("migration", () => {
  it("can be run again without errors or duplicate objects (idempotent)", async () => {
    await expect(db.exec(libraryMigration)).resolves.toBeDefined();
    const policies = await db.query<{ n: number }>(
      `select count(*)::int as n from pg_policies where schemaname = 'public' and tablename in ('user_liked_tracks', 'user_recently_played')`,
    );
    // user_liked_tracks: select, insert, delete. user_recently_played: select, delete.
    expect(policies.rows[0]?.n).toBe(5);
  });

  it("enables Row Level Security on both new tables", async () => {
    const result = await db.query<{ relname: string; relrowsecurity: boolean }>(
      `select relname, relrowsecurity from pg_class where relname in ('user_liked_tracks', 'user_recently_played') order by relname`,
    );
    expect(result.rows).toEqual([
      { relname: "user_liked_tracks", relrowsecurity: true },
      { relname: "user_recently_played", relrowsecurity: true },
    ]);
  });

  it("stores no text from a provider: only ids, no title, artist, cover or length columns", async () => {
    const result = await db.query<{ table_name: string; column_name: string }>(
      `select table_name, column_name from information_schema.columns
       where table_schema = 'public' and table_name in ('user_liked_tracks', 'user_recently_played')
       order by table_name, ordinal_position`,
    );
    expect(result.rows.map((row) => `${row.table_name}.${row.column_name}`)).toEqual([
      "user_liked_tracks.id",
      "user_liked_tracks.user_id",
      "user_liked_tracks.provider",
      "user_liked_tracks.provider_track_id",
      "user_liked_tracks.created_at",
      "user_recently_played.user_id",
      "user_recently_played.provider",
      "user_recently_played.provider_track_id",
      "user_recently_played.played_at",
    ]);
  });
});

describe("liked songs: privacy between two members", () => {
  it("lets a member like songs and read them back, newest data only for themselves", async () => {
    await like(alice, "spotify", SP_A);
    await like(alice, "youtube", YT_A);
    await like(bob, "spotify", SP_B);
    expect(await likedBy(alice)).toEqual([`spotify:${SP_A}`, `youtube:${YT_A}`]);
    expect(await likedBy(bob)).toEqual([`spotify:${SP_B}`]);
  });

  it("does not let a member add a like for someone else", async () => {
    const message = await errorMessage(() => like(alice, "spotify", SP_A, bob));
    expect(message).toMatch(/row-level security/i);
    expect(await likedBy(bob)).toEqual([]);
  });

  it("does not let a member remove or see another member's likes", async () => {
    await like(bob, "spotify", SP_B);
    const removed = await asUser(alice, () => db.query(`delete from public.user_liked_tracks where provider_track_id = $1`, [SP_B]));
    expect(removed.affectedRows).toBe(0);
    const seen = await asUser(alice, () => db.query(`select * from public.user_liked_tracks where user_id = $1`, [bob]));
    expect(seen.rows).toEqual([]);
    expect(await likedBy(bob)).toEqual([`spotify:${SP_B}`]);
  });

  it("lets a member remove their own like", async () => {
    await like(alice, "youtube", YT_A);
    const removed = await asUser(alice, () => db.query(`delete from public.user_liked_tracks where provider_track_id = $1`, [YT_A]));
    expect(removed.affectedRows).toBe(1);
    expect(await likedBy(alice)).toEqual([]);
  });

  it("does not let anyone edit a like (no update grant), even their own", async () => {
    await like(alice, "spotify", SP_A);
    const message = await errorMessage(() =>
      asUser(alice, () => db.query(`update public.user_liked_tracks set provider_track_id = $1 where user_id = $2`, [SP_B, alice])),
    );
    expect(message).toMatch(/permission denied/i);
  });

  it("gives a signed-out visitor no access at all", async () => {
    await like(alice, "spotify", SP_A);
    for (const sql of [
      `select * from public.user_liked_tracks`,
      `select * from public.user_recently_played`,
      `insert into public.user_liked_tracks (user_id, provider, provider_track_id) values ('${alice}', 'spotify', '${SP_B}')`,
    ]) {
      expect(await errorMessage(() => asAnon(() => db.query(sql)))).toMatch(/permission denied/i);
    }
    expect(await errorMessage(() => asAnon(() => db.query(`select public.record_recent_play('spotify', $1)`, [SP_A])))).toMatch(
      /permission denied/i,
    );
  });
});

describe("liked songs: what may be stored", () => {
  it("treats the same song twice as one like", async () => {
    await like(alice, "spotify", SP_A);
    expect(await errorMessage(() => like(alice, "spotify", SP_A))).toMatch(/user_liked_tracks_unique|duplicate key/i);
    expect(await likedBy(alice)).toHaveLength(1);
  });

  it("lets two members like the same song", async () => {
    await like(alice, "youtube", YT_A);
    await like(bob, "youtube", YT_A);
    expect(await likedBy(alice)).toHaveLength(1);
    expect(await likedBy(bob)).toHaveLength(1);
  });

  it("keeps Spotify and YouTube apart even if an id were identical", async () => {
    await like(alice, "spotify", SP_A);
    await like(alice, "youtube", YT_A);
    expect(await likedBy(alice)).toHaveLength(2);
  });

  it.each([
    ["an unknown provider", "deezer", SP_A],
    ["a Spotify id of the wrong length", "spotify", "short"],
    ["a Spotify id with symbols", "spotify", "4uLU6hMCjMI75M1A2tKU!!"],
    ["a YouTube id of the wrong length", "youtube", "dQw4w9WgXc"],
    ["text pretending to be a YouTube id", "youtube", "<script>x</>"],
    ["a Spotify id under the YouTube provider", "youtube", SP_A],
    ["a YouTube id under the Spotify provider", "spotify", YT_A],
    ["a SONORA id that is not a UUID", "sonora", "not-a-uuid"],
  ])("refuses %s", async (_label, provider, id) => {
    expect(await errorMessage(() => like(alice, provider, id))).toMatch(/check constraint/i);
    expect(await likedBy(alice)).toEqual([]);
  });

  it("stops at 5000 liked songs with a clear code, and nothing is lost", async () => {
    await db.query(
      `insert into public.user_liked_tracks (user_id, provider, provider_track_id)
       select $1, 'youtube', lpad(g::text, 11, 'a') from generate_series(1, 5000) g`,
      [alice],
    );
    expect(await errorMessage(() => like(alice, "spotify", SP_A))).toContain("too_many_liked_tracks");
    // Someone else is not affected, and a removal frees a place.
    await like(bob, "spotify", SP_A);
    await asUser(alice, () => db.query(`delete from public.user_liked_tracks where provider_track_id = lpad('1', 11, 'a')`));
    await like(alice, "spotify", SP_A);
    const count = await db.query<{ n: number }>(`select count(*)::int as n from public.user_liked_tracks where user_id = $1`, [alice]);
    expect(count.rows[0]?.n).toBe(5000);
  });

  it("removes a member's library when their account is deleted", async () => {
    await like(alice, "spotify", SP_A);
    await play(alice, "youtube", YT_A);
    await db.query(`delete from auth.users where id = $1`, [alice]);
    const left = await db.query<{ n: number }>(
      `select (select count(*) from public.user_liked_tracks where user_id = $1)::int
            + (select count(*) from public.user_recently_played where user_id = $1)::int as n`,
      [alice],
    );
    expect(left.rows[0]?.n).toBe(0);
  });
});

describe("recently played", () => {
  it("records a play and lists it for the member only", async () => {
    await play(alice, "spotify", SP_A);
    expect(await recentOf(alice)).toEqual([`spotify:${SP_A}`]);
    expect(await recentOf(bob)).toEqual([]);
  });

  it("does not let a member write the table directly", async () => {
    const message = await errorMessage(() =>
      asUser(alice, () =>
        db.query(`insert into public.user_recently_played (user_id, provider, provider_track_id) values ($1, 'spotify', $2)`, [alice, SP_A]),
      ),
    );
    expect(message).toMatch(/permission denied/i);
  });

  it("does not let a member change or clear another member's history", async () => {
    await play(bob, "youtube", YT_B);
    const removed = await asUser(alice, () => db.query(`delete from public.user_recently_played`));
    expect(removed.affectedRows).toBe(0);
    expect(await recentOf(bob)).toEqual([`youtube:${YT_B}`]);
  });

  it("lets a member clear their own history", async () => {
    await play(alice, "youtube", YT_A);
    await asUser(alice, () => db.query(`delete from public.user_recently_played`));
    expect(await recentOf(alice)).toEqual([]);
  });

  it("refuses ids of the wrong shape and a call with nobody signed in", async () => {
    expect(await errorMessage(() => play(alice, "spotify", "nope"))).toMatch(/check constraint/i);
    expect(await errorMessage(() => play(alice, "deezer", SP_A))).toMatch(/check constraint/i);
    expect(await errorMessage(() => asUser("00000000-0000-0000-0000-000000000000", () => db.query(`select public.record_recent_play('spotify', $1)`, [SP_A])))).not.toBeNull();
  });

  it("keeps one row per track: a repeat within 10 seconds changes nothing, a later one moves it to the top", async () => {
    const playedAt = async (id: string) => {
      const result = await db.query<{ played_at: string }>(
        `select played_at::text as played_at from public.user_recently_played where user_id = $1 and provider_track_id = $2`,
        [alice, id],
      );
      return result.rows[0]?.played_at;
    };
    await play(alice, "spotify", SP_A);
    await play(alice, "youtube", YT_A);
    // Make the order certain: SP_A was played 3 seconds ago, YT_A just now.
    await db.query(`update public.user_recently_played set played_at = now() - interval '3 seconds' where provider_track_id = $1`, [SP_A]);
    const before = await playedAt(SP_A);

    // A repeat of SP_A inside 10 seconds is ignored: same time, same order.
    await play(alice, "spotify", SP_A);
    expect(await playedAt(SP_A)).toBe(before);
    expect(await recentOf(alice)).toEqual([`youtube:${YT_A}`, `spotify:${SP_A}`]);

    // Once the earlier play is a minute old, playing it again moves it to the top, still as ONE row.
    await db.query(`update public.user_recently_played set played_at = now() - interval '1 minute' where provider_track_id = $1`, [SP_A]);
    await db.query(`update public.user_recently_played set played_at = now() - interval '30 seconds' where provider_track_id = $1`, [YT_A]);
    await play(alice, "spotify", SP_A);
    expect(await recentOf(alice)).toEqual([`spotify:${SP_A}`, `youtube:${YT_A}`]);
    const rows = await db.query<{ n: number }>(`select count(*)::int as n from public.user_recently_played where user_id = $1`, [alice]);
    expect(rows.rows[0]?.n).toBe(2);
  });

  it("keeps only the newest 50, for that member alone", async () => {
    await db.query(
      `insert into public.user_recently_played (user_id, provider, provider_track_id, played_at)
       select $1, 'youtube', lpad(g::text, 11, 'b'), now() - make_interval(mins => g) from generate_series(1, 60) g`,
      [alice],
    );
    await play(bob, "spotify", SP_B);
    await play(alice, "spotify", SP_A);
    const mine = await recentOf(alice);
    expect(mine).toHaveLength(50);
    expect(mine[0]).toBe(`spotify:${SP_A}`);
    // The oldest ones went; the newest old one stayed.
    expect(mine).toContain(`youtube:${"1".padStart(11, "b")}`);
    expect(mine).not.toContain(`youtube:${"60".padStart(11, "b")}`);
    expect(await recentOf(bob)).toEqual([`spotify:${SP_B}`]);
  });
});
