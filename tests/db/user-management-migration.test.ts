/* eslint-disable @typescript-eslint/no-explicit-any -- the database's JSON answers are read field by field in these checks */
/**
 * Migration 26 (20261223100000_user_management.sql): the user directory, the account actions, notes, warnings and role
 * changes. Run against the real schema (every earlier migration) in an embedded Postgres. What it proves: the SQL is valid,
 * every number equals the rows it was counted from, each role can do exactly what the permission table says and no more,
 * the rank rules and the last-super-admin rule hold, nothing here is readable from a browser, and every action leaves a
 * history row and an audit entry. What it does not prove: the live Supabase project, or that the web app obeys a suspension
 * (that has its own tests).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { ADMIN_ROLES, FUNCTION_ROLES, type AdminRole } from "@/features/admin/roles";
import { mayActOn, roleChangeProblem } from "@/features/admin/users/permissions";

import { createDb, harness } from "./harness";

const DIR = join(process.cwd(), "supabase/migrations");
const NEW_FILE = "20261223100000_user_management.sql";
const EARLIER = readdirSync(DIR).filter((file) => file.endsWith(".sql") && file < NEW_FILE).sort();
const UP = readFileSync(join(DIR, NEW_FILE), "utf8");

let db: PGlite;
const { asUser, asAnon, errorCode, errorMessage, signUp } = harness(() => db);

type Who = "sa1" | "sa2" | "admin" | "moderator" | "content_manager" | "support" | "m1" | "m2" | "m3" | "m4";
const id = {} as Record<Who, string>;
const STAFF: Record<string, AdminRole> = { sa1: "super_admin", sa2: "super_admin", admin: "admin", moderator: "moderator", content_manager: "content_manager", support: "support" };
const ROLE_ACTOR: Record<AdminRole, Who> = { super_admin: "sa1", admin: "admin", moderator: "moderator", content_manager: "content_manager", support: "support" };

const q = <T = any>(user: string, sql: string, params: unknown[] = []) => asUser(user, () => db.query<T>(sql, params));
const msg = (user: string, sql: string, params: unknown[] = []) => errorMessage(() => asUser(user, () => db.query(sql, params)));
const one = async <T = any>(user: string, sql: string, params: unknown[] = []) => (await q<T>(user, sql, params)).rows[0]!;
const owner = <T = any>(sql: string, params: unknown[] = []) => db.query<T>(sql, params);
const audit = async (action?: string) =>
  (await owner<{ actor_id: string; actor_role: string; action: string; target_id: string | null; details: any }>(`select actor_id, actor_role, action, target_id, details from public.admin_audit_log ${action ? "where action = $1" : ""} order by id`, action ? [action] : [])).rows;

async function reset() {
  await owner(`delete from public.user_account_status`);
  await owner(`delete from public.user_account_actions`);
  await owner(`delete from public.user_admin_notes`);
  await owner(`delete from public.admin_audit_log`);
  await owner(`delete from public.admin_roles where user_id = any ($1::uuid[])`, [[id.m1, id.m2, id.m3, id.m4]]);
}

/** Every test starts from the same people, roles and (empty) history, whatever the one before did. */
async function baseline() {
  await reset();
  await owner(`delete from public.admin_roles`);
  for (const [who, role] of Object.entries(STAFF)) await owner(`insert into public.admin_roles (user_id, role) values ($1, $2)`, [id[who as Who], role]);
  await owner(`delete from public.user_presence`);
  await owner(`update auth.users set last_sign_in_at = null`);
}
beforeEach(async () => {
  if (db) await baseline();
});

beforeAll(async () => {
  db = await createDb(EARLIER.map((file) => readFileSync(join(DIR, file), "utf8")));
  await db.exec(UP);
  await db.exec(UP); // safe to run twice
  for (const who of ["sa1", "sa2", "admin", "moderator", "content_manager", "support", "m1", "m2", "m3", "m4"] as Who[]) id[who] = await signUp(`Person ${who}`);
  for (const [who, role] of Object.entries(STAFF)) await owner(`insert into public.admin_roles (user_id, role) values ($1, $2)`, [id[who as Who], role]);
  // Known registration dates and e-mail addresses.
  const days = { sa1: 200, sa2: 190, admin: 180, moderator: 170, content_manager: 160, support: 150, m1: 40, m2: 10, m3: 2, m4: 0 } as const;
  for (const [who, d] of Object.entries(days)) await owner(`update public.profiles set created_at = now() - ($2 || ' days')::interval where id = $1`, [id[who as Who], String(d)]);
  await owner(`update auth.users set email = 'alice.rivera@example.com' where id = $1`, [id.m1]);
  await owner(`update auth.users set email = 'bob_smith@example.com', email_confirmed_at = null where id = $1`, [id.m2]);
  await owner(`update auth.users set email = null, email_confirmed_at = null where id = $1`, [id.m4]);
  await owner(`update public.profiles set display_name = 'Zed Zebra' where id = $1`, [id.m3]);
  await owner(`update public.profiles set display_name = 'Aaron Ant', username = 'zz_ant' where id = $1`, [id.m2]);
  await owner(`update public.profiles set display_name = 'Alice Rivera', bio = 'Loves jazz' where id = $1`, [id.m1]);
}, 120_000);
afterAll(async () => {
  await db?.close();
});

// ---------------------------------------------------------------------------
describe("nothing here can be reached from a browser", () => {
  it("a signed-in person, a visitor and even an administrator cannot read or write the three tables", async () => {
    for (const table of ["user_account_status", "user_account_actions", "user_admin_notes"]) {
      for (const who of ["m1", "admin", "sa1"] as Who[]) {
        expect(await errorCode(() => asUser(id[who], () => db.query(`select * from public.${table}`))), `${who} reading ${table}`).toBe("42501");
        expect(await errorCode(() => asUser(id[who], () => db.query(`delete from public.${table}`))), `${who} deleting from ${table}`).toBe("42501");
      }
      await expect(asAnon(() => db.query(`select * from public.${table}`))).rejects.toThrow();
    }
    expect(await errorCode(() => asUser(id.admin, () => db.query(`insert into public.user_account_status (user_id, status, suspended_until, reason) values ($1, 'suspended', now() + interval '1 day', 'forged')`, [id.m1])))).toBe("42501");
    expect(await errorCode(() => asUser(id.m1, () => db.query(`insert into public.user_admin_notes (user_id, note) values ($1, 'self-written')`, [id.m1])))).toBe("42501");
  });

  it("the private helpers cannot be called from a browser either", async () => {
    for (const sql of ["select private.account_state(gen_random_uuid())", "select private.is_restricted(gen_random_uuid())", "select private.write_audit(null, 'x', 'account.fake', null, '{}')", "select private.may_act_on(null, 'admin', null)"]) {
      expect(await errorCode(() => asUser(id.sa1, () => db.query(sql))), sql).toBe("42501");
    }
  });
});

// ---------------------------------------------------------------------------
describe("who may call what (the permission table, function by function)", () => {
  const CALLS: Record<string, { sql: () => string; prepare?: () => Promise<unknown> }> = {
    admin_users_list: { sql: () => "select * from public.admin_users_list()" },
    admin_users_summary: { sql: () => "select public.admin_users_summary()" },
    admin_users_insights: { sql: () => "select public.admin_users_insights('7d')" },
    admin_user_detail: { sql: () => `select public.admin_user_detail('${id.m1}')` },
    admin_user_history: { sql: () => `select * from public.admin_user_history('${id.m1}')` },
    admin_user_notes: { sql: () => `select * from public.admin_user_notes('${id.m1}')` },
    admin_user_note_add: { sql: () => `select public.admin_user_note_add('${id.m1}', 'matrix note')` },
    admin_users_export: { sql: () => "select * from public.admin_users_export()" },
    admin_user_suspend: { sql: () => `select public.admin_user_suspend('${id.m2}', 'matrix reason', 1)` },
    admin_user_restore: {
      sql: () => `select public.admin_user_restore('${id.m2}', 'matrix restore')`,
      prepare: () => owner(`insert into public.user_account_status (user_id, status, suspended_until, reason) values ($1, 'suspended', now() + interval '2 days', 'prepared')`, [id.m2]),
    },
    admin_user_warn: { sql: () => `select public.admin_user_warn('${id.m2}', 'spam', 'matrix warning')` },
    admin_user_deactivate: { sql: () => `select public.admin_user_deactivate('${id.m2}', 'matrix reason')` },
    admin_user_set_role: { sql: () => `select public.admin_user_set_role('${id.m2}', 'support', 'matrix reason')` },
    admin_set_role: { sql: () => `select public.admin_set_role('${id.m2}', 'support')` },
  };

  it("lists every function the web app's permission table names, and nothing else is missing", () => {
    const names = Object.keys(FUNCTION_ROLES).filter((name) => /^admin_(users?_|users_|set_role)/.test(name) && name !== "admin_recent_registrations");
    expect(Object.keys(CALLS).sort()).toEqual([...names].filter((name) => name !== "admin_user_note_update" && name !== "admin_user_note_delete").sort());
  });

  it("matches the table for every role, an ordinary member and a visitor", async () => {
    for (const [name, call] of Object.entries(CALLS)) {
      const allowed = FUNCTION_ROLES[name as keyof typeof FUNCTION_ROLES];
      for (const role of ADMIN_ROLES) {
        await reset();
        await call.prepare?.();
        const message = await msg(id[ROLE_ACTOR[role]], call.sql());
        expect(message === "not_allowed", `${role} calling ${name} (${message})`).toBe(!allowed.includes(role));
      }
      await reset();
      await call.prepare?.();
      expect(await msg(id.m3, call.sql().replace(id.m1, id.m3)), `a member calling ${name}`).toBe("not_allowed");
      await expect(asAnon(() => db.query(call.sql())), `signed out calling ${name}`).rejects.toThrow();
    }
    await reset();
  });

  it("a note's rules: only its author changes its words; the author, a super admin, or an admin over someone of lower rank removes it", async () => {
    await reset();
    const noteId = (await one<{ n: string }>(id.moderator, `select public.admin_user_note_add($1, 'moderator wrote this') as n`, [id.m1])).n;
    expect(await msg(id.support, `select public.admin_user_note_update('${noteId}', 'support edits')`)).toBe("not_allowed");
    expect(await msg(id.support, `select public.admin_user_note_delete('${noteId}')`)).toBe("not_allowed");
    expect(await msg(id.content_manager, `select public.admin_user_note_update('${noteId}', 'x')`)).toBe("not_allowed");
    expect(await msg(id.moderator, `select public.admin_user_note_update('${noteId}', 'moderator edits own')`)).toBeNull();
    // Nobody puts new words under someone else's name, not even a super admin.
    expect(await msg(id.admin, `select public.admin_user_note_update('${noteId}', 'admin edits')`)).toBe("not_allowed");
    expect(await msg(id.sa1, `select public.admin_user_note_update('${noteId}', 'super admin edits')`)).toBe("not_allowed");
    expect((await one<{ note: string }>(id.sa1, `select * from public.admin_user_notes($1)`, [id.m1])).note).toBe("moderator edits own");
    // Removing: an admin may remove a moderator's note.
    expect(await msg(id.admin, `select public.admin_user_note_delete('${noteId}')`)).toBeNull();
    expect(await msg(id.admin, `select public.admin_user_note_delete('${noteId}')`)).toBe("not_found");
    // ... but a moderator cannot remove an admin's, and an admin cannot remove a super admin's; a super admin removes any.
    const byAdmin = (await one<{ n: string }>(id.admin, `select public.admin_user_note_add($1, 'admin wrote this') as n`, [id.m1])).n;
    expect(await msg(id.moderator, `select public.admin_user_note_delete('${byAdmin}')`)).toBe("not_allowed");
    const bySuper = (await one<{ n: string }>(id.sa1, `select public.admin_user_note_add($1, 'super admin wrote this') as n`, [id.m1])).n;
    expect(await msg(id.admin, `select public.admin_user_note_delete('${bySuper}')`)).toBe("not_allowed");
    expect(await msg(id.sa2, `select public.admin_user_note_delete('${byAdmin}')`)).toBeNull();
    expect(await msg(id.sa2, `select public.admin_user_note_delete('${bySuper}')`)).toBeNull();
    expect((await audit("account.note_deleted")).length).toBe(3);
    await reset();
  });
});

// ---------------------------------------------------------------------------
describe("the directory", () => {
  const list = async (user: Who, args: Record<string, unknown> = {}) => {
    const names = Object.keys(args);
    const sql = `select * from public.admin_users_list(${names.map((n, i) => `${n} => $${i + 1}`).join(", ")})`;
    return (await q<any>(id[user], sql, names.map((n) => args[n]))).rows;
  };

  it("lists everyone, newest first by default, with the total on every row", async () => {
    const rows = await list("sa1");
    expect(rows).toHaveLength(10);
    expect(rows[0].user_id).toBe(id.m4);
    expect(rows.every((r: any) => Number(r.total_count) === 10)).toBe(true);
    expect(rows.find((r: any) => r.user_id === id.sa1)).toMatchObject({ role: "super_admin", status: "active" });
    expect(rows.find((r: any) => r.user_id === id.m3)).toMatchObject({ role: null, display_name: "Zed Zebra" });
  });

  it("searches by name, username and e-mail, and a typed % or _ is a letter, not a wildcard", async () => {
    expect((await list("sa1", { p_search: "zebra" })).map((r: any) => r.user_id)).toEqual([id.m3]);
    expect((await list("sa1", { p_search: "ZZ_ANT" })).map((r: any) => r.user_id)).toEqual([id.m2]);
    expect((await list("sa1", { p_search: "rivera@example" })).map((r: any) => r.user_id)).toEqual([id.m1]);
    expect(await list("sa1", { p_search: "%" })).toEqual([]);
    expect(await list("sa1", { p_search: "per_on" })).toEqual([]); // an underscore is not "any one letter"
    expect(await list("sa1", { p_search: "pers%m1" })).toEqual([]); // a percent sign is not "anything"
    expect((await list("sa1", { p_search: "person_m1" })).map((r: any) => r.user_id)).toEqual([id.m1]);
    expect(await list("sa1", { p_search: "a\\" })).toEqual([]);
    expect(await list("sa1", { p_search: "'; drop table public.profiles; --" })).toEqual([]);
    expect(await msg(id.sa1, `select * from public.admin_users_list(p_search => $1)`, ["x".repeat(101)])).toBe("invalid_filter");
  });

  it("never shows an e-mail address to a moderator, nor lets them find someone by one", async () => {
    const rows = await list("moderator");
    expect(rows).toHaveLength(10);
    expect(rows.every((r: any) => r.email === null)).toBe(true);
    expect(await list("moderator", { p_search: "rivera@example" })).toEqual([]);
    expect(await list("moderator", { p_search: "zebra" })).toHaveLength(1);
    expect((await list("support", { p_search: "rivera@example" })).map((r: any) => r.email)).toEqual(["alice.rivera@example.com"]);
    expect(JSON.stringify(rows)).not.toContain("@example.com");
  });

  it("filters by status, role, verification and registration date", async () => {
    await owner(`insert into public.user_account_status (user_id, status, suspended_until, reason) values ($1, 'suspended', now() + interval '3 days', 'filter test'), ($2, 'deactivated', null, 'filter test')`, [id.m1, id.m3]);
    await owner(`insert into public.user_account_status (user_id, status, suspended_until, reason) values ($1, 'suspended', now() - interval '1 hour', 'ended already')`, [id.m4]);
    expect((await list("sa1", { p_status: "suspended" })).map((r: any) => r.user_id)).toEqual([id.m1]);
    expect((await list("sa1", { p_status: "deactivated" })).map((r: any) => r.user_id)).toEqual([id.m3]);
    // A suspension that has run out counts as active again, by itself.
    expect((await list("sa1", { p_status: "active" })).map((r: any) => r.user_id)).toContain(id.m4);
    expect((await list("sa1", { p_status: "active" })).map((r: any) => r.user_id)).not.toContain(id.m1);
    expect((await list("sa1", { p_role: "member" })).map((r: any) => r.user_id).sort()).toEqual([id.m1, id.m2, id.m3, id.m4].sort());
    expect((await list("sa1", { p_role: "super_admin" })).map((r: any) => r.user_id).sort()).toEqual([id.sa1, id.sa2].sort());
    expect((await list("sa1", { p_role: "support" })).map((r: any) => r.user_id)).toEqual([id.support]);
    expect((await list("sa1", { p_verified: "unverified" })).map((r: any) => r.user_id)).toEqual([id.m2]);
    expect((await list("sa1", { p_verified: "na" })).map((r: any) => r.user_id)).toEqual([id.m4]);
    expect(await list("sa1", { p_verified: "verified" })).toHaveLength(8);
    const iso = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString().slice(0, 10);
    expect((await list("sa1", { p_from: iso(3), p_to: iso(0) })).map((r: any) => r.user_id).sort()).toEqual([id.m3, id.m4].sort());
    expect((await list("sa1", { p_from: iso(45), p_to: iso(35) })).map((r: any) => r.user_id)).toEqual([id.m1]);
    expect(await list("sa1", { p_status: "suspended", p_role: "member", p_from: iso(100) })).toHaveLength(1);
    await owner(`delete from public.user_account_status`);
  });

  it("refuses a filter it does not know", async () => {
    for (const [name, value] of [["p_status", "banned"], ["p_role", "owner"], ["p_verified", "maybe"], ["p_sort", "email"], ["p_dir", "sideways"]] as const) {
      expect(await msg(id.sa1, `select * from public.admin_users_list(${name} => $1)`, [value]), name).toBe("invalid_filter");
    }
  });

  it("sorts by registration, by name, by username and by last activity", async () => {
    const order = async (sort: string, dir: string) => (await list("sa1", { p_sort: sort, p_dir: dir })).map((r: any) => r.user_id);
    expect((await order("registered", "asc"))[0]).toBe(id.sa1);
    expect((await order("registered", "desc"))[0]).toBe(id.m4);
    const names = (await list("sa1", { p_sort: "name", p_dir: "asc" })).map((r: any) => r.display_name.toLowerCase());
    expect(names).toEqual([...names].sort());
    expect((await list("sa1", { p_sort: "name", p_dir: "desc" }))[0].display_name).toBe("Zed Zebra");
    const usernames = (await list("sa1", { p_sort: "username", p_dir: "asc" })).map((r: any) => r.username);
    expect(usernames).toEqual([...usernames].sort());
    await owner(`insert into public.user_presence (user_id, last_seen_at) values ($1, now() - interval '2 hours'), ($2, now() - interval '5 minutes') on conflict (user_id) do update set last_seen_at = excluded.last_seen_at`, [id.m1, id.m3]);
    await owner(`update auth.users set last_sign_in_at = now() - interval '3 days' where id = $1`, [id.m2]);
    const recent = await order("last_active", "desc");
    expect(recent.slice(0, 3)).toEqual([id.m3, id.m1, id.m2]);
    // People never seen come last, whichever way round it goes.
    expect((await order("last_active", "asc")).slice(-1)[0]).not.toBe(id.m3);
    expect((await order("last_active", "desc")).slice(3).length).toBe(7);
    await owner(`delete from public.user_presence`);
    await owner(`update auth.users set last_sign_in_at = null`);
  });

  it("pages: limit and offset, the total is the same on every page, and the limit is capped", async () => {
    const first = await list("sa1", { p_limit: 4, p_offset: 0, p_sort: "registered", p_dir: "asc" });
    const second = await list("sa1", { p_limit: 4, p_offset: 4, p_sort: "registered", p_dir: "asc" });
    const third = await list("sa1", { p_limit: 4, p_offset: 8, p_sort: "registered", p_dir: "asc" });
    expect([first.length, second.length, third.length]).toEqual([4, 4, 2]);
    expect(new Set([...first, ...second, ...third].map((r: any) => r.user_id)).size).toBe(10);
    expect(first.every((r: any) => Number(r.total_count) === 10)).toBe(true);
    expect(await list("sa1", { p_offset: 50 })).toEqual([]);
    expect(await list("sa1", { p_limit: 100000 })).toHaveLength(10);
    expect(await list("sa1", { p_limit: 0 })).toHaveLength(1);
    expect(await list("sa1", { p_offset: -5 })).toHaveLength(10);
  });
});

// ---------------------------------------------------------------------------
describe("the six numbers and the insights", () => {
  it("count what is in the tables", async () => {
    await reset();
    await owner(`insert into public.user_account_status (user_id, status, suspended_until, reason) values ($1, 'suspended', now() + interval '1 day', 'numbers test'), ($2, 'deactivated', null, 'numbers test'), ($3, 'suspended', now() - interval '1 day', 'over and done')`, [id.m1, id.m2, id.m3]);
    await owner(`insert into public.user_presence (user_id, last_seen_at) values ($1, now()), ($2, now() - interval '60 days') on conflict (user_id) do update set last_seen_at = excluded.last_seen_at`, [id.sa1, id.admin]);
    await owner(`update auth.users set last_sign_in_at = now() - interval '2 days' where id = $1`, [id.support]);
    const s = (await one<{ s: any }>(id.moderator, `select public.admin_users_summary() as s`)).s;
    expect(s.total).toBe(10);
    expect(s.new_today).toBe(1); // only m4 registered today
    expect(s.new_month).toBeGreaterThanOrEqual(1);
    expect(s.suspended).toBe(1);
    expect(s.deactivated).toBe(1);
    expect(s.with_email).toBe(9);
    expect(s.verified).toBe(8); // two have no confirmed e-mail (one is missing the address entirely)
    expect(s.active_30d).toBe(2); // sa1 seen now, support signed in 2 days ago; admin was seen 60 days ago
    await owner(`delete from public.user_presence`);
    await owner(`update auth.users set last_sign_in_at = null`);
    await reset();
  });

  it("the insights add up: new people per day sum to the registrations in the window, the running total ends at the member count", async () => {
    await reset();
    for (const range of ["24h", "7d", "30d", "90d"]) {
      const i = (await one<{ i: any }>(id.support, `select public.admin_users_insights($1) as i`, [range])).i;
      expect(i.series).toHaveLength({ "24h": 24, "7d": 7, "30d": 30, "90d": 90 }[range]!);
      expect(i.series.at(-1).total).toBe(10);
      const inWindow = i.series.reduce((sum: number, p: any) => sum + p.new_users, 0);
      expect(i.series.at(-1).total - inWindow).toBe(10 - inWindow);
    }
    const i = (await one<{ i: any }>(id.sa1, `select public.admin_users_insights('90d') as i`)).i;
    // Four people registered in the last 90 days; the six staff accounts are older.
    expect(i.series.reduce((sum: number, p: any) => sum + p.new_users, 0)).toBe(4);
    expect(i.series.at(-1).total).toBe(10);
    expect(i.status).toEqual({ active: 10, suspended: 0, deactivated: 0 });
    expect(i.verification).toEqual({ verified: 8, unverified: 1, not_applicable: 1 });
    expect(i.roles).toEqual({ member: 4, super_admin: 2, admin: 1, moderator: 1, content_manager: 1, support: 1 });
    expect(i.engagement).toHaveProperty("recorded_activity_30d");
    expect(i.engagement).toHaveProperty("seen_online_30d");
    expect(i.recent_active).toEqual([]);
    expect(await msg(id.sa1, `select public.admin_users_insights('1y')`)).toBe("invalid_range");
  });
});

// ---------------------------------------------------------------------------
describe("one person's profile", () => {
  it("counts what the tables hold, names nothing private, and hides the e-mail from a moderator", async () => {
    await reset();
    const room = async (name: string, isPrivate: boolean) =>
      (await owner<{ id: string }>(`insert into public.rooms (host_id, name, category, is_private, music_source) values ($1, $2, 'Music', $3, $4) returning id`, [id.m1, name, isPrivate, isPrivate ? "youtube" : "spotify"])).rows[0]!.id;
    const open = await room("Jazz night", false);
    const secret = await room("Secret room", true);
    await owner(`insert into public.room_members (room_id, user_id, role) values ($1, $2, 'member'), ($3, $2, 'member')`, [open, id.m1, secret]).catch(() => null);
    await owner(`insert into public.playlists (owner_id, name, visibility) values ($1, 'Public mix', 'public'), ($1, 'Hidden mix', 'private')`, [id.m1]);
    await owner(`insert into public.listening_sessions (user_id, client_session_id, room_id, source, started_at, last_beat_at, credited_seconds) values ($1, gen_random_uuid(), $2, 'spotify', now() - interval '1 day', now() - interval '1 day', 600), ($1, gen_random_uuid(), $2, 'spotify', now() - interval '2 days', now() - interval '2 days', 1200)`, [id.m1, open]);
    await owner(`insert into public.listening_tracks (user_id, day, provider, track_id, seconds) values ($1, current_date, 'youtube', 'abcdefghijk', 100), ($1, current_date - 1, 'youtube', 'abcdefghijk', 100), ($1, current_date, 'youtube', 'bcdefghijkl', 100)`, [id.m1]);
    await owner(`insert into public.user_liked_tracks (user_id, provider, provider_track_id, title, artists) select $1, 'youtube', 'abcdefghijk', 't', '{a}' where true`, [id.m1]).catch(async () => {
      await owner(`insert into public.user_liked_tracks (user_id, provider, provider_track_id) values ($1, 'youtube', 'abcdefghijk')`, [id.m1]);
    });
    await owner(`insert into public.user_follows (follower_id, followee_id) values ($1, $2), ($3, $1)`, [id.m1, id.m2, id.m3]);

    const asSupport = (await one<{ d: any }>(id.support, `select public.admin_user_detail($1) as d`, [id.m1])).d;
    expect(asSupport.profile).toMatchObject({ id: id.m1, display_name: "Alice Rivera", bio: "Loves jazz" });
    expect(asSupport.account).toMatchObject({ email: "alice.rivera@example.com", email_visible: true, verified: true });
    expect(asSupport.activity).toMatchObject({ listening_sessions: 2, listening_minutes: 30, rooms_hosted: 2, playlists: 2, songs_liked: 1, songs_listened: 2, followers: 1, following: 1, friends: 0 });
    expect(asSupport.status.state).toBe("active");
    const text = JSON.stringify(asSupport.recent);
    expect(text).toContain("Jazz night");
    expect(text).toContain("Public mix");
    expect(text).not.toContain("Secret room");
    expect(text).not.toContain("Hidden mix");
    // Not even that a private room or playlist exists: only the public ones are listed, and none is flagged private.
    expect(asSupport.recent.filter((e: any) => e.kind === "room_created")).toHaveLength(1);
    expect(asSupport.recent.filter((e: any) => e.kind === "playlist_created")).toHaveLength(1);
    expect(asSupport.recent.every((e: any) => e.is_private === false)).toBe(true);
    expect(asSupport.records_visible).toBe(true);

    const asModerator = (await one<{ d: any }>(id.moderator, `select public.admin_user_detail($1) as d`, [id.m1])).d;
    expect(asModerator.account.email).toBeNull();
    expect(asModerator.account.email_visible).toBe(false);
    expect(JSON.stringify(asModerator)).not.toContain("@example.com");
    expect(await msg(id.sa1, `select public.admin_user_detail(gen_random_uuid())`)).toBe("not_found");
    await owner(`delete from public.rooms`);
    await owner(`delete from public.playlists`);
    await owner(`delete from public.user_follows`);
    await owner(`delete from public.listening_sessions`);
    await owner(`delete from public.listening_tracks`);
    await owner(`delete from public.user_liked_tracks`);
  });
});

// ---------------------------------------------------------------------------
describe("suspending, restoring and deactivating", () => {
  it("a suspension: recorded, timed, visible to the member only as a state, and ended by the clock", async () => {
    await reset();
    const until = (await one<{ u: string }>(id.moderator, `select public.admin_user_suspend($1, 'Repeated spam in rooms', 7) as u`, [id.m1])).u;
    expect(new Date(until).getTime() - Date.now()).toBeGreaterThan(6.9 * 86_400_000);
    expect(new Date(until).getTime() - Date.now()).toBeLessThan(7.1 * 86_400_000);
    const mine = await one<{ state: string; until: string }>(id.m1, `select * from public.my_account_state()`);
    expect(mine.state).toBe("suspended");
    expect(new Date(mine.until).getTime()).toBe(new Date(until).getTime());
    // The member sees a state and an end date, never the reason or who did it.
    expect(Object.keys(mine).sort()).toEqual(["state", "until"]);
    const history = (await q<any>(id.support, `select * from public.admin_user_history($1)`, [id.m1])).rows;
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ action_type: "suspended", reason: "Repeated spam in rooms", performed_by: id.moderator, actor_role: "moderator" });
    expect(history[0].metadata.days).toBe(7);
    const log = await audit("account.suspended");
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ actor_id: id.moderator, actor_role: "moderator", target_id: id.m1 });
    expect(log[0]!.details).toMatchObject({ days: 7, reason: "Repeated spam in rooms" });
    await owner(`update public.user_account_status set suspended_until = now() - interval '1 second' where user_id = $1`, [id.m1]);
    expect((await one<{ state: string }>(id.m1, `select * from public.my_account_state()`)).state).toBe("active");
    expect((await one<{ s: any }>(id.sa1, `select public.admin_users_summary() as s`)).s.suspended).toBe(0);
    await reset();
  });

  it("checks the reason and the length, and a second suspension replaces the first", async () => {
    await reset();
    for (const [reason, days] of [["", 5], ["abc", 5], ["x".repeat(501), 5], ["bad\u0007control", 5], ["fine reason", 0], ["fine reason", 366], ["fine reason", -1]] as const) {
      expect(await msg(id.admin, `select public.admin_user_suspend($1, $2, $3)`, [id.m1, reason, days]), `${reason.slice(0, 12)} / ${days}`).toMatch(/invalid_/);
    }
    expect(await msg(id.admin, `select public.admin_user_suspend($1, 'fine reason', null)`, [id.m1])).toBe("invalid_days");
    expect(await msg(id.admin, `select public.admin_user_suspend(gen_random_uuid(), 'fine reason', 3)`)).toBe("not_found");
    expect(await msg(id.admin, `select public.admin_user_suspend($1, 'first reason', 3)`, [id.m1])).toBeNull();
    expect(await msg(id.admin, `select public.admin_user_suspend($1, 'second reason', 30)`, [id.m1])).toBeNull();
    expect((await owner(`select count(*)::int as n from public.user_account_status`)).rows[0]).toEqual({ n: 1 });
    expect((await owner(`select reason from public.user_account_status`)).rows[0]).toEqual({ reason: "second reason" });
    expect((await owner(`select count(*)::int as n from public.user_account_actions where action_type = 'suspended'`)).rows[0]).toEqual({ n: 2 });
    await reset();
  });

  it("restoring: needs something to restore, is recorded, and a moderator cannot lift what a higher rank put on", async () => {
    await reset();
    expect(await msg(id.admin, `select public.admin_user_restore($1, 'nothing to restore')`, [id.m1])).toBe("not_restricted");
    expect(await msg(id.admin, `select public.admin_user_restore(gen_random_uuid(), 'nothing to restore')`)).toBe("not_found");
    await q(id.admin, `select public.admin_user_suspend($1, 'put on by an admin', 30)`, [id.m1]);
    expect(await msg(id.moderator, `select public.admin_user_restore($1, 'a moderator tries')`, [id.m1])).toBe("not_allowed");
    expect(await msg(id.admin, `select public.admin_user_restore($1, 'ok')`, [id.m1])).toBe("invalid_text");
    expect(await msg(id.admin, `select public.admin_user_restore($1, 'Appeal accepted')`, [id.m1])).toBeNull();
    expect((await one<{ state: string }>(id.m1, `select * from public.my_account_state()`)).state).toBe("active");
    await q(id.moderator, `select public.admin_user_suspend($1, 'put on by a moderator', 2)`, [id.m2]);
    expect(await msg(id.moderator, `select public.admin_user_restore($1, 'lifted by the same rank')`, [id.m2])).toBeNull();
    const kinds = (await owner(`select action_type from public.user_account_actions order by id`)).rows.map((r: any) => r.action_type);
    expect(kinds).toEqual(["suspended", "restored", "suspended", "restored"]);
    expect((await audit("account.restored")).map((r) => r.details.reason)).toEqual(["Appeal accepted", "lifted by the same rank"]);
    await reset();
  });

  it("deactivating: admins only, never deletes anything, blocks a suspension, and only an admin can bring the account back", async () => {
    await reset();
    await owner(`insert into public.playlists (owner_id, name) values ($1, 'Kept')`, [id.m1]);
    expect(await msg(id.moderator, `select public.admin_user_deactivate($1, 'moderators cannot')`, [id.m1])).toBe("not_allowed");
    expect(await msg(id.admin, `select public.admin_user_deactivate($1, 'Account used for abuse')`, [id.m1])).toBeNull();
    expect((await one<{ state: string; until: string | null }>(id.m1, `select * from public.my_account_state()`))).toEqual({ state: "deactivated", until: null });
    expect(await msg(id.admin, `select public.admin_user_deactivate($1, 'again please')`, [id.m1])).toBe("already_deactivated");
    expect(await msg(id.admin, `select public.admin_user_suspend($1, 'cannot suspend a deactivated account', 3)`, [id.m1])).toBe("already_deactivated");
    expect((await owner(`select count(*)::int as n from public.profiles where id = $1`, [id.m1])).rows[0]).toEqual({ n: 1 });
    expect((await owner(`select count(*)::int as n from public.playlists where owner_id = $1`, [id.m1])).rows[0]).toEqual({ n: 1 });
    expect(await msg(id.moderator, `select public.admin_user_restore($1, 'a moderator tries')`, [id.m1])).toBe("not_allowed");
    expect(await msg(id.admin, `select public.admin_user_restore($1, 'Reviewed and reactivated')`, [id.m1])).toBeNull();
    expect((await owner(`select action_type from public.user_account_actions order by id desc limit 1`)).rows[0]).toEqual({ action_type: "reactivated" });
    expect((await audit("account.deactivated"))).toHaveLength(1);
    await owner(`delete from public.playlists`);
    await reset();
  });

  it("nobody acts on themselves, or on equal or higher rank; a super admin may act on another super admin", async () => {
    await reset();
    for (const [actor, sql] of [
      ["admin", `select public.admin_user_suspend('${id.admin}', 'on myself please', 3)`],
      ["sa1", `select public.admin_user_deactivate('${id.sa1}', 'on myself please')`],
      ["moderator", `select public.admin_user_warn('${id.moderator}', 'spam', 'warn myself')`],
    ] as const) expect(await msg(id[actor], sql), sql).toBe("own_account");
    expect(await msg(id.admin, `select public.admin_user_suspend('${id.sa1}', 'admin on a super admin', 3)`)).toBe("not_allowed_on_target");
    expect(await msg(id.admin, `select public.admin_user_suspend('${id.admin}', 'on myself please', 3)`)).toBe("own_account");
    expect(await msg(id.moderator, `select public.admin_user_suspend('${id.admin}', 'moderator on an admin', 3)`)).toBe("not_allowed_on_target");
    expect(await msg(id.moderator, `select public.admin_user_warn('${id.support}', 'spam', 'a moderator warning support')`)).toBeNull();
    expect(await msg(id.sa1, `select public.admin_user_suspend('${id.sa2}', 'one super admin acts on the other', 3)`)).toBeNull();
    await reset();
  });

  it("the last active super admin is protected: nobody can act on a super admin except an active one, and never on themselves", async () => {
    // The helper the three actions ask: is there ANOTHER super admin who is not suspended or deactivated?
    const other = async (who: Who) => (await owner<{ a: boolean }>(`select private.another_active_super_admin($1) as a`, [id[who]])).rows[0]!.a;
    expect(await other("sa1")).toBe(true);
    await q(id.sa1, `select public.admin_user_suspend($1, 'sa2 is away for a while', 5)`, [id.sa2]);
    expect(await other("sa1")).toBe(false); // sa2 is suspended, so sa1 is the only ACTIVE super admin
    expect(await other("sa2")).toBe(true);
    await owner(`update public.user_account_status set status = 'deactivated', suspended_until = null where user_id = $1`, [id.sa2]);
    expect(await other("sa1")).toBe(false); // deactivated counts the same
    await owner(`delete from public.user_account_status`);
    // Who can reach a super admin at all? Only another, active, super admin. So the last active one cannot be reached.
    await q(id.sa1, `select public.admin_user_suspend($1, 'sa2 is away for a while', 5)`, [id.sa2]);
    for (const sql of [
      `select public.admin_user_suspend('${id.sa1}', 'trying while suspended', 3)`,
      `select public.admin_user_deactivate('${id.sa1}', 'trying while suspended')`,
      `select public.admin_user_set_role('${id.sa1}', 'admin', 'trying while suspended')`,
    ]) expect(await msg(id.sa2, sql), `a suspended super admin: ${sql}`).toBe("not_allowed");
    for (const actor of ["admin", "moderator"] as const) {
      expect(await msg(id[actor], `select public.admin_user_suspend('${id.sa1}', 'trying to remove the last one', 3)`), actor).toBe("not_allowed_on_target");
      expect(await msg(id[actor], `select public.admin_user_deactivate('${id.sa1}', 'trying to remove the last one')`), actor).toMatch(/not_allowed/);
    }
    expect(await msg(id.admin, `select public.admin_user_set_role('${id.sa1}', 'support', 'trying to demote the last one')`)).toBe("not_allowed_on_target");
    for (const sql of [
      `select public.admin_user_suspend('${id.sa1}', 'on myself please', 3)`,
      `select public.admin_user_deactivate('${id.sa1}', 'on myself please')`,
      `select public.admin_user_set_role('${id.sa1}', 'admin', 'on myself please')`,
    ]) expect(await msg(id.sa1, sql), sql).toBe("own_account");
    // After all of that the last active super admin is still one, and still has the role.
    expect((await owner(`select count(*)::int as n from public.admin_roles a where a.role = 'super_admin' and not private.is_restricted(a.user_id)`)).rows[0]).toEqual({ n: 1 });
    expect(await one(id.sa1, `select public.admin_my_role() as r`)).toEqual({ r: "super_admin" });
  });
});

// ---------------------------------------------------------------------------
describe("warnings", () => {
  it("are recorded with a category, never sent, and need a reason", async () => {
    await reset();
    const noticesBefore = (await owner(`select count(*)::int as n from public.notifications where user_id = $1`, [id.m1]).catch(() => ({ rows: [{ n: 0 }] }))).rows[0]!.n;
    for (const category of ["spam", "harassment", "inappropriate_content", "copyright", "impersonation", "other"]) {
      expect(await msg(id.moderator, `select public.admin_user_warn($1, $2, 'A written reason')`, [id.m1, category]), category).toBeNull();
    }
    expect(await msg(id.moderator, `select public.admin_user_warn($1, 'rudeness', 'A written reason')`, [id.m1])).toBe("invalid_category");
    expect(await msg(id.moderator, `select public.admin_user_warn($1, null, 'A written reason')`, [id.m1])).toBe("invalid_category");
    expect(await msg(id.moderator, `select public.admin_user_warn($1, 'spam', '')`, [id.m1])).toBe("invalid_text");
    const history = (await q<any>(id.support, `select * from public.admin_user_history($1)`, [id.m1])).rows;
    expect(history).toHaveLength(6);
    expect(history.every((h: any) => h.action_type === "warned" && h.performed_by === id.moderator && h.created_at)).toBe(true);
    expect(await audit("account.warned")).toHaveLength(6);
    // A warning is not a restriction: the person's account is untouched, and the notifications table is untouched.
    expect((await one<{ state: string }>(id.m1, `select * from public.my_account_state()`)).state).toBe("active");
    expect((await owner(`select count(*)::int as n from public.notifications where user_id = $1`, [id.m1]).catch(() => ({ rows: [{ n: noticesBefore }] }))).rows[0]).toEqual({ n: noticesBefore });
    expect((await one<{ d: any }>(id.sa1, `select public.admin_user_detail($1) as d`, [id.m1])).d.counts.warnings).toBe(6);
    await reset();
  });
});

// ---------------------------------------------------------------------------
describe("roles", () => {
  it("only a super admin gives or takes admin and super admin; an admin deals in the three lower roles; nobody changes their own", async () => {
    await reset();
    expect(await msg(id.admin, `select public.admin_user_set_role($1, 'admin', 'promote to admin')`, [id.m1])).toBe("not_allowed_on_target");
    expect(await msg(id.admin, `select public.admin_user_set_role($1, 'super_admin', 'promote to the top')`, [id.m1])).toBe("not_allowed_on_target");
    expect(await msg(id.admin, `select public.admin_user_set_role($1, 'moderator', 'a new moderator')`, [id.m1])).toBeNull();
    expect(await msg(id.admin, `select public.admin_user_set_role($1, 'support', 'moderator moves to support')`, [id.m1])).toBeNull();
    expect(await msg(id.admin, `select public.admin_user_set_role($1, null, 'no longer staff')`, [id.m1])).toBeNull();
    expect(await msg(id.admin, `select public.admin_user_set_role($1, 'moderator', 'x y z q w')`, [id.sa1])).toBe("not_allowed_on_target");
    expect(await msg(id.admin, `select public.admin_user_set_role($1, 'support', 'demote an admin')`, [id.admin])).toBe("own_account");
    expect(await msg(id.sa1, `select public.admin_user_set_role($1, 'admin', 'promote to admin')`, [id.m2])).toBeNull();
    expect(await msg(id.admin, `select public.admin_user_set_role($1, 'support', 'an admin demoting an admin')`, [id.m2])).toBe("not_allowed_on_target");
    expect(await msg(id.sa1, `select public.admin_user_set_role($1, 'super_admin', 'a new super admin')`, [id.m2])).toBeNull();
    expect(await msg(id.sa1, `select public.admin_user_set_role($1, 'super_admin', 'no change at all')`, [id.m2])).toBe("no_change");
    expect(await msg(id.sa1, `select public.admin_user_set_role($1, 'owner', 'not a real role')`, [id.m3])).toBe("invalid_role");
    expect(await msg(id.sa1, `select public.admin_user_set_role($1, 'support', 'x')`, [id.m3])).toBe("invalid_text");
    expect(await msg(id.sa1, `select public.admin_user_set_role(gen_random_uuid(), 'support', 'nobody there')`)).toBe("not_found");
    expect(await msg(id.sa1, `select public.admin_user_set_role($1, 'super_admin', 'promote myself, please')`, [id.sa1])).toBe("own_account");
    expect(await msg(id.moderator, `select public.admin_user_set_role($1, 'support', 'a moderator cannot')`, [id.m3])).toBe("not_allowed");
    // Every change is in the history and the audit log, with before and after.
    const changes = (await owner(`select metadata from public.user_account_actions where action_type = 'role_changed' order by id`)).rows.map((r: any) => r.metadata);
    expect(changes).toEqual([{ from: null, to: "moderator" }, { from: "moderator", to: "support" }, { from: "support", to: null }, { from: null, to: "admin" }, { from: "admin", to: "super_admin" }]);
    expect((await audit("admin.role_changed")).map((r) => r.details.to)).toEqual(["moderator", "support", null, "admin", "super_admin"]);
    await reset();
  });

  it("a restricted account cannot be given a role, and loses the role it had while it is restricted", async () => {
    await reset();
    await q(id.sa1, `select public.admin_user_deactivate($1, 'restricted for the test')`, [id.m1]);
    expect(await msg(id.admin, `select public.admin_user_set_role($1, 'support', 'promote a deactivated account')`, [id.m1])).toBe("target_restricted");
    await q(id.sa1, `select public.admin_user_set_role($1, 'moderator', 'a moderator for now')`, [id.m2]);
    expect(await one(id.m2, `select public.admin_my_role() as r`)).toEqual({ r: "moderator" });
    expect(await msg(id.m2, `select * from public.admin_users_list()`)).toBeNull();
    await q(id.sa1, `select public.admin_user_suspend($1, 'a suspended moderator', 3)`, [id.m2]).catch(() => null);
    // A suspended administrator is no longer one: the Control Room refuses them, whatever their role row says.
    await owner(`delete from public.user_account_status where user_id = $1`, [id.m2]);
    await q(id.sa1, `select public.admin_user_suspend($1, 'a suspended moderator', 3)`, [id.m2]);
    expect(await one(id.m2, `select public.admin_my_role() as r`)).toEqual({ r: null });
    expect(await msg(id.m2, `select * from public.admin_users_list()`)).toBe("not_allowed");
    expect(await msg(id.m2, `select public.admin_overview('7d')`)).toBe("not_allowed");
    expect(await one(id.m2, `select private.is_admin() as a`)).toEqual({ a: false }); // the live-channel rule asks this
    expect(await one(id.sa1, `select private.is_admin() as a`)).toEqual({ a: true });
    await q(id.sa1, `select public.admin_user_restore($1, 'the suspension is over')`, [id.m2]);
    expect(await one(id.m2, `select public.admin_my_role() as r`)).toEqual({ r: "moderator" });
    await reset();
  });

  it("Stage 01's role function now follows the same rules", async () => {
    await reset();
    expect(await msg(id.admin, `select public.admin_set_role($1, 'support')`, [id.m1])).toBe("not_allowed");
    expect(await msg(id.sa1, `select public.admin_set_role($1, 'support')`, [id.sa1])).toBe("own_account");
    expect(await errorCode(() => asUser(id.sa1, () => db.query(`select public.admin_set_role($1, 'owner')`, [id.m1])))).toBe("23514");
    expect(await msg(id.sa1, `select public.admin_set_role($1, 'support')`, [id.m1])).toBeNull();
    expect((await audit("admin.role_changed")).at(-1)!.details).toMatchObject({ from: null, to: "support" });
    await reset();
  });

  it("agrees with the web app's own rank and role rules, for every pair", async () => {
    // Warnings change nothing but the history, so every actor/target pair can be tried against one fresh target each time.
    const targetRoles: (AdminRole | null)[] = [null, "support", "content_manager", "moderator", "admin", "super_admin"];
    for (const actor of ADMIN_ROLES) {
      for (const target of targetRoles) {
        await reset();
        await owner(`delete from public.admin_roles where user_id = $1`, [id.m4]);
        if (target) await owner(`insert into public.admin_roles (user_id, role) values ($1, $2)`, [id.m4, target]);
        const message = await msg(id[ROLE_ACTOR[actor]], `select public.admin_user_warn($1, 'spam', 'rank parity check')`, [id.m4]);
        const mayWarn = actor === "super_admin" || actor === "admin" || actor === "moderator";
        expect(message === null, `${actor} warning a ${target ?? "member"} (${message})`).toBe(mayWarn && mayActOn(actor, target, false));
      }
    }
    // Role changes, for the two roles that may make them.
    for (const actor of ["super_admin", "admin"] as const) {
      for (const current of targetRoles) {
        for (const next of targetRoles) {
          await reset();
          await owner(`delete from public.admin_roles where user_id = $1`, [id.m4]);
          if (current) await owner(`insert into public.admin_roles (user_id, role) values ($1, $2)`, [id.m4, current]);
          const message = await msg(id[ROLE_ACTOR[actor]], `select public.admin_user_set_role($1, $2, 'role parity check')`, [id.m4, next]);
          const problem = roleChangeProblem(actor, current, next, false);
          expect(message === null, `${actor} changing ${current} to ${next} (${message})`).toBe(problem === null);
        }
      }
    }
    await owner(`delete from public.admin_roles where user_id = $1`, [id.m4]);
    await reset();
  });
});

// ---------------------------------------------------------------------------
describe("notes", () => {
  it("are kept by who wrote them, in order, checked, and invisible to everyone else", async () => {
    await reset();
    const first = (await one<{ n: string }>(id.support, `select public.admin_user_note_add($1, 'Asked about a refund') as n`, [id.m1])).n;
    await new Promise((resolve) => setTimeout(resolve, 15));
    await one(id.moderator, `select public.admin_user_note_add($1, $2) as n`, [id.m1, "Line one\nLine two"]);
    const notes = (await q<any>(id.admin, `select * from public.admin_user_notes($1)`, [id.m1])).rows;
    expect(notes.map((n: any) => n.note)).toEqual(["Line one\nLine two", "Asked about a refund"]);
    expect(notes[1]).toMatchObject({ admin_id: id.support, author_role: "support", mine: false });
    expect(notes[0].created_at).toBeTruthy();
    expect(notes[1].updated_at).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 15));
    await q(id.support, `select public.admin_user_note_update($1, 'Asked about a refund, resolved')`, [first]);
    const edited = (await q<any>(id.support, `select * from public.admin_user_notes($1)`, [id.m1])).rows.find((n: any) => n.id === first);
    expect(edited.note).toBe("Asked about a refund, resolved");
    expect(new Date(edited.updated_at).getTime()).toBeGreaterThan(new Date(edited.created_at).getTime());
    expect(edited.mine).toBe(true);
    for (const bad of ["", "   ", "x".repeat(1001), "bell\u0007"]) expect(await msg(id.admin, `select public.admin_user_note_add($1, $2)`, [id.m1, bad]), JSON.stringify(bad.slice(0, 8))).toBe("invalid_text");
    expect(await msg(id.admin, `select public.admin_user_note_add(gen_random_uuid(), 'about nobody')`)).toBe("not_found");
    expect(await msg(id.admin, `select public.admin_user_note_update(gen_random_uuid(), 'about nothing')`)).toBe("not_found");
    // The person the notes are about gets nothing: not through the functions, and not through their own data download.
    expect(await msg(id.m1, `select * from public.admin_user_notes($1)`, [id.m1])).toBe("not_allowed");
    const download = JSON.stringify((await one<{ d: unknown }>(id.m1, `select public.export_my_data() as d`)).d);
    expect(download).not.toContain("Asked about a refund");
    expect(download).not.toContain("user_admin_notes");
    expect(download).not.toContain("user_account_status");
    expect(download).not.toContain("user_account_actions");
    expect((await audit()).map((r) => r.action)).toEqual(["account.note_added", "account.note_added", "account.note_edited"]);
    expect(JSON.stringify(await audit())).not.toContain("Asked about a refund");
    await reset();
  });
});

// ---------------------------------------------------------------------------
describe("export", () => {
  it("returns what the filters match, with an address only for roles that may see one, and writes its own audit entry", async () => {
    await reset();
    const rows = (await q<any>(id.admin, `select * from public.admin_users_export(p_role => 'member')`)).rows;
    expect(rows.map((r: any) => r.user_id).sort()).toEqual([id.m1, id.m2, id.m3, id.m4].sort());
    expect(rows.find((r: any) => r.user_id === id.m1).email).toBe("alice.rivera@example.com");
    expect(Object.keys(rows[0]).sort()).toEqual(["created_at", "display_name", "email", "last_active", "role", "status", "user_id", "username", "verified"]);
    const entry = (await audit("account.exported"))[0]!;
    expect(entry).toMatchObject({ actor_id: id.admin, actor_role: "admin" });
    expect(entry.details).toMatchObject({ rows: 4, role: "member", searched: false, capped: false });
    // The search words are never written down: they may be an address.
    await q(id.sa1, `select * from public.admin_users_export(p_search => 'alice.rivera@example.com')`);
    const second = (await audit("account.exported"))[1]!;
    expect(second.details.searched).toBe(true);
    expect(JSON.stringify(second.details)).not.toContain("alice");
    expect(JSON.stringify(await audit())).not.toContain("@example.com");
    expect(await msg(id.support, `select * from public.admin_users_export()`)).toBe("not_allowed");
    expect(await msg(id.moderator, `select * from public.admin_users_export()`)).toBe("not_allowed");
    expect(await msg(id.admin, `select * from public.admin_users_export(p_status => 'gone')`)).toBe("invalid_filter");
    await reset();
  });
});

// ---------------------------------------------------------------------------
describe("when a person deletes their account", () => {
  it("their notes, history and restriction go with it, and the audit log keeps its entries", async () => {
    await reset();
    await q(id.admin, `select public.admin_user_suspend($1, 'before the account is deleted', 5)`, [id.m3]);
    await q(id.admin, `select public.admin_user_note_add($1, 'a note')`, [id.m3]);
    await q(id.moderator, `select public.admin_user_warn($1, 'spam', 'a warning')`, [id.m3]);
    await owner(`delete from auth.users where id = $1`, [id.m3]);
    for (const table of ["user_account_status", "user_account_actions", "user_admin_notes"]) {
      expect((await owner(`select count(*)::int as n from public.${table} where user_id = $1`, [id.m3])).rows[0], table).toEqual({ n: 0 });
    }
    expect((await audit()).length).toBeGreaterThanOrEqual(3);
    // A deleted administrator leaves their name off history rows but the row stays.
    await q(id.sa1, `select public.admin_user_warn($1, 'spam', 'warned by an admin who is then deleted')`, [id.m1]);
    await owner(`delete from auth.users where id = $1`, [id.sa2]);
    expect((await owner(`select count(*)::int as n from public.user_account_actions where user_id = $1`, [id.m1])).rows[0]).toEqual({ n: 1 });
  });
});
