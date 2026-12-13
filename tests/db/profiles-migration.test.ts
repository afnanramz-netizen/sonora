/**
 * Tests the REAL migration file (supabase/migrations/20261212190000_profiles_and_avatars.sql)
 * in an embedded Postgres (PGlite), with a small stand-in for Supabase's own
 * auth and storage parts (tests/db/supabase-stub.sql).
 *
 * What this proves: the SQL is valid, the profile trigger, constraints, Row
 * Level Security and storage policies behave as designed, and that someone
 * signed in as one user really cannot read or change another user's rows.
 * What this does NOT prove: anything about a live Supabase project (its Auth
 * server, Storage service, email, dashboard settings). Those are tested
 * separately and reported separately.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = process.cwd();
const stubSql = readFileSync(join(root, "tests/db/supabase-stub.sql"), "utf8");
const migrationSql = readFileSync(
  join(root, "supabase/migrations/20261212190000_profiles_and_avatars.sql"),
  "utf8",
);

let db: PGlite;

/** Runs `fn` as a signed-in user (RLS applies), then switches back. */
async function asUser<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${userId}', false);`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
  }
}

async function asAnon<T>(fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role anon;`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role;`);
  }
}

/** Creates an account the way Supabase Auth does: a row in auth.users (the trigger runs). */
async function signUp(name: string | null, email = `u${Math.random().toString(16).slice(2)}@example.com`) {
  const metadata = name === null ? {} : { full_name: name };
  const result = await db.query<{ id: string }>(
    `insert into auth.users (email, raw_user_meta_data) values ($1, $2::jsonb) returning id`,
    [email, JSON.stringify(metadata)],
  );
  return result.rows[0]!.id;
}

async function profileOf(id: string) {
  const result = await db.query<{
    id: string;
    username: string;
    display_name: string;
    bio: string | null;
    avatar_path: string | null;
    favorite_genres: string[];
    listening_interests: string[];
    created_at: string;
    updated_at: string;
  }>(`select * from public.profiles where id = $1`, [id]);
  return result.rows[0];
}

/** Resolves to the Postgres error code of a failing statement, or null if it succeeded. */
async function errorCode(run: () => Promise<unknown>): Promise<string | null> {
  try {
    await run();
    return null;
  } catch (error) {
    return (error as { code?: string }).code ?? "unknown";
  }
}

const RANDOM_FILE = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

beforeAll(async () => {
  db = new PGlite();
  await db.exec(stubSql);
  await db.exec(migrationSql);
});

afterAll(async () => {
  await db.close();
});

describe("migration", () => {
  it("can be run again without errors or duplicate objects (idempotent)", async () => {
    await expect(db.exec(migrationSql)).resolves.toBeDefined();
    const policies = await db.query(`select count(*)::int as n from pg_policies where tablename = 'profiles'`);
    expect((policies.rows[0] as { n: number }).n).toBe(3);
  });

  it("enables Row Level Security on profiles", async () => {
    const result = await db.query<{ relrowsecurity: boolean }>(
      `select relrowsecurity from pg_class where oid = 'public.profiles'::regclass`,
    );
    expect(result.rows[0]?.relrowsecurity).toBe(true);
  });

  it("defines no delete policy and no public (anonymous) policy", async () => {
    const result = await db.query<{ cmd: string; roles: string }>(
      `select cmd, roles::text as roles from pg_policies where tablename = 'profiles'`,
    );
    expect(result.rows.map((row) => row.cmd).sort()).toEqual(["INSERT", "SELECT", "UPDATE"]);
    for (const row of result.rows) {
      expect(row.roles).toBe("{authenticated}");
    }
  });

  it("stores no email address in the profiles table", async () => {
    const columns = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns where table_schema = 'public' and table_name = 'profiles'`,
    );
    expect(columns.rows.map((row) => row.column_name)).not.toContain("email");
  });
});

describe("profile creation trigger", () => {
  it("creates exactly one profile when an account is created", async () => {
    const id = await signUp("Alex Rivera");
    const count = await db.query<{ n: number }>(`select count(*)::int as n from public.profiles where id = $1`, [id]);
    expect(count.rows[0]?.n).toBe(1);
    const profile = await profileOf(id);
    expect(profile).toMatchObject({ display_name: "Alex Rivera", username: "alex_rivera", bio: null });
    expect(profile?.favorite_genres).toEqual([]);
    expect(profile?.listening_interests).toEqual([]);
    expect(profile?.avatar_path).toBeNull();
  });

  it("gives two people with the same name different usernames", async () => {
    const names = await Promise.all(Array.from({ length: 12 }, () => signUp("Sam Taylor")));
    const usernames = new Set<string>();
    for (const id of names) usernames.add((await profileOf(id))!.username);
    expect(usernames.size).toBe(12);
    for (const username of usernames) expect(username).toMatch(/^[a-z0-9_]{3,24}$/);
  });

  it("falls back to 'Listener' for a missing, blank or control-character-only name", async () => {
    for (const name of [null, "", "   ", "\u0007\u0001"]) {
      const id = await signUp(name);
      const profile = await profileOf(id);
      expect(profile?.display_name).toBe("Listener");
      expect(profile?.username).toMatch(/^listener/);
    }
  });

  it("cleans control characters and limits the length to 40", async () => {
    const id = await signUp(`  Alex\u0007   \tRiv\u0001era ${"x".repeat(80)}`);
    const profile = await profileOf(id);
    expect(profile!.display_name.length).toBeLessThanOrEqual(40);
    expect(profile!.display_name).not.toMatch(/[\u0000-\u001f]/);
    expect(profile!.display_name.startsWith("Alex Rivera")).toBe(true);
  });

  it("makes a valid username from names with symbols, emoji or other alphabets", async () => {
    for (const name of ["Zoë 🎧 O'Neil", "山田 太郎", "@@@", "A", "x".repeat(40)]) {
      const id = await signUp(name);
      const profile = await profileOf(id);
      expect(profile?.username, name).toMatch(/^[a-z0-9_]{3,24}$/);
    }
  });

  it("ignores a hostile name instead of failing the sign-up", async () => {
    const id = await signUp(`'); drop table public.profiles; --`);
    expect(await profileOf(id)).toBeDefined();
    const table = await db.query(`select to_regclass('public.profiles')::text as t`);
    expect((table.rows[0] as { t: string }).t).toBe("profiles");
  });

  it("removes the profile when the account is deleted", async () => {
    const id = await signUp("Short Lived");
    await db.query(`delete from auth.users where id = $1`, [id]);
    expect(await profileOf(id)).toBeUndefined();
  });

  it("gives a profile to accounts that existed before the migration (backfill)", async () => {
    await db.exec(`alter table auth.users disable trigger all;`);
    const old = await db.query<{ id: string }>(
      `insert into auth.users (email, raw_user_meta_data) values ('old@example.com', '{"full_name":"Old Timer"}') returning id`,
    );
    await db.exec(`alter table auth.users enable trigger all;`);
    const id = old.rows[0]!.id;
    expect(await profileOf(id)).toBeUndefined();

    await db.exec(migrationSql); // run again, as on an existing project
    const profile = await profileOf(id);
    expect(profile?.display_name).toBe("Old Timer");
    expect(profile?.username).toMatch(/^user_[0-9a-f]{12}$/);
  });
});

describe("constraints", () => {
  it.each([
    ["uppercase letters", "Alex"],
    ["too short", "ab"],
    ["too long", "a".repeat(25)],
    ["spaces", "al ex"],
    ["a dash", "al-ex"],
    ["a dot", "al.ex"],
  ])("rejects a username with %s", async (_label, username) => {
    const id = await signUp("Constraint Test");
    expect(await errorCode(() => db.query(`update public.profiles set username = $1 where id = $2`, [username, id]))).toBe("23514");
  });

  it("rejects a duplicate username", async () => {
    const first = await signUp("Dup One");
    const second = await signUp("Dup Two");
    const taken = (await profileOf(first))!.username;
    expect(await errorCode(() => db.query(`update public.profiles set username = $1 where id = $2`, [taken, second]))).toBe("23505");
  });

  it("limits name and bio", async () => {
    const id = await signUp("Limits");
    expect(await errorCode(() => db.query(`update public.profiles set display_name = '' where id = $1`, [id]))).toBe("23514");
    expect(await errorCode(() => db.query(`update public.profiles set display_name = $1 where id = $2`, ["x".repeat(41), id]))).toBe("23514");
    expect(await errorCode(() => db.query(`update public.profiles set display_name = E'bad\\u0007name' where id = $1`, [id]))).toBe("23514");
    expect(await errorCode(() => db.query(`update public.profiles set bio = $1 where id = $2`, ["x".repeat(161), id]))).toBe("23514");
    expect(await errorCode(() => db.query(`update public.profiles set bio = $1 where id = $2`, ["x".repeat(160), id]))).toBeNull();
  });

  it("limits genre and interest lists", async () => {
    const id = await signUp("Tags");
    const set = (column: string, value: string[]) =>
      db.query(`update public.profiles set ${column} = $1 where id = $2`, [value, id]);
    expect(await errorCode(() => set("favorite_genres", ["Jazz", "Lo-fi"]))).toBeNull();
    expect(await errorCode(() => set("favorite_genres", Array.from({ length: 9 }, (_, i) => `g${i}`)))).toBe("23514");
    expect(await errorCode(() => set("favorite_genres", ["x".repeat(31)]))).toBe("23514");
    expect(await errorCode(() => set("listening_interests", [""]))).toBe("23514");
    expect(await errorCode(() => set("listening_interests", ["bad\u0007tag"]))).toBe("23514");
  });

  it("only lets avatar_path point into the account's own folder, with an allowed extension", async () => {
    const id = await signUp("Avatar Path");
    const other = await signUp("Other Person");
    const set = (path: string | null) =>
      db.query(`update public.profiles set avatar_path = $1 where id = $2`, [path, id]);
    expect(await errorCode(() => set(`${id}/${RANDOM_FILE}.webp`))).toBeNull();
    expect(await errorCode(() => set(`${other}/${RANDOM_FILE}.webp`))).toBe("23514");
    expect(await errorCode(() => set(`${id}/${RANDOM_FILE}.svg`))).toBe("23514");
    expect(await errorCode(() => set(`${id}/../${other}/${RANDOM_FILE}.png`))).toBe("23514");
    expect(await errorCode(() => set(`${id}/nested/${RANDOM_FILE}.png`))).toBe("23514");
    expect(await errorCode(() => set(null))).toBeNull();
  });

  it("keeps updated_at current and never changes created_at", async () => {
    const id = await signUp("Clock");
    const before = (await profileOf(id))!;
    await new Promise((resolve) => setTimeout(resolve, 15));
    await db.query(`update public.profiles set bio = 'hello' where id = $1`, [id]);
    const after = (await profileOf(id))!;
    expect(new Date(after.updated_at).getTime()).toBeGreaterThan(new Date(before.updated_at).getTime());
    expect(new Date(after.created_at).getTime()).toBe(new Date(before.created_at).getTime());
  });
});

describe("Row Level Security on profiles", () => {
  it("lets a signed-in user read their own profile and no one else's", async () => {
    const a = await signUp("Reader A");
    const b = await signUp("Reader B");
    const rows = await asUser(a, async () => (await db.query<{ id: string }>(`select id from public.profiles`)).rows);
    expect(rows.map((row) => row.id)).toEqual([a]);
    const direct = await asUser(a, async () => (await db.query(`select id from public.profiles where id = $1`, [b])).rows);
    expect(direct).toEqual([]);
  });

  it("lets a signed-in user update their own profile", async () => {
    const a = await signUp("Editor A");
    await asUser(a, () =>
      db.query(
        `update public.profiles set display_name = 'Edited', bio = 'hi', favorite_genres = '{Jazz}', listening_interests = '{Vinyl}' where id = $1`,
        [a],
      ),
    );
    expect(await profileOf(a)).toMatchObject({ display_name: "Edited", bio: "hi", favorite_genres: ["Jazz"], listening_interests: ["Vinyl"] });
  });

  it("silently changes nothing when a user tries to update someone else's profile", async () => {
    const a = await signUp("Attacker");
    const b = await signUp("Victim");
    const result = await asUser(a, () => db.query(`update public.profiles set display_name = 'Hacked', bio = 'pwned' where id = $1`, [b]));
    expect(result.affectedRows).toBe(0);
    expect(await profileOf(b)).toMatchObject({ display_name: "Victim", bio: null });
  });

  it("does not let a user hand their row to someone else or change protected columns", async () => {
    const a = await signUp("Mover A");
    const b = await signUp("Mover B");
    await db.query(`delete from public.profiles where id = $1`, [b]); // so id B is free
    expect(await asUser(a, () => errorCode(() => db.query(`update public.profiles set id = $1 where id = $2`, [b, a])))).toBe("42501");
    expect(await asUser(a, () => errorCode(() => db.query(`update public.profiles set created_at = now() where id = $1`, [a])))).toBe("42501");
    expect(await asUser(a, () => errorCode(() => db.query(`update public.profiles set updated_at = now() where id = $1`, [a])))).toBe("42501");
  });

  it("lets a user create only their OWN missing profile", async () => {
    const lonely = await signUp("Lonely");
    const victim = await signUp("Victim Two");
    await db.query(`delete from public.profiles where id in ($1, $2)`, [lonely, victim]);
    const forOther = await asUser(lonely, () =>
      errorCode(() => db.query(`insert into public.profiles (id, username, display_name) values ($1, 'forged_one', 'Forged')`, [victim])),
    );
    expect(forOther).toBe("42501"); // new row violates row-level security policy
    const forSelf = await asUser(lonely, () =>
      errorCode(() => db.query(`insert into public.profiles (id, username, display_name) values ($1, 'lonely_self', 'Lonely')`, [lonely])),
    );
    expect(forSelf).toBeNull();
    expect((await profileOf(lonely))?.username).toBe("lonely_self");
    expect(await profileOf(victim)).toBeUndefined();
  });

  it("does not let a client delete profiles", async () => {
    const a = await signUp("Deleter");
    expect(await asUser(a, () => errorCode(() => db.query(`delete from public.profiles where id = $1`, [a])))).toBe("42501");
    expect(await profileOf(a)).toBeDefined();
  });

  it("gives signed-out visitors no access at all", async () => {
    const a = await signUp("Hidden");
    expect(await asAnon(() => errorCode(() => db.query(`select id from public.profiles`)))).toBe("42501");
    expect(await asAnon(() => errorCode(() => db.query(`update public.profiles set bio = 'x' where id = $1`, [a])))).toBe("42501");
    expect(await asAnon(() => errorCode(() => db.query(`insert into public.profiles (id, username, display_name) values (gen_random_uuid(), 'anon_made', 'Anon')`)))).toBe("42501");
    expect(await asAnon(() => errorCode(() => db.query(`delete from public.profiles`)))).toBe("42501");
  });

  it("treats a request with no login token as no user", async () => {
    await signUp("Nobody Sees");
    const rows = await asUser("00000000-0000-0000-0000-000000000000", async () => (await db.query(`select id from public.profiles`)).rows);
    expect(rows).toEqual([]);
  });

  it("does not let signed-in users run the internal helper functions", async () => {
    const a = await signUp("Caller");
    expect(await asUser(a, () => errorCode(() => db.query(`select public.handle_new_user()`)))).toBe("42501");
    expect(await asUser(a, () => errorCode(() => db.query(`select public.set_updated_at()`)))).toBe("42501");
  });
});

describe("avatars storage bucket", () => {
  it("is public, limited to 2 MB, and only allows JPEG, PNG and WebP", async () => {
    const bucket = await db.query<{ public: boolean; file_size_limit: string; allowed_mime_types: string[] }>(
      `select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'avatars'`,
    );
    expect(bucket.rows[0]?.public).toBe(true);
    expect(Number(bucket.rows[0]?.file_size_limit)).toBe(2 * 1024 * 1024);
    expect(bucket.rows[0]?.allowed_mime_types.sort()).toEqual(["image/jpeg", "image/png", "image/webp"]);
  });

  it("lets a user upload only into their own folder", async () => {
    const a = await signUp("Uploader A");
    const b = await signUp("Uploader B");
    const insert = (name: string) =>
      db.query(`insert into storage.objects (bucket_id, name, owner_id) values ('avatars', $1, $2)`, [name, a]);
    expect(await asUser(a, () => errorCode(() => insert(`${a}/${RANDOM_FILE}.webp`)))).toBeNull();
    expect(await asUser(a, () => errorCode(() => insert(`${b}/${RANDOM_FILE}.webp`)))).toBe("42501");
    expect(await asUser(a, () => errorCode(() => insert(`loose-file.webp`)))).toBe("42501");
  });

  it("does not apply to other buckets (no accidental access)", async () => {
    const a = await signUp("Other Bucket");
    await db.exec(`insert into storage.buckets (id, name) values ('private-docs', 'private-docs') on conflict do nothing;`);
    const code = await asUser(a, () =>
      errorCode(() => db.query(`insert into storage.objects (bucket_id, name) values ('private-docs', $1)`, [`${a}/x.webp`])),
    );
    expect(code).toBe("42501");
  });

  it("lets a user list, replace and delete only their own pictures", async () => {
    const a = await signUp("Owner A");
    const b = await signUp("Owner B");
    await db.query(`insert into storage.objects (bucket_id, name) values ('avatars', $1), ('avatars', $2)`, [
      `${a}/${RANDOM_FILE}.png`,
      `${b}/${RANDOM_FILE}.png`,
    ]);

    const visible = await asUser(a, async () => (await db.query<{ name: string }>(`select name from storage.objects where bucket_id = 'avatars'`)).rows);
    expect(visible.map((row) => row.name)).toEqual([`${a}/${RANDOM_FILE}.png`]);

    const hijack = await asUser(a, () => db.query(`update storage.objects set name = $1 where name = $2`, [`${a}/${RANDOM_FILE}x.png`, `${b}/${RANDOM_FILE}.png`]));
    expect(hijack.affectedRows).toBe(0);
    const stealDelete = await asUser(a, () => db.query(`delete from storage.objects where name = $1`, [`${b}/${RANDOM_FILE}.png`]));
    expect(stealDelete.affectedRows).toBe(0);
    const ownDelete = await asUser(a, () => db.query(`delete from storage.objects where name = $1`, [`${a}/${RANDOM_FILE}.png`]));
    expect(ownDelete.affectedRows).toBe(1);

    const left = await db.query<{ name: string }>(`select name from storage.objects where name like $1`, [`${b}/%`]);
    expect(left.rows).toHaveLength(1);
  });

  it("gives signed-out visitors no write access", async () => {
    const a = await signUp("Anon Upload");
    const code = await asAnon(() =>
      errorCode(() => db.query(`insert into storage.objects (bucket_id, name) values ('avatars', $1)`, [`${a}/${RANDOM_FILE}.webp`])),
    );
    expect(code).toBe("42501");
  });
});
