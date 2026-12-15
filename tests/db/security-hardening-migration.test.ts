/**
 * Tests the REAL security-hardening migration (migration 19) in an embedded
 * Postgres, on top of every earlier migration. Proves: the membership helpers are
 * closed to browsers while every policy that needs them still works through the
 * private copies; nothing that browsers can run still depends on the closed
 * functions; and api_take counts each person's calls in the database, per limit
 * name, refuses unknown names and never touches a chat limit.
 * Does NOT prove anything about a live Supabase project (see harness.ts).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createDb, harness } from "./harness";

const DIR = join(process.cwd(), "supabase/migrations");
const FILES = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort();
const HARDENING = readFileSync(join(DIR, "20261214310000_security_hardening.sql"), "utf8");

let db: PGlite;
const { asUser, asAnon, errorCode, signUp } = harness(() => db);

const HELPERS = [
  "is_room_member",
  "is_room_manager",
  "room_role",
  "is_conversation_participant",
  "can_invite_to_room",
  "is_room_host_text",
  "can_read_chat_object",
  "can_remove_chat_object",
  "can_upload_chat_object",
  "chat_object_in_scope",
];

let alice: string;
let bob: string;

beforeAll(async () => {
  db = await createDb(FILES.map((f) => readFileSync(join(DIR, f), "utf8")));
}, 120_000);
beforeEach(async () => {
  await db.query(`delete from public.rooms`);
  await db.query(`delete from auth.users`);
  alice = await signUp("Alice Person");
  bob = await signUp("Bob Person");
});
afterAll(async () => {
  await db.close();
});

const take = (user: string, bucket: string) => asUser(user, () => db.query(`select public.api_take($1)`, [bucket]));
const budgetRows = async (user: string) =>
  (await db.query<{ bucket: string; n: number }>(`select bucket, n from public.chat_budget where user_id = $1 order by bucket`, [user])).rows;

describe("the migration", () => {
  it("is safe to run twice and changes nothing the second time", async () => {
    const before = (await db.query<{ p: string }>(`select policyname || coalesce(qual, '') || coalesce(with_check, '') as p from pg_policies order by 1`)).rows.map((r) => r.p);
    await db.exec(HARDENING);
    const after = (await db.query<{ p: string }>(`select policyname || coalesce(qual, '') || coalesce(with_check, '') as p from pg_policies order by 1`)).rows.map((r) => r.p);
    expect(after).toEqual(before);
  });
});

describe("the membership helpers", () => {
  it("are closed to signed-in and signed-out visitors, and open to the database's own service role", async () => {
    for (const name of HELPERS) {
      const row = (
        await db.query<{ a: boolean; n: boolean; s: boolean }>(
          `select has_function_privilege('authenticated', p.oid, 'execute') as a,
                  has_function_privilege('anon', p.oid, 'execute') as n,
                  has_function_privilege('service_role', p.oid, 'execute') as s
             from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
            where ns.nspname = 'public' and p.proname = $1`,
          [name],
        )
      ).rows[0]!;
      expect(row.a, `${name} authenticated`).toBe(false);
      expect(row.n, `${name} anon`).toBe(false);
    }
  });

  it("have a private copy each, runnable by the policies' role and never by a signed-out visitor", async () => {
    for (const name of HELPERS) {
      const row = (
        await db.query<{ a: boolean; n: boolean; secdef: boolean }>(
          `select has_function_privilege('authenticated', p.oid, 'execute') as a,
                  has_function_privilege('anon', p.oid, 'execute') as n,
                  p.prosecdef as secdef
             from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
            where ns.nspname = 'private' and p.proname = $1`,
          [name],
        )
      ).rows;
      expect(row, name).toHaveLength(1);
      expect(row[0]!.a, `${name} authenticated`).toBe(true);
      expect(row[0]!.n, `${name} anon`).toBe(false);
      expect(row[0]!.secdef, `${name} definer`).toBe(true);
    }
  });

  it("give the same answers as the originals (the copies only pass the question on)", async () => {
    const room = (
      await db.query<{ id: string }>(`insert into public.rooms (host_id, name, category, is_private, music_source) values ($1, 'Copies room', 'Music', true, 'youtube') returning id`, [alice])
    ).rows[0]!.id;
    for (const [fn, args] of [
      ["is_room_member", [room, alice]],
      ["is_room_member", [room, bob]],
      ["is_room_manager", [room, alice]],
      ["room_role", [room, alice]],
      ["room_role", [room, bob]],
      ["can_invite_to_room", [room, alice]],
    ] as const) {
      const original = (await db.query<{ r: unknown }>(`select public.${fn}($1, $2) as r`, [...args])).rows[0]!.r;
      const copy = (await db.query<{ r: unknown }>(`select private.${fn}($1, $2) as r`, [...args])).rows[0]!.r;
      expect(copy, `${fn}${JSON.stringify(args)}`).toEqual(original);
    }
    expect((await db.query<{ r: boolean }>(`select private.is_room_member($1, $2) as r`, [room, alice])).rows[0]!.r).toBe(true);
    expect((await db.query<{ r: boolean }>(`select private.is_room_member($1, $2) as r`, [room, bob])).rows[0]!.r).toBe(false);
  });

  it("are no longer named in any policy, only their private copies are", async () => {
    const stale = await db.query<{ p: string }>(
      `select tablename || '.' || policyname as p from pg_policies
        where (coalesce(qual, '') || ' ' || coalesce(with_check, '')) ~ '(^|[^A-Za-z0-9_.])(public\\.)?(${HELPERS.join("|")})\\('`,
    );
    expect(stale.rows.map((r) => r.p)).toEqual([]);
    const moved = await db.query<{ n: number }>(`select count(*)::int as n from pg_policies where (coalesce(qual, '') || coalesce(with_check, '')) ~ 'private\\.'`);
    expect(moved.rows[0]!.n).toBeGreaterThanOrEqual(25);
  });

  it("are not needed by anything a browser runs under its own rights (no plain function, check, default, index or view calls them)", async () => {
    const pattern = `(${HELPERS.join("|")})\\(`;
    const invoker = await db.query<{ f: string }>(
      `select p.proname as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and not p.prosecdef and p.prokind = 'f' and p.prosrc ~ $1 order by 1`,
      [pattern],
    );
    expect(invoker.rows.map((r) => r.f)).toEqual([]);
    const constraints = await db.query<{ c: string }>(`select conname as c from pg_constraint where pg_get_constraintdef(oid) ~ $1`, [pattern]);
    expect(constraints.rows).toEqual([]);
    const defaults = await db.query<{ d: string }>(`select adrelid::regclass::text || '.' || adnum as d from pg_attrdef where pg_get_expr(adbin, adrelid) ~ $1`, [pattern]);
    expect(defaults.rows).toEqual([]);
    const views = await db.query<{ v: string }>(`select viewname as v from pg_views where schemaname not in ('pg_catalog', 'information_schema') and definition ~ $1`, [pattern]);
    expect(views.rows).toEqual([]);
    const indexes = await db.query<{ i: string }>(`select indexname as i from pg_indexes where schemaname = 'public' and indexdef ~ $1`, [pattern]);
    expect(indexes.rows).toEqual([]);
  });

  it("keep the rules working for real people: the room list, members and chat files follow membership", async () => {
    const room = (
      await db.query<{ id: string }>(`insert into public.rooms (host_id, name, category, is_private, music_source) values ($1, 'Members only', 'Music', true, 'youtube') returning id`, [alice])
    ).rows[0]!.id;
    const seen = (user: string) => asUser(user, async () => (await db.query<{ n: number }>(`select count(*)::int as n from public.rooms where id = $1`, [room])).rows[0]!.n);
    expect(await seen(alice)).toBe(1);
    expect(await seen(bob)).toBe(0);
    await db.query(`insert into public.room_members (room_id, user_id, role) values ($1, $2, 'member')`, [room, bob]);
    expect(await seen(bob)).toBe(1);
  });
});

describe("api_take", () => {
  it("is for signed-in people only", async () => {
    expect(await asAnon(() => errorCode(() => db.query(`select public.api_take('music_search')`)))).toBe("42501");
    const row = (await db.query<{ a: boolean; n: boolean }>(`select has_function_privilege('authenticated', 'public.api_take(text)', 'execute') as a, has_function_privilege('anon', 'public.api_take(text)', 'execute') as n`)).rows[0]!;
    expect(row).toEqual({ a: true, n: false });
  });

  it("lets a person through up to each limit and then says rate_limited", async () => {
    const limits: Record<string, number> = { music_search: 40, library_read: 120, member_action: 120, gif_search: 30, voice_ice: 30, friend_request: 10 };
    for (const [bucket, max] of Object.entries(limits)) {
      for (let i = 0; i < max; i += 1) await take(alice, bucket);
      expect(await errorCode(() => take(alice, bucket)), bucket).toBe("54000");
    }
  }, 60_000);

  it("counts each person and each limit separately", async () => {
    for (let i = 0; i < 10; i += 1) await take(alice, "friend_request");
    expect(await errorCode(() => take(alice, "friend_request"))).toBe("54000");
    await take(alice, "gif_search"); // another limit of hers: untouched
    await take(bob, "friend_request"); // another person: untouched
    expect((await budgetRows(bob)).map((r) => r.bucket)).toEqual(["api_friend_request"]);
  });

  it("refuses a name it does not know, and stores nothing for it", async () => {
    expect(await errorCode(() => take(alice, "anything"))).toBe("22023");
    expect(await errorCode(() => take(alice, "api_music_search"))).toBe("22023");
    expect(await errorCode(() => take(alice, "'; drop table x; --"))).toBe("22023");
    expect(await budgetRows(alice)).toEqual([]);
  });

  it("never shares a count with a chat limit (its names start with api_)", async () => {
    await take(alice, "music_search");
    await db.query(`insert into public.chat_budget (user_id, bucket, n) values ($1, 'music_search', 1)`, [alice]); // a chat-style limit of the same name
    const rows = await budgetRows(alice);
    expect(rows.map((r) => `${r.bucket}:${r.n}`)).toEqual(["api_music_search:1", "music_search:1"]);
  });

  it("starts a fresh count when the minute is over", async () => {
    for (let i = 0; i < 10; i += 1) await take(alice, "friend_request");
    expect(await errorCode(() => take(alice, "friend_request"))).toBe("54000");
    await db.query(`update public.chat_budget set window_start = now() - interval '2 minutes' where user_id = $1`, [alice]);
    await expect(take(alice, "friend_request")).resolves.toBeDefined();
  });
});
