/**
 * Tests the REAL migration 5 (saved albums and followed artists) in an embedded
 * Postgres (PGlite), after migrations 1 and 2, with the small Supabase stand-ins
 * in tests/db/. It needs neither migration 3 nor 4.
 *
 * What this proves: the SQL is valid and can be run twice; each member can read,
 * add and remove ONLY their own rows (two different members); nobody can read or
 * change another member's saved albums or followed artists, and signed-out
 * visitors can read nothing; ids must have the right shape for their provider, so
 * no free text can be stored; duplicates are one row; the 2000-row limits hold;
 * rows cannot be edited; only ids are stored.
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
const catalogMigration = read("supabase/migrations/20261213230000_saved_albums_followed_artists.sql");

let db: PGlite;

async function asUser<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${userId}', false);`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
  }
}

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
const YT = "dQw4w9WgXcQ";

/** The two tables behave the same way, so every test runs for both. */
const TABLES = [
  { label: "saved albums", table: "user_saved_albums", idColumn: "provider_album_id", limit: "too_many_saved_albums", unique: "user_saved_albums_unique", fn: "limit_saved_albums" },
  { label: "followed artists", table: "user_followed_artists", idColumn: "provider_artist_id", limit: "too_many_followed_artists", unique: "user_followed_artists_unique", fn: "limit_followed_artists" },
] as const;

let alice: string;
let bob: string;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(stubSql);
  await db.exec(realtimeStubSql);
  await db.exec(profilesMigration);
  await db.exec(catalogMigration);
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
    await expect(db.exec(catalogMigration)).resolves.toBeDefined();
    const policies = await db.query<{ n: number }>(
      `select count(*)::int as n from pg_policies where schemaname = 'public' and tablename in ('user_saved_albums', 'user_followed_artists')`,
    );
    // select, insert and delete on each table.
    expect(policies.rows[0]?.n).toBe(6);
  });

  it("enables Row Level Security on both new tables", async () => {
    const result = await db.query<{ relname: string; relrowsecurity: boolean }>(
      `select relname, relrowsecurity from pg_class where relname in ('user_saved_albums', 'user_followed_artists') order by relname`,
    );
    expect(result.rows).toEqual([
      { relname: "user_followed_artists", relrowsecurity: true },
      { relname: "user_saved_albums", relrowsecurity: true },
    ]);
  });

  it("stores no text from a provider: only ids, no name, cover, artist or date columns", async () => {
    const result = await db.query<{ table_name: string; column_name: string }>(
      `select table_name, column_name from information_schema.columns
       where table_schema = 'public' and table_name in ('user_saved_albums', 'user_followed_artists')
       order by table_name, ordinal_position`,
    );
    expect(result.rows.map((row) => `${row.table_name}.${row.column_name}`)).toEqual([
      "user_followed_artists.id",
      "user_followed_artists.user_id",
      "user_followed_artists.provider",
      "user_followed_artists.provider_artist_id",
      "user_followed_artists.created_at",
      "user_saved_albums.id",
      "user_saved_albums.user_id",
      "user_saved_albums.provider",
      "user_saved_albums.provider_album_id",
      "user_saved_albums.created_at",
    ]);
  });

  it("keeps the limit functions out of reach of members", async () => {
    for (const { fn } of TABLES) {
      expect(await errorMessage(() => asUser(alice, () => db.query(`select public.${fn}()`)))).toMatch(/permission denied/i);
    }
  });
});

describe.each(TABLES)("$label", ({ table, idColumn, limit, unique }) => {
  async function add(userId: string, provider: string, id: string, asId = userId) {
    return asUser(userId, () =>
      db.query(`insert into public.${table} (user_id, provider, ${idColumn}) values ($1, $2, $3)`, [asId, provider, id]),
    );
  }

  async function ownedBy(userId: string): Promise<string[]> {
    return asUser(userId, async () => {
      const result = await db.query<{ provider: string; id: string }>(
        `select provider, ${idColumn} as id from public.${table} order by created_at, id`,
      );
      return result.rows.map((row) => `${row.provider}:${row.id}`);
    });
  }

  it("lets a member add and read back their own", async () => {
    await add(alice, "spotify", SP_A);
    await add(alice, "spotify", SP_B);
    await add(bob, "spotify", SP_B);
    expect(await ownedBy(alice)).toEqual([`spotify:${SP_A}`, `spotify:${SP_B}`]);
    expect(await ownedBy(bob)).toEqual([`spotify:${SP_B}`]);
  });

  it("does not let a member add a row for someone else", async () => {
    expect(await errorMessage(() => add(alice, "spotify", SP_A, bob))).toMatch(/row-level security/i);
    expect(await ownedBy(bob)).toEqual([]);
  });

  it("does not let a member see or remove another member's rows", async () => {
    await add(bob, "spotify", SP_B);
    const seen = await asUser(alice, () => db.query(`select * from public.${table} where user_id = $1`, [bob]));
    expect(seen.rows).toEqual([]);
    const removed = await asUser(alice, () => db.query(`delete from public.${table} where ${idColumn} = $1`, [SP_B]));
    expect(removed.affectedRows).toBe(0);
    expect(await ownedBy(bob)).toEqual([`spotify:${SP_B}`]);
  });

  it("lets a member remove their own", async () => {
    await add(alice, "spotify", SP_A);
    const removed = await asUser(alice, () => db.query(`delete from public.${table} where ${idColumn} = $1`, [SP_A]));
    expect(removed.affectedRows).toBe(1);
    expect(await ownedBy(alice)).toEqual([]);
  });

  it("does not let anyone edit a row (no update grant), even their own", async () => {
    await add(alice, "spotify", SP_A);
    const message = await errorMessage(() =>
      asUser(alice, () => db.query(`update public.${table} set ${idColumn} = $1 where user_id = $2`, [SP_B, alice])),
    );
    expect(message).toMatch(/permission denied/i);
  });

  it("gives a signed-out visitor no access at all", async () => {
    await add(alice, "spotify", SP_A);
    expect(await errorMessage(() => asAnon(() => db.query(`select * from public.${table}`)))).toMatch(/permission denied/i);
    expect(
      await errorMessage(() =>
        asAnon(() => db.query(`insert into public.${table} (user_id, provider, ${idColumn}) values ('${alice}', 'spotify', '${SP_B}')`)),
      ),
    ).toMatch(/permission denied/i);
  });

  it("treats the same item twice as one row, and lets two members hold the same one", async () => {
    await add(alice, "spotify", SP_A);
    expect(await errorMessage(() => add(alice, "spotify", SP_A))).toMatch(new RegExp(`${unique}|duplicate key`, "i"));
    await add(bob, "spotify", SP_A);
    expect(await ownedBy(alice)).toHaveLength(1);
    expect(await ownedBy(bob)).toHaveLength(1);
  });

  it.each([
    ["an unknown provider", "deezer", SP_A],
    ["YouTube, which has no albums or artists", "youtube", YT],
    ["SONORA Music, which is not open yet", "sonora", "9f0b3a5e-6b8c-4d2e-8a1f-123456789abc"],
    ["a Spotify id of the wrong length", "spotify", "short"],
    ["a Spotify id with symbols", "spotify", "4uLU6hMCjMI75M1A2tKU!!"],
    ["text pretending to be an id", "spotify", "<script>alert(1)</script>"],
    ["a YouTube id under the Spotify provider", "spotify", YT],
  ])("refuses %s", async (_label, provider, id) => {
    expect(await errorMessage(() => add(alice, provider, id))).toMatch(/check constraint/i);
    expect(await ownedBy(alice)).toEqual([]);
  });

  it("stops at 2000 with a clear code, and nothing is lost", async () => {
    await db.query(
      `insert into public.${table} (user_id, provider, ${idColumn})
       select $1, 'spotify', lpad(g::text, 22, 'a') from generate_series(1, 2000) g`,
      [alice],
    );
    expect(await errorMessage(() => add(alice, "spotify", SP_A))).toContain(limit);
    // Someone else is not affected, and a removal frees a place.
    await add(bob, "spotify", SP_A);
    await asUser(alice, () => db.query(`delete from public.${table} where ${idColumn} = lpad('1', 22, 'a')`));
    await add(alice, "spotify", SP_A);
    const count = await db.query<{ n: number }>(`select count(*)::int as n from public.${table} where user_id = $1`, [alice]);
    expect(count.rows[0]?.n).toBe(2000);
  });

  it("is removed together with the account", async () => {
    await add(alice, "spotify", SP_A);
    await db.query(`delete from auth.users where id = $1`, [alice]);
    const left = await db.query<{ n: number }>(`select count(*)::int as n from public.${table} where user_id = $1`, [alice]);
    expect(left.rows[0]?.n).toBe(0);
  });
});
