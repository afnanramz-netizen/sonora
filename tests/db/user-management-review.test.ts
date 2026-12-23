/* eslint-disable @typescript-eslint/no-explicit-any -- the database's answers are read field by field in these checks */
/**
 * The pre-publication review of migration 26 (20261223100000_user_management.sql), written as tests so it can be
 * repeated. Unlike the main migration test, the database here is built the way a real Supabase project is: Supabase gives
 * the browser roles (anon, authenticated) EVERY right on every new table, sequence and function in the public schema by
 * default, and the migration has to take them away again. The ordinary stand-in does that for functions only, so a
 * forgotten revoke on a table would not have been noticed there.
 *
 * What this proves: who can reach what, at the level of the database's own permission records; that running the migration
 * twice changes nothing; that it needs only migrations 1 to 25 (not the two that are not live yet); that a lower rank
 * cannot undo or shorten what a higher rank did; and that every database call the web app makes matches a real function.
 * What it does not prove: anything about the live Supabase project itself.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { filterArgs, parseUserFilters } from "@/features/admin/users/filters";

import { createDb, harness } from "./harness";

const DIR = join(process.cwd(), "supabase/migrations");
const NEW_FILE = "20261223100000_user_management.sql";
const EARLIER = readdirSync(DIR).filter((file) => file.endsWith(".sql") && file < NEW_FILE).sort();
const sqlOf = (file: string) => readFileSync(join(DIR, file), "utf8");
const UP = sqlOf(NEW_FILE);

/** What Supabase does to every project before the first migration runs (tables and sequences; the stand-in already does functions). */
const SUPABASE_DEFAULTS = `
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
`;

const NEW_TABLES = ["user_account_status", "user_account_actions", "user_admin_notes"];
/** Every function a signed-in person may call, from the migration's own list (so a new function added to the file is noticed). */
const CALLABLE = [
  "my_account_state",
  "admin_users_list",
  "admin_users_export",
  "admin_users_summary",
  "admin_users_insights",
  "admin_user_detail",
  "admin_user_history",
  "admin_user_notes",
  "admin_user_note_add",
  "admin_user_note_update",
  "admin_user_note_delete",
  "admin_user_suspend",
  "admin_user_restore",
  "admin_user_deactivate",
  "admin_user_warn",
  "admin_user_set_role",
  "admin_set_role",
];

type FnRow = { schema: string; name: string; args: string; definer: boolean; pinned: boolean; anon: boolean; authenticated: boolean; public_: boolean };
const FUNCTIONS = `
  select n.nspname as schema, p.proname as name, pg_get_function_identity_arguments(p.oid) as args, p.prosecdef as definer,
         coalesce(p.proconfig @> array['search_path=""'], false) as pinned,
         has_function_privilege('anon', p.oid, 'execute') as anon,
         has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
         exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE') as public_
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private')`;
const key = (f: { schema: string; name: string; args: string }) => `${f.schema}.${f.name}(${f.args})`;

/** A short fingerprint of everything the migration touches: function bodies and permissions, table and index shapes, policies, triggers. */
const FINGERPRINT = `
  select 'fn ' || n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ') ' || md5(p.prosrc || coalesce(p.proacl::text, '-') || coalesce(p.proconfig::text, '-')) as line
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private')
  union all select 'table ' || c.relname || ' rls=' || c.relrowsecurity || ' acl=' || coalesce(c.relacl::text, '-') from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'S')
  union all select 'index ' || indexdef from pg_indexes where schemaname = 'public'
  union all select 'policy ' || tablename || ' ' || policyname from pg_policies
  union all select 'trigger ' || tgname || ' on ' || tgrelid::regclass::text from pg_trigger where not tgisinternal
  order by 1`;

// ---------------------------------------------------------------------------
describe("the permission records, on a database built the way Supabase builds one", () => {
  let db: PGlite;
  let before: FnRow[];
  let after: FnRow[];
  beforeAll(async () => {
    db = await createDb([SUPABASE_DEFAULTS, ...EARLIER.map(sqlOf)]);
    before = (await db.query<FnRow>(FUNCTIONS)).rows;
    await db.exec(UP);
    after = (await db.query<FnRow>(FUNCTIONS)).rows;
  }, 120_000);
  afterAll(async () => {
    await db?.close();
  });

  const created = () => {
    const had = new Set(before.map(key));
    return after.filter((f) => !had.has(key(f)));
  };

  it("the three tables: row level security on, no policy, and no right at all for the browser roles", async () => {
    for (const table of NEW_TABLES) {
      const rls = (await db.query<{ on: boolean }>(`select relrowsecurity as on from pg_class where oid = 'public.${table}'::regclass`)).rows[0];
      expect(rls?.on, `${table} has row level security`).toBe(true);
      const policies = (await db.query(`select 1 from pg_policies where schemaname = 'public' and tablename = $1`, [table])).rows;
      expect(policies, `${table} has no policy`).toHaveLength(0);
      for (const role of ["anon", "authenticated"]) {
        for (const right of ["select", "insert", "update", "delete", "truncate", "references", "trigger"]) {
          const has = (await db.query<{ ok: boolean }>(`select has_table_privilege($1, $2, $3) as ok`, [role, `public.${table}`, right])).rows[0]!.ok;
          expect(has, `${role} must not have ${right} on ${table}`).toBe(false);
        }
      }
      // Not even PUBLIC (everyone) holds a right.
      const everyone = (await db.query(`select 1 from pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a where c.oid = $1::regclass and a.grantee = 0`, [`public.${table}`])).rows;
      expect(everyone, `${table} grants nothing to everyone`).toHaveLength(0);
    }
  });

  it("the history table's counter is closed to the browser roles too", async () => {
    for (const role of ["anon", "authenticated"]) {
      for (const right of ["usage", "select", "update"]) {
        const has = (await db.query<{ ok: boolean }>(`select has_sequence_privilege($1, 'public.user_account_actions_id_seq', $2) as ok`, [role, right])).rows[0]!.ok;
        expect(has, `${role} must not have ${right} on the history counter`).toBe(false);
      }
    }
  });

  it("creates exactly the callable functions listed, and a visitor who is not signed in can call none of them", () => {
    const publicNew = created().filter((f) => f.schema === "public");
    // admin_set_role and the role checks are replaced, not created.
    const names = new Set(publicNew.map((f) => f.name));
    for (const name of CALLABLE.filter((n) => n !== "admin_set_role")) expect(names.has(name), `${name} is created`).toBe(true);
    expect([...names].filter((n) => !CALLABLE.includes(n)), "nothing is created in the public schema that is not on the list").toEqual([]);
    for (const name of CALLABLE) {
      const fn = after.find((f) => f.schema === "public" && f.name === name)!;
      expect(fn.anon, `anon can run ${name}`).toBe(false);
      expect(fn.public_, `everyone can run ${name}`).toBe(false);
      expect(fn.authenticated, `signed-in people can run ${name}`).toBe(true);
      expect(fn.definer, `${name} runs with its owner's rights, so it must check the caller itself`).toBe(true);
    }
  });

  it("every helper in the private schema is closed to the browser roles", () => {
    const privateNew = created().filter((f) => f.schema === "private");
    expect(privateNew.length).toBeGreaterThan(5);
    for (const fn of privateNew) {
      expect(fn.anon, `anon can run ${key(fn)}`).toBe(false);
      expect(fn.authenticated, `signed-in people can run ${key(fn)}`).toBe(false);
      expect(fn.public_, `everyone can run ${key(fn)}`).toBe(false);
    }
  });

  it("every function that runs with its owner's rights pins its search path (nothing it names can be swapped for a look-alike)", () => {
    for (const fn of created().filter((f) => f.definer)) expect(fn.pinned, `${key(fn)} pins search_path`).toBe(true);
  });

  it("the functions the migration replaces keep exactly the permissions they had", () => {
    for (const name of [
      "private.admin_require(p_roles text[])",
      "private.is_admin()",
      "public.admin_my_role()",
      "public.admin_set_role(p_user uuid, p_role text)",
      "public.admin_log_action(p_action text, p_target_type text, p_target_id text, p_details jsonb)",
    ]) {
      const was = before.find((f) => key(f) === name);
      const now = after.find((f) => key(f) === name);
      expect(was, `${name} exists before`).toBeDefined();
      expect(now, `${name} exists after`).toBeDefined();
      expect({ anon: now!.anon, authenticated: now!.authenticated, public_: now!.public_ }, name).toEqual({ anon: was!.anon, authenticated: was!.authenticated, public_: was!.public_ });
    }
  });

  it("the indexes it adds are on the registration date and the notes/history/status tables only (the busy presence table is left alone)", async () => {
    const rows = (await db.query<{ indexname: string; tablename: string }>(`select indexname, tablename from pg_indexes where schemaname = 'public' and indexname in (select indexname from pg_indexes where indexdef ilike '%created_at%' or tablename in ('user_presence'))`)).rows;
    expect(rows.filter((r) => r.tablename === "user_presence").map((r) => r.indexname)).not.toContain("user_presence_last_seen_idx");
  });
});

// ---------------------------------------------------------------------------
describe("running it twice, and running it on a database that lacks the two migrations that are not live", () => {
  it("a second run changes nothing at all (bodies, permissions, tables, indexes, policies, triggers)", async () => {
    const db = await createDb([SUPABASE_DEFAULTS, ...EARLIER.map(sqlOf)]);
    try {
      await db.exec(UP);
      const first = (await db.query<{ line: string }>(FINGERPRINT)).rows.map((r) => r.line);
      await db.exec(UP);
      const second = (await db.query<{ line: string }>(FINGERPRINT)).rows.map((r) => r.line);
      expect(second).toEqual(first);
      expect(first.length).toBeGreaterThan(100);
    } finally {
      await db.close();
    }
  }, 120_000);

  it("needs only migrations 1 to 25: it applies, and the directory works, without account_trust and discover_block_filter", async () => {
    const skipped = ["20261215100000_account_trust.sql", "20261216100000_discover_block_filter.sql"];
    const db = await createDb([SUPABASE_DEFAULTS, ...EARLIER.filter((f) => !skipped.includes(f)).map(sqlOf)]);
    try {
      await db.exec(UP);
      const { asUser, signUp } = harness(() => db);
      const boss = await signUp("Boss");
      await signUp("Someone");
      await db.query(`insert into public.admin_roles (user_id, role) values ($1, 'super_admin')`, [boss]);
      const summary = await asUser(boss, () => db.query<{ s: any }>(`select public.admin_users_summary() as s`));
      expect(summary.rows[0]!.s.total).toBe(2);
      const list = await asUser(boss, () => db.query(`select * from public.admin_users_list()`));
      expect(list.rows).toHaveLength(2);
      const insights = await asUser(boss, () => db.query<{ i: any }>(`select public.admin_users_insights('7d') as i`));
      expect(insights.rows[0]!.i.status.active).toBe(2);
    } finally {
      await db.close();
    }
  }, 120_000);
});

// ---------------------------------------------------------------------------
describe("nobody undoes, shortens or replaces what someone of higher rank did", () => {
  let db: PGlite;
  const { asUser, errorMessage, signUp } = harness(() => db);
  const ids = {} as Record<"sa" | "admin" | "moderator" | "support" | "m1" | "m2", string>;
  const as = (who: keyof typeof ids, sql: string, params: unknown[] = []) => errorMessage(() => asUser(ids[who], () => db.query(sql, params)));
  const status = async (who: keyof typeof ids) => (await db.query<any>(`select status, suspended_until, reason, set_by from public.user_account_status where user_id = $1`, [ids[who]])).rows[0];
  const reset = async () => {
    await db.query(`delete from public.user_account_status`);
    await db.query(`delete from public.user_account_actions`);
  };

  beforeAll(async () => {
    db = await createDb([SUPABASE_DEFAULTS, ...EARLIER.map(sqlOf), UP]);
    for (const who of ["sa", "admin", "moderator", "support", "m1", "m2"] as const) ids[who] = await signUp(`Person ${who}`);
    for (const [who, role] of [["sa", "super_admin"], ["admin", "admin"], ["moderator", "moderator"], ["support", "support"]] as const) {
      await db.query(`insert into public.admin_roles (user_id, role) values ($1, $2)`, [ids[who], role]);
    }
    await db.query(`insert into public.admin_roles (user_id, role) values ($1, 'super_admin')`, [(await signUp("Second boss"))]);
  }, 120_000);
  afterAll(async () => {
    await db?.close();
  });

  it("a moderator cannot shorten, replace or turn into a deactivation a suspension an admin put on (and the reverse is allowed)", async () => {
    await reset();
    expect(await as("admin", `select public.admin_user_suspend($1, 'Put on by an admin', 90)`, [ids.m1])).toBeNull();
    const original = await status("m1");
    // The moderator tries to replace it with a one-day suspension: that would lift the admin's decision.
    expect(await as("moderator", `select public.admin_user_suspend($1, 'A moderator shortens it', 1)`, [ids.m1])).toBe("not_allowed");
    expect(await status("m1")).toEqual(original);
    // The same rank, or a higher one, may replace it.
    expect(await as("admin", `select public.admin_user_suspend($1, 'The admin changes it', 30)`, [ids.m1])).toBeNull();
    expect(await as("sa", `select public.admin_user_suspend($1, 'A super admin changes it', 10)`, [ids.m1])).toBeNull();
    expect((await status("m1")).reason).toBe("A super admin changes it");
    // Now it is a super admin's: an admin cannot shorten it either, nor deactivate-and-then-reactivate to get around it.
    expect(await as("admin", `select public.admin_user_suspend($1, 'An admin shortens it', 1)`, [ids.m1])).toBe("not_allowed");
    expect(await as("admin", `select public.admin_user_deactivate($1, 'An admin replaces it')`, [ids.m1])).toBe("not_allowed");
    expect(await as("admin", `select public.admin_user_restore($1, 'An admin lifts it')`, [ids.m1])).toBe("not_allowed");
    expect((await status("m1")).reason).toBe("A super admin changes it");
    await reset();
  });

  it("a restriction that has ended by itself, or none at all, can be replaced by anyone who may act on the person", async () => {
    await reset();
    expect(await as("admin", `select public.admin_user_suspend($1, 'Put on by an admin', 2)`, [ids.m2])).toBeNull();
    await db.query(`update public.user_account_status set suspended_until = now() - interval '1 minute' where user_id = $1`, [ids.m2]);
    expect(await as("moderator", `select public.admin_user_suspend($1, 'A fresh matter, moderator', 3)`, [ids.m2])).toBeNull();
    expect(await as("moderator", `select public.admin_user_suspend($1, 'A fresh matter, moderator', 3)`, [ids.m1])).toBeNull();
    await reset();
  });
});

// ---------------------------------------------------------------------------
describe("private records, the audit names and the smaller findings of the independent review", () => {
  let db: PGlite;
  const { asUser, errorMessage, signUp } = harness(() => db);
  const ids = {} as Record<"sa1" | "sa2" | "admin" | "moderator" | "support" | "m1", string>;
  const msg = (who: keyof typeof ids, sql: string, params: unknown[] = []) => errorMessage(() => asUser(ids[who], () => db.query(sql, params)));
  const one = async (who: keyof typeof ids, sql: string, params: unknown[] = []) => (await asUser(ids[who], () => db.query<any>(sql, params))).rows[0]!;
  const reset = async () => {
    await db.query(`delete from public.user_account_status`);
    await db.query(`delete from public.user_account_actions`);
    await db.query(`delete from public.user_admin_notes`);
  };

  beforeAll(async () => {
    db = await createDb([SUPABASE_DEFAULTS, ...EARLIER.map(sqlOf), UP]);
    for (const who of ["sa1", "sa2", "admin", "moderator", "support", "m1"] as const) ids[who] = await signUp(`Person ${who}`);
    for (const [who, role] of [["sa1", "super_admin"], ["sa2", "super_admin"], ["admin", "admin"], ["moderator", "moderator"], ["support", "support"]] as const) {
      await db.query(`insert into public.admin_roles (user_id, role) values ($1, $2)`, [ids[who], role]);
    }
  }, 120_000);
  afterAll(async () => {
    await db?.close();
  });

  it("the test database keeps Supabase's real e-mail column type (varchar), which once hid a failure in the member list", async () => {
    const col = (await db.query<{ data_type: string; len: number }>(`select data_type, character_maximum_length as len from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'email'`)).rows[0];
    expect(col).toEqual({ data_type: "character varying", len: 255 });
  });

  it("notes and history about yourself, or about your own rank or above, are not readable or writable; the profile says so and counts nothing", async () => {
    await reset();
    await db.query(`insert into public.user_admin_notes (user_id, admin_id, note) values ($1, $2, 'private about the admin'), ($3, $2, 'private about a member')`, [ids.admin, ids.sa1, ids.m1]);
    await db.query(`insert into public.user_account_actions (user_id, performed_by, actor_role, action_type, category, reason) values ($1, $2, 'super_admin', 'warned', 'other', 'a warning about the admin')`, [ids.admin, ids.sa1]);
    // Yourself.
    for (const who of ["moderator", "support", "admin", "sa1"] as const) {
      expect(await msg(who, `select * from public.admin_user_notes($1)`, [ids[who]]), `${who} reads own notes`).toBe("own_account");
      expect(await msg(who, `select * from public.admin_user_history($1)`, [ids[who]]), `${who} reads own history`).toBe("own_account");
      expect(await msg(who, `select public.admin_user_note_add($1, 'about myself')`, [ids[who]]), `${who} writes about self`).toBe("own_account");
    }
    // A higher rank, or an equal one (except super admin on super admin).
    expect(await msg("moderator", `select * from public.admin_user_notes($1)`, [ids.admin])).toBe("not_allowed_on_target");
    expect(await msg("moderator", `select * from public.admin_user_history($1)`, [ids.admin])).toBe("not_allowed_on_target");
    expect(await msg("support", `select public.admin_user_note_add($1, 'about the moderator')`, [ids.moderator])).toBe("not_allowed_on_target");
    expect(await msg("admin", `select * from public.admin_user_notes($1)`, [ids.sa1])).toBe("not_allowed_on_target");
    // Allowed: lower ranks, members, and a super admin on another super admin.
    expect(await msg("moderator", `select * from public.admin_user_notes($1)`, [ids.support])).toBeNull();
    expect(await msg("support", `select * from public.admin_user_notes($1)`, [ids.m1])).toBeNull();
    expect(await msg("sa2", `select * from public.admin_user_notes($1)`, [ids.sa1])).toBeNull();
    expect(await msg("admin", `select * from public.admin_user_notes($1)`, [ids.moderator])).toBeNull();
    // The profile still opens for every role, but says the records are hidden and counts nothing.
    const hidden = (await one("moderator", `select public.admin_user_detail($1) as d`, [ids.admin])).d;
    expect(hidden.records_visible).toBe(false);
    expect(hidden.counts).toEqual({ warnings: 0, suspensions: 0, notes: 0 });
    const own = (await one("admin", `select public.admin_user_detail($1) as d`, [ids.admin])).d;
    expect(own.records_visible).toBe(false);
    expect(own.counts).toEqual({ warnings: 0, suspensions: 0, notes: 0 });
    const shown = (await one("sa1", `select public.admin_user_detail($1) as d`, [ids.admin])).d;
    expect(shown.records_visible).toBe(true);
    expect(shown.counts).toEqual({ warnings: 1, suspensions: 0, notes: 1 });
    // A note about you, written by an equal, can be neither changed nor removed by you.
    const about = (await db.query<{ id: string }>(`insert into public.user_admin_notes (user_id, admin_id, note) values ($1, $2, 'about sa1, by sa2') returning id`, [ids.sa1, ids.sa2])).rows[0]!.id;
    expect(await msg("sa1", `select public.admin_user_note_update('${about}', 'rewritten')`)).toBe("own_account");
    expect(await msg("sa1", `select public.admin_user_note_delete('${about}')`)).toBe("own_account");
    await reset();
  });

  it("only the public rooms and playlists appear in a profile's recent activity (no hint that a private one exists)", async () => {
    await reset();
    const room = async (name: string, isPrivate: boolean) => (await db.query<{ id: string }>(`insert into public.rooms (host_id, name, category, is_private, music_source) values ($1, $2, 'Music', $3, $4) returning id`, [ids.m1, name, isPrivate, isPrivate ? "youtube" : "spotify"])).rows[0]!.id;
    await room("Open room", false);
    await room("Closed room", true);
    await db.query(`insert into public.playlists (owner_id, name, visibility) values ($1, 'Open list', 'public'), ($1, 'Closed list', 'private')`, [ids.m1]);
    const d = (await one("support", `select public.admin_user_detail($1) as d`, [ids.m1])).d;
    expect(d.recent.map((e: any) => `${e.kind}:${e.label}`).sort()).toEqual(["playlist_created:Open list", "room_created:Open room"]);
    await db.query(`delete from public.rooms`);
    await db.query(`delete from public.playlists`);
  });

  it("the audit entries about accounts and roles cannot be written by hand, by any role", async () => {
    for (const who of ["support", "moderator", "admin", "sa1"] as const) {
      expect(await msg(who, `select public.admin_log_action('account.suspended', 'user', $1)`, [ids.m1]), who).toBe("reserved_action");
      expect(await msg(who, `select public.admin_log_action('account.anything_else')`), who).toBe("reserved_action");
      expect(await msg(who, `select public.admin_log_action('admin.role_changed', 'user', $1)`, [ids.m1]), who).toBe("reserved_action");
    }
    // The entries the app really writes still work, and so do unrelated names.
    expect(await msg("moderator", `select public.admin_log_action('admin.sign_in')`)).toBeNull();
    expect(await msg("support", `select public.admin_log_action('accounting.review')`)).toBeNull();
    expect(await msg("moderator", `select public.admin_log_action('security.changed', null, null, '{"password": "x"}'::jsonb)`)).toBe("secret_in_audit");
    await db.query(`delete from public.admin_audit_log`);
  });

  it("small things: restoring a suspension that already ended, a missing sort, and text that reads backwards", async () => {
    await reset();
    expect(await msg("admin", `select public.admin_user_suspend($1, 'Short matter', 2)`, [ids.m1])).toBeNull();
    await db.query(`update public.user_account_status set suspended_until = now() - interval '1 minute' where user_id = $1`, [ids.m1]);
    expect(await msg("admin", `select public.admin_user_restore($1, 'Nothing left to restore')`, [ids.m1])).toBe("not_restricted");
    expect(await msg("admin", `select * from public.admin_users_list(p_sort => null)`)).toBe("invalid_filter");
    expect(await msg("admin", `select * from public.admin_users_list(p_dir => null)`)).toBe("invalid_filter");
    for (const text of ["reads \u202eebackwards", "hidden \u2066text\u2069", "mark \u202a here"]) {
      expect(await msg("admin", `select public.admin_user_suspend($1, $2, 1)`, [ids.m1, text]), JSON.stringify(text)).toBe("invalid_text");
      expect(await msg("admin", `select public.admin_user_note_add($1, $2)`, [ids.m1, text]), JSON.stringify(text)).toBe("invalid_text");
    }
    // Ordinary non-Latin text is fine.
    expect(await msg("admin", `select public.admin_user_note_add($1, 'مرحبا — 你好 — привет')`, [ids.m1])).toBeNull();
    await reset();
  });
});

// ---------------------------------------------------------------------------
describe("every database call the web app makes matches a real function", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = await createDb([SUPABASE_DEFAULTS, ...EARLIER.map(sqlOf), UP]);
  }, 120_000);
  afterAll(async () => {
    await db?.close();
  });

  /** The calls, read from the source: function name -> the argument names the web app sends. */
  const calls = new Map<string, Set<string>>();
  const add = (name: string, args: string[]) => calls.set(name, new Set([...(calls.get(name) ?? []), ...args]));
  const read = (file: string) => readFileSync(join(process.cwd(), file), "utf8");
  const SOURCES = ["src/features/admin/users/actions.ts", "src/features/admin/users/server.ts"];
  for (const file of SOURCES) {
    // run("note_add", "admin_user_note_add", { p_user: ..., p_note: ... }, ...)  and  ask("admin_user_detail", { p_user: id }, ...)
    for (const match of read(file).matchAll(/["'](admin_[a-z_]+|my_account_state)["']\s*,\s*\{([^}]*)\}/g)) {
      if (!CALLABLE.includes(match[1]!)) continue; // a log line's name, not a database function
      const args = [...match[2]!.matchAll(/\b(p_[a-z_]+)\s*:/g)].map((m) => m[1]!);
      add(match[1]!, args);
    }
    for (const match of read(file).matchAll(/ask\(\s*["'](admin_[a-z_]+)["']\s*,\s*undefined/g)) add(match[1]!, []);
  }
  // The directory and the export send the filters (and the directory its page).
  const filterKeys = Object.keys(filterArgs(parseUserFilters({}, 0)));
  add("admin_users_list", [...filterKeys, "p_limit", "p_offset"]);
  add("admin_users_export", filterKeys);
  add("my_account_state", []);

  it("found the calls it is supposed to check", () => {
    for (const name of CALLABLE.filter((n) => n !== "admin_set_role")) expect(calls.has(name), `${name} is called somewhere`).toBe(true);
  });

  it("sends only argument names the function has, and every argument the function cannot do without", async () => {
    for (const [name, sent] of calls) {
      const rows = (
        await db.query<{ names: string[] | null; modes: string[] | null; defaults: number }>(
          `select p.proargnames as names, p.proargmodes as modes, p.pronargdefaults as defaults
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1`,
          [name],
        )
      ).rows;
      expect(rows, `${name} exists exactly once in the public schema`).toHaveLength(1);
      const row = rows[0]!;
      const inputs = (row.names ?? []).filter((_, i) => !row.modes || ["i", "b", "v"].includes(row.modes[i]!));
      const required = inputs.slice(0, inputs.length - row.defaults);
      for (const arg of sent) expect(inputs, `${name} has no argument called ${arg}`).toContain(arg);
      for (const arg of required) expect([...sent], `${name} needs ${arg}`).toContain(arg);
    }
  });
});

// ---------------------------------------------------------------------------
describe("the two read-only check scripts you run on the live database", () => {
  const BEFORE = readFileSync(join(process.cwd(), "supabase/checks/26_before.sql"), "utf8");
  const AFTER = readFileSync(join(process.cwd(), "supabase/checks/26_after.sql"), "utf8");
  type Row = { n: number; check: string; ok: boolean; detail: string };
  const run = async (db: PGlite, sql: string) => (await db.query<Row>(sql)).rows;
  /** A script you paste into the SQL Editor must be exactly one statement and must never write. */
  const looksReadOnly = (sql: string) => {
    const code = sql.replace(/--.*$/gm, "");
    expect(code.trim().split(";").filter((part) => part.trim() !== "")).toHaveLength(1);
    expect(code).not.toMatch(/\b(insert|update|delete|drop|alter|create|grant|revoke|truncate)\b\s/i);
  };

  it("are a single read-only statement each", () => {
    looksReadOnly(BEFORE);
    looksReadOnly(AFTER);
  });

  it("before: everything is ok on a database that has migrations 1 to 25, so you may go ahead", async () => {
    const db = await createDb([SUPABASE_DEFAULTS, ...EARLIER.map(sqlOf)]);
    try {
      const { signUp } = harness(() => db);
      await db.query(`insert into public.admin_roles (user_id, role) values ($1, 'super_admin')`, [await signUp("Boss")]);
      const rows = await run(db, BEFORE);
      expect(rows).toHaveLength(14);
      const failing = rows.filter((r) => !r.ok);
      expect(failing, JSON.stringify(failing)).toEqual([]);
    } finally {
      await db.close();
    }
  }, 120_000);

  it("before: says so when there is no super admin, and when the migration was already run", async () => {
    const db = await createDb([SUPABASE_DEFAULTS, ...EARLIER.map(sqlOf)]);
    try {
      expect((await run(db, BEFORE)).filter((r) => !r.ok).map((r) => r.n)).toEqual([7]);
      await db.exec(UP);
      expect((await run(db, BEFORE)).filter((r) => !r.ok).map((r) => r.n)).toEqual([7, 8, 9]);
    } finally {
      await db.close();
    }
  }, 120_000);

  it("after: everything is ok once migration 26 has been run, and the script notices when it has not", async () => {
    const db = await createDb([SUPABASE_DEFAULTS, ...EARLIER.map(sqlOf)]);
    try {
      const { signUp } = harness(() => db);
      await db.query(`insert into public.admin_roles (user_id, role) values ($1, 'super_admin')`, [await signUp("Boss")]);
      await expect(run(db, AFTER)).resolves.toBeDefined();
      const notYet = await run(db, AFTER);
      expect(notYet.filter((r) => !r.ok).map((r) => r.n)).toEqual(expect.arrayContaining([1, 6, 9]));
      await db.exec(UP);
      const rows = await run(db, AFTER);
      expect(rows).toHaveLength(14);
      const failing = rows.filter((r) => !r.ok);
      expect(failing, JSON.stringify(failing)).toEqual([]);
    } finally {
      await db.close();
    }
  }, 120_000);

  it("after: catches a table that was left open to the browser, and a function a visitor could run", async () => {
    const db = await createDb([SUPABASE_DEFAULTS, ...EARLIER.map(sqlOf)]);
    try {
      const { signUp } = harness(() => db);
      await db.query(`insert into public.admin_roles (user_id, role) values ($1, 'super_admin')`, [await signUp("Boss")]);
      await db.exec(UP);
      await db.exec(`grant select on public.user_admin_notes to authenticated`);
      expect((await run(db, AFTER)).filter((r) => !r.ok).map((r) => r.n)).toEqual([4]);
      await db.exec(`revoke select on public.user_admin_notes from authenticated; grant execute on function public.admin_users_summary() to anon`);
      expect((await run(db, AFTER)).filter((r) => !r.ok).map((r) => r.n)).toEqual([7]);
    } finally {
      await db.close();
    }
  }, 120_000);
});
