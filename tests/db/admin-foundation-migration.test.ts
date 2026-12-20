/**
 * Migration 24 (20261221100000_admin_foundation.sql): who is an administrator, what each role may read, and that no
 * signed-in person can make themselves one. Run against the real schema (every earlier migration) in an embedded
 * Postgres.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ADMIN_ROLES, FUNCTION_ROLES, type AdminRole } from "@/features/admin/roles";

import { createDb, harness } from "./harness";

const DIR = join(process.cwd(), "supabase/migrations");
const NEW_FILE = "20261221100000_admin_foundation.sql";
const EARLIER = readdirSync(DIR).filter((file) => file.endsWith(".sql") && file < NEW_FILE).sort();
const UP = readFileSync(join(DIR, NEW_FILE), "utf8");
const DOWN = readFileSync(join(process.cwd(), "supabase/rollbacks/20261221100000_admin_foundation.down.sql"), "utf8");

let db: PGlite;
const { asUser, asAnon, errorCode, signUp } = harness(() => db);

const people = {} as Record<AdminRole | "member", string>;

const CALLS: Record<string, string> = {
  admin_dashboard_metrics: "select public.admin_dashboard_metrics()",
  admin_platform_activity: "select * from public.admin_platform_activity()",
  admin_live_rooms: "select * from public.admin_live_rooms()",
  admin_recent_registrations: "select * from public.admin_recent_registrations()",
  admin_popular_tracks: "select * from public.admin_popular_tracks()",
  admin_moderation_overview: "select public.admin_moderation_overview()",
  admin_audit_recent: "select * from public.admin_audit_recent()",
};

/** The database's answer to this person: null when it worked, else its error code. */
const answer = async (user: string, sql: string) => errorCode(() => asUser(user, () => db.query(sql)));

beforeAll(async () => {
  db = await createDb(EARLIER.map((file) => readFileSync(join(DIR, file), "utf8")));
  await db.exec(UP);
  await db.exec(UP); // safe to run twice
  for (const role of [...ADMIN_ROLES, "member"] as const) {
    people[role] = await signUp(role.replace("_", " "));
    // The first administrator is made the way the documents say: by the database owner, never from a browser.
    if (role !== "member") await db.query(`insert into public.admin_roles (user_id, role) values ($1, $2)`, [people[role], role]);
  }
}, 120_000);
afterAll(async () => {
  await db?.close();
});

describe("nobody can make themselves an administrator", () => {
  it("a signed-in person cannot add, change or remove a role, their own or anyone's", async () => {
    const { member, support, admin } = people;
    for (const [who, sql] of [
      [member, `insert into public.admin_roles (user_id, role) values ('${member}', 'super_admin')`],
      [support, `update public.admin_roles set role = 'super_admin' where user_id = '${support}'`],
      [admin, `delete from public.admin_roles`],
      [admin, `insert into public.admin_audit_log (actor_id, action) values ('${admin}', 'fake.entry')`],
    ] as const) {
      expect(await answer(who, sql), sql).toBe("42501");
    }
  });

  it("only a super administrator can give or take a role, and never their own", async () => {
    const give = (user: string, role: string) => `select public.admin_set_role('${user}', ${role})`;
    for (const who of ["member", "admin", "moderator", "content_manager", "support"] as const) {
      expect(await answer(people[who], give(people.member, "'support'")), who).toBe("42501");
    }
    expect(await answer(people.super_admin, give(people.super_admin, "null"))).toBe("42501");
    expect(await answer(people.super_admin, give(people.member, "'support'"))).toBeNull();
    expect((await asUser(people.member, () => db.query<{ r: string }>("select public.admin_my_role() as r"))).rows[0]!.r).toBe("support");
    expect(await answer(people.super_admin, give(people.member, "null"))).toBeNull();
    expect((await asUser(people.member, () => db.query<{ r: string | null }>("select public.admin_my_role() as r"))).rows[0]!.r).toBeNull();
    expect(await answer(people.super_admin, give(people.member, "'owner'"))).toBe("23514");
  });

  it("a person sees only their own row of the role table", async () => {
    const seen = await asUser(people.moderator, () => db.query<{ user_id: string }>("select user_id from public.admin_roles"));
    expect(seen.rows.map((r) => r.user_id)).toEqual([people.moderator]);
    const none = await asUser(people.member, () => db.query("select * from public.admin_roles"));
    expect(none.rows).toEqual([]);
  });
});

describe("the documented way to make the first administrator", () => {
  it("works exactly as written, and says so by returning a row", async () => {
    const written = /```sql\n(insert into public\.admin_roles[\s\S]*?)```/.exec(readFileSync(join(process.cwd(), "docs/ADMIN_ROLES_AND_PERMISSIONS.md"), "utf8"))![1]!;
    const email = (await db.query<{ email: string }>("select email from auth.users where id = $1", [people.member])).rows[0]!.email;
    const run = (address: string) => db.query<{ role: string }>(written.replace("you@example.com", address));
    expect((await run("nobody@example.com")).rows).toEqual([]);
    expect((await run(email.toUpperCase())).rows).toEqual([{ role: "super_admin" }]);
    expect((await run(email)).rows).toEqual([{ role: "super_admin" }]); // running it again is harmless
    await db.query("delete from public.admin_roles where user_id = $1", [people.member]);
  });
});

describe("each role reads only what it should", () => {
  it("matches the table of permissions the web app uses, function by function", async () => {
    for (const [name, sql] of Object.entries(CALLS)) {
      const allowed = FUNCTION_ROLES[name as keyof typeof FUNCTION_ROLES];
      expect(allowed, `${name} is in the permission table`).toBeDefined();
      for (const role of ADMIN_ROLES) {
        expect(await answer(people[role], sql), `${role} calling ${name}`).toBe(allowed.includes(role) ? null : "42501");
      }
      expect(await answer(people.member, sql), `a normal member calling ${name}`).toBe("42501");
      await expect(asAnon(() => db.query(sql)), `signed out calling ${name}`).rejects.toThrow();
    }
  });
});

describe("the dashboard's numbers are the database's own", () => {
  let room: string;
  beforeAll(async () => {
    const make = async (name: string, isPrivate: boolean) => {
      const made = await db.query<{ id: string }>(
        `insert into public.rooms (host_id, name, category, is_private, music_source) values ($1, $2, 'Music', $3, $4) returning id`,
        // YouTube rooms must be private; the public one plays Spotify.
        [people.member, name, isPrivate, isPrivate ? "youtube" : "spotify"],
      );
      return made.rows[0]!.id;
    };
    room = await make("Public room", false);
    const hidden = await make("Secret room name", true);
    await db.query(`insert into public.voice_sessions (room_id, user_id, session_id) values ($1, $2, gen_random_uuid())`, [hidden, people.member]);
    await db.query(`insert into public.playlists (owner_id, name) values ($1, 'Mine')`, [people.member]);
    await db.query(`insert into public.user_presence (user_id, last_seen_at) values ($1, now()), ($2, now() - interval '40 days')`, [people.member, people.support]);
    await db.query(`insert into public.listening_days (user_id, day, source, seconds, sessions) values ($1, (now() at time zone 'UTC')::date, 'youtube', 600, 3)`, [people.member]);
    await db.query(`insert into public.listening_tracks (user_id, day, provider, track_id, seconds) values ($1, (now() at time zone 'UTC')::date, 'youtube', 'abcdefghijk', 600)`, [people.member]);
    await db.query(`insert into public.room_reports (room_id, reporter_id, reason) values ($1, $2, 'spam')`, [room, people.support]);
  });

  it("counts people, activity, live rooms, listens, playlists and open reports", async () => {
    const metrics = (await asUser(people.super_admin, () => db.query<{ m: Record<string, unknown> }>("select public.admin_dashboard_metrics() as m"))).rows[0]!.m;
    expect(metrics).toMatchObject({ total_users: 6, active_users_30d: 1, online_now: 1, live_rooms: 1, music_plays: 3, playlists: 1, pending_reports: 1 });
    expect(metrics.report_sources).toEqual(["rooms", "people", "messages"]);
  });

  it("never sends a private room's name, and never says who reported or who listened", async () => {
    const live = await asUser(people.moderator, () => db.query<{ name: string | null; is_private: boolean; in_voice: number }>("select * from public.admin_live_rooms()"));
    expect(live.rows).toEqual([expect.objectContaining({ name: null, is_private: true, in_voice: 1 })]);
    const overview = JSON.stringify((await asUser(people.moderator, () => db.query<{ o: unknown }>("select public.admin_moderation_overview() as o"))).rows[0]!.o);
    expect(overview).toContain("Public room");
    expect(overview).not.toContain(people.support);
    const tracks = await asUser(people.content_manager, () => db.query("select * from public.admin_popular_tracks()"));
    expect(tracks.fields.map((f) => f.name)).toEqual(["provider", "track_id", "seconds", "listeners"]);
  });
});

describe("the audit log", () => {
  const log = (action: string, details = "'{}'::jsonb") => `select public.admin_log_action('${action}', 'room', 'x', ${details})`;

  it("records who did what, with their role", async () => {
    expect(await answer(people.moderator, log("room.closed", `'{"why":"spam"}'::jsonb`))).toBeNull();
    const rows = (await asUser(people.admin, () => db.query<{ actor_id: string; actor_role: string; action: string }>("select * from public.admin_audit_recent()"))).rows;
    expect(rows[0]).toMatchObject({ actor_id: people.moderator, actor_role: "moderator", action: "room.closed" });
    expect(rows.map((r) => r.action)).toContain("admin.role_changed");
  });

  it("refuses normal members, anything that looks like a secret, and malformed actions", async () => {
    expect(await answer(people.member, log("room.closed"))).toBe("42501");
    for (const key of ["password", "access_token", "client_secret", "Cookie", "api_key", "Authorization"]) {
      expect(await answer(people.admin, log("admin.test", `'{"${key}":"x"}'::jsonb`)), key).toBe("22023");
    }
    expect(await answer(people.admin, log("admin.test", `'{"nested":{"refresh_token":"x"}}'::jsonb`))).toBe("22023");
    expect(await answer(people.admin, log("NotAnAction"))).toBe("23514");
  });
});

describe("rollback", () => {
  it("removes everything the migration added", async () => {
    await db.exec(DOWN);
    const left = await db.query(`select 1 from pg_proc where proname like 'admin\\_%' union all select 1 from pg_tables where tablename like 'admin\\_%'`);
    expect(left.rows).toEqual([]);
  });
});
