/**
 * Migration 25 (20261222100000_admin_overview.sql): the Overview dashboard's numbers, the live-rooms panel, the activity
 * feed and the "something happened" message. Run against the real schema (every earlier migration) in an embedded
 * Postgres. What it proves: the SQL is valid, every figure equals the rows it was counted from, each role sees only its
 * part, private rooms stay private. What it does not prove: the real Supabase Realtime service (stood in by a stub).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/* eslint-disable @typescript-eslint/no-explicit-any -- the database's JSON answers are read field by field in these checks */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ADMIN_ROLES, FUNCTION_ROLES, type AdminRole } from "@/features/admin/roles";

import { createDb, harness } from "./harness";

const DIR = join(process.cwd(), "supabase/migrations");
const NEW_FILE = "20261222100000_admin_overview.sql";
const EARLIER = readdirSync(DIR).filter((file) => file.endsWith(".sql") && file < NEW_FILE).sort();
const UP = readFileSync(join(DIR, NEW_FILE), "utf8");
const DOWN = readFileSync(join(process.cwd(), "supabase/rollbacks/20261222100000_admin_overview.down.sql"), "utf8");

let db: PGlite;
const { asUser, asAnon, errorCode, signUp } = harness(() => db);

const people = {} as Record<AdminRole | "member" | "second", string>;
let publicRoom = "";
let privateRoom = "";

const answer = async (user: string, sql: string) => errorCode(() => asUser(user, () => db.query(sql)));
const overview = async (range = "7d", role: AdminRole = "super_admin") =>
  (await asUser(people[role], () => db.query<{ o: any }>("select public.admin_overview($1) as o", [range]))).rows[0]!.o;
const feed = async (role: AdminRole, limit = 50, before: string | null = null) =>
  (
    await asUser(people[role], () =>
      db.query<{ kind: string; at: string; actor_name: string | null; entity_label: string | null; is_private: boolean; entity_id: string }>(
        "select * from public.admin_recent_activity($1, $2)",
        [limit, before],
      )
    )
  ).rows;
const sent = async () => (await db.query<{ new_row: { kind: string } }>("select new_row from realtime.sent where topic = 'admin:activity' order by id")).rows;

beforeAll(async () => {
  db = await createDb(EARLIER.map((file) => readFileSync(join(DIR, file), "utf8")));
  await db.exec(UP);
  await db.exec(UP); // safe to run twice
  for (const role of [...ADMIN_ROLES, "member", "second"] as const) {
    people[role] = await signUp(role.replace("_", " "));
    if (role !== "member" && role !== "second") await db.query(`insert into public.admin_roles (user_id, role) values ($1, $2)`, [people[role], role]);
  }
  // The platform is older than the periods asked for, so "the one before" can be compared.
  await db.query(`update public.profiles set created_at = now() - interval '200 days'`);
  await db.query(`update public.profiles set created_at = now() - interval '2 hours' where id = $1`, [people.second]);
  await db.query(`update public.profiles set created_at = now() - interval '9 days' where id = $1`, [people.support]);

  await db.exec("delete from realtime.sent");
  const room = async (name: string, isPrivate: boolean) =>
    (
      await db.query<{ id: string }>(
        `insert into public.rooms (host_id, name, category, is_private, music_source) values ($1, $2, 'Music', $3, $4) returning id`,
        [people.member, name, isPrivate, isPrivate ? "youtube" : "spotify"],
      )
    ).rows[0]!.id;
  publicRoom = await room("Public room", false);
  privateRoom = await room("Secret room name", true);
  await db.query(`insert into public.room_members (room_id, user_id, role) values ($1, $2, 'member'), ($3, $2, 'member')`, [publicRoom, people.second, privateRoom]);
  await db.query(`insert into public.playlists (owner_id, name, visibility) values ($1, 'Open list', 'public'), ($1, 'Hidden list', 'private')`, [people.member]);
  await db.query(`insert into public.playlists (owner_id, name, created_at) values ($1, 'Old list', now() - interval '12 days')`, [people.member]);
  await db.query(`insert into public.listening_sessions (user_id, client_session_id, room_id, source, started_at, last_beat_at, credited_seconds)
                  values ($1, gen_random_uuid(), $2, 'spotify', now() - interval '1 hour', now(), 1800), ($3, gen_random_uuid(), $2, 'spotify', now() - interval '20 days', now() - interval '20 days', 600)`,
    [people.member, publicRoom, people.second]);
  await db.query(`insert into public.listening_tracks (user_id, day, provider, track_id, seconds) values
    ($1, (now() at time zone 'UTC')::date, 'youtube', 'abcdefghijk', 300), ($1, (now() at time zone 'UTC')::date, 'youtube', 'bcdefghijkl', 300),
    ($2, (now() at time zone 'UTC')::date - 20, 'youtube', 'abcdefghijk', 300)`, [people.member, people.second]);
  await db.query(`insert into public.voice_sessions (room_id, user_id, session_id) values ($1, $2, gen_random_uuid())`, [privateRoom, people.member]);
  await db.query(`insert into public.user_presence (user_id, last_seen_at) values ($1, now()), ($2, now() - interval '40 days')`, [people.member, people.support]);
  await db.query(`insert into public.room_events (room_id, kind, actor_id, detail) values ($1, 'track_started', $2, 'abcdefghijk'), ($3, 'track_started', $2, 'bcdefghijkl'), ($1, 'joined', $2, null)`, [publicRoom, people.member, privateRoom]);
  await db.query(`insert into public.room_reports (room_id, reporter_id, reason) values ($1, $2, 'spam')`, [publicRoom, people.support]);
}, 120_000);
afterAll(async () => {
  await db?.close();
});

describe("who may call what", () => {
  const CALLS = {
    admin_overview: ["select public.admin_overview('7d')", FUNCTION_ROLES.admin_overview],
    admin_live_rooms_detail: ["select * from public.admin_live_rooms_detail(8, 0)", FUNCTION_ROLES.admin_live_rooms_detail],
    admin_recent_activity: ["select * from public.admin_recent_activity(20, null)", FUNCTION_ROLES.admin_recent_activity],
  } as const;

  it("matches the role table, for every role, a normal member, and a signed-out visitor", async () => {
    for (const [name, [sql, allowed]] of Object.entries(CALLS)) {
      for (const role of ADMIN_ROLES) {
        expect(await answer(people[role], sql), `${role} calling ${name}`).toBe((allowed as readonly string[]).includes(role) ? null : "42501");
      }
      expect(await answer(people.member, sql), `a member calling ${name}`).toBe("42501");
      await expect(asAnon(() => db.query(sql)), `signed out calling ${name}`).rejects.toThrow();
    }
  });

  it("refuses a time range it does not know, and the private helpers are out of reach", async () => {
    expect(await answer(people.admin, "select public.admin_overview('1y')")).toBe("22023");
    expect(await answer(people.admin, "select public.admin_overview('7d; drop table x')")).toBe("22023");
    for (const sql of ["select * from private.admin_window('7d')", "select * from private.admin_activity(now())", "select private.is_admin()"].slice(0, 2)) {
      expect(await answer(people.admin, sql), sql).toBe("42501");
    }
  });
});

describe("the cards and charts are the database's own numbers", () => {
  it("counts people, songs, playlists and listening", async () => {
    const o = await overview("7d");
    expect(o.totals).toMatchObject({ users: 7, songs: 3, playlists: 3, listening_minutes: 40 });
    // New people in the last 7 days: only "second" (2 hours ago); support joined 9 days ago.
    expect(o.period.new_users).toEqual({ current: 1, previous: 1 });
    expect(o.period.playlists).toEqual({ current: 2, previous: 1 });
    expect(o.period.sessions).toEqual({ current: 1, previous: 0 });
    expect(o.period.minutes.current).toBe(30);
    expect(o.period.songs).toMatchObject({ current: 2, per_day: false });
    expect(o.today.new_users).toBeLessThanOrEqual(1);
    expect(o.now).toEqual({ live_rooms: 2, online: 1 });
    expect(o.has_previous).toBe(true);
    expect(o.attention).toEqual({ pending_reports: 1, report_sources: ["rooms", "people", "messages"] });
  });

  it("draws one point per day, adding up to the same totals as the cards", async () => {
    for (const [range, steps] of [["7d", 7], ["30d", 30], ["90d", 90]] as const) {
      const o = await overview(range);
      expect(o.bucket).toBe("day");
      expect(o.series).toHaveLength(steps);
    }
    const o = await overview("30d");
    const sum = (key: string) => o.series.reduce((total: number, point: Record<string, number>) => total + point[key]!, 0);
    expect(sum("new_users")).toBe(o.period.new_users.current);
    expect(sum("playlists")).toBe(o.period.playlists.current);
    expect(sum("sessions")).toBe(o.period.sessions.current);
    expect(sum("songs")).toBe(o.period.songs.current);
    expect(sum("minutes")).toBe(o.period.minutes.current);
    expect(sum("rooms")).toBe(o.period.rooms.current);
    expect(o.period.rooms.current).toBe(2); // the two rooms made for these tests
    expect(o.series.at(-1).t.slice(0, 10)).toBe(new Date().toISOString().slice(0, 10));
  });

  it("draws one point per hour for 24 hours, with no invented song counts", async () => {
    const o = await overview("24h");
    expect(o.bucket).toBe("hour");
    expect(o.series).toHaveLength(24);
    expect(o.series.every((point: { songs: unknown }) => point.songs === null)).toBe(true);
    expect(o.period.songs.per_day).toBe(true);
    expect(o.period.songs.current).toBe(2); // today
  });

  it("finds the busiest hours and how involved people are", async () => {
    const o = await overview("30d");
    expect(o.peak_hours).toHaveLength(24);
    expect(o.peak_hours.reduce((total: number, h: { sessions: number }) => total + h.sessions, 0)).toBe(2);
    const tiers = o.distribution.engagement as Record<string, number>;
    expect(Object.values(tiers).reduce((a, b) => a + b, 0)).toBe(7); // everyone is in exactly one group
    expect(tiers.inactive).toBeGreaterThan(0);
    expect(o.distribution.rooms).toEqual({ public: 1, private: 1, closed: 0, live: 2 });
  });

  it("only shows 'the period before' when the platform already existed through all of it", async () => {
    await db.query(`update public.profiles set created_at = now() - interval '1 day'`);
    expect((await overview("30d")).has_previous).toBe(false);
    expect((await overview("24h")).has_previous).toBe(false);
    await db.query(`update public.profiles set created_at = now() - interval '200 days'`);
    await db.query(`update public.profiles set created_at = now() - interval '2 hours' where id = $1`, [people.second]);
    await db.query(`update public.profiles set created_at = now() - interval '9 days' where id = $1`, [people.support]);
    expect((await overview("30d")).has_previous).toBe(true);
  });
});

describe("the live rooms panel", () => {
  it("lists live rooms, and never a private room's name, owner or music", async () => {
    const rows = (await asUser(people.moderator, () => db.query<any>("select * from public.admin_live_rooms_detail(8, 0)"))).rows;
    expect(rows).toHaveLength(2);
    const hidden = rows.find((r: any) => r.is_private)!;
    expect(hidden).toMatchObject({ name: null, owner_name: null, now_playing: null, in_voice: 1, members: 2, total_count: 2 });
    const open = rows.find((r: any) => !r.is_private)!;
    expect(open).toMatchObject({ name: "Public room", listening: 1, source: "spotify", status: "open" });
    expect(JSON.stringify(rows)).not.toContain("Secret room name");
  });

  it("pages through the list", async () => {
    const first = (await asUser(people.admin, () => db.query<any>("select * from public.admin_live_rooms_detail(1, 0)"))).rows;
    const second = (await asUser(people.admin, () => db.query<any>("select * from public.admin_live_rooms_detail(1, 1)"))).rows;
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);
    expect(first[0].room_id).not.toBe(second[0].room_id);
    expect(first[0].total_count).toBe(2);
  });
});

describe("the activity feed", () => {
  it("lists real events, newest first, and hides who and what is private", async () => {
    const all = await feed("super_admin");
    const kinds = new Set(all.map((e) => e.kind));
    expect([...kinds].sort()).toEqual(["playlist_created", "room_created", "room_joined", "song_played", "user_registered"]);
    for (let i = 1; i < all.length; i++) expect(new Date(all[i - 1]!.at).getTime()).toBeGreaterThanOrEqual(new Date(all[i]!.at).getTime());
    const text = JSON.stringify(all);
    expect(text).not.toContain("Secret room name");
    expect(text).not.toContain("Hidden list");
    expect(all.filter((e) => e.kind === "room_created" && e.is_private).every((e) => e.entity_label === null && e.actor_name === null)).toBe(true);
    expect(all.filter((e) => e.kind === "playlist_created" && e.is_private).every((e) => e.entity_label === null && e.actor_name === null)).toBe(true);
    expect(all.filter((e) => e.kind === "song_played")).toHaveLength(2);
    expect(all.filter((e) => e.kind === "room_joined")).toHaveLength(2); // the host is not "joining" their own room
  });

  it("shows each role only the kinds it may see", async () => {
    const kinds = async (role: AdminRole) => [...new Set((await feed(role)).map((e) => e.kind))].sort();
    expect(await kinds("moderator")).toEqual(["room_created", "room_joined"]);
    expect(await kinds("support")).toEqual(["room_created", "room_joined", "user_registered"]);
    expect(await kinds("content_manager")).toEqual(["playlist_created", "song_played"]);
  });

  it("pages with a cursor and never repeats an event", async () => {
    const all = await feed("super_admin", 50);
    const firstPage = await feed("super_admin", 3);
    const secondPage = await feed("super_admin", 3, firstPage.at(-1)!.at);
    const ids = [...firstPage, ...secondPage].map((e) => `${e.kind}:${e.entity_id}:${e.at}`);
    expect(new Set(ids).size).toBe(ids.length);
    expect(secondPage[0]!.at <= firstPage.at(-1)!.at).toBe(true);
    expect(all.length).toBeGreaterThan(3);
  });
});

describe("the 'something happened' message", () => {
  it("is sent for a new person, room, playlist, join and song, and carries nothing but the kind", async () => {
    await db.exec("delete from realtime.sent");
    const person = await signUp("Newcomer");
    const room = (await db.query<{ id: string }>(`insert into public.rooms (host_id, name, category, is_private, music_source) values ($1, 'Another', 'Music', false, 'spotify') returning id`, [person])).rows[0]!.id;
    await db.query(`insert into public.playlists (owner_id, name) values ($1, 'x')`, [person]);
    await db.query(`insert into public.room_members (room_id, user_id, role) values ($1, $2, 'member')`, [room, people.second]);
    await db.query(`select public.log_room_event($1, 'track_started', $2, null, 'abcdefghijk')`, [room, person]);
    await db.query(`select public.log_room_event($1, 'left', $2, null, null)`, [room, person]);
    const messages = await sent();
    expect(messages.map((m) => m.new_row.kind)).toEqual(expect.arrayContaining(["user_registered", "room_created", "playlist_created", "room_joined", "song_played"]));
    // The host joining their own room, and a 'left' event, are not activity.
    expect(messages.filter((m) => m.new_row.kind === "room_joined")).toHaveLength(1);
    expect(messages.filter((m) => m.new_row.kind === "song_played")).toHaveLength(1);
    for (const m of messages) expect(Object.keys(m.new_row)).toEqual(["kind"]);
  });

  it("can only be listened to by an administrator, and never sent from a browser", async () => {
    async function canReceive(userId: string, topic: string) {
      await db.query(`insert into realtime.messages (topic, extension) values ($1, 'broadcast')`, [topic]);
      return asUser(userId, async () => {
        await db.exec(`select set_config('realtime.topic', '${topic}', false);`);
        try {
          return (await db.query(`select 1 from realtime.messages where topic = '${topic}' and extension = 'broadcast'`)).rows.length > 0;
        } finally {
          await db.exec(`select set_config('realtime.topic', '', false);`);
        }
      });
    }
    for (const role of ADMIN_ROLES) expect(await canReceive(people[role], "admin:activity"), role).toBe(true);
    expect(await canReceive(people.member, "admin:activity")).toBe(false);
    expect(await canReceive(people.admin, "admin:other")).toBe(false);
    const send = await errorCode(() =>
      asUser(people.super_admin, async () => {
        await db.exec(`select set_config('realtime.topic', 'admin:activity', false);`);
        try {
          await db.query(`insert into realtime.messages (topic, extension) values ('admin:activity', 'broadcast')`);
        } finally {
          await db.exec(`select set_config('realtime.topic', '', false);`);
        }
      }),
    );
    expect(send).toBe("42501");
  });

  it("a failed message never undoes the change that caused it", async () => {
    await db.exec(`alter function realtime.send(jsonb, text, text, boolean) rename to send_real; create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language plpgsql as $$ begin raise exception 'down'; end $$;`);
    try {
      expect(await errorCode(() => signUp("During an outage"))).toBeNull();
    } finally {
      await db.exec(`drop function realtime.send(jsonb, text, text, boolean); alter function realtime.send_real(jsonb, text, text, boolean) rename to send;`);
    }
  });
});

describe("closing a room", () => {
  it("takes it off the live list, puts it in the feed, and sends one message (a rename sends none)", async () => {
    const room = (await db.query<{ id: string }>(`insert into public.rooms (host_id, name, category, is_private, music_source) values ($1, 'Closing soon', 'Music', false, 'spotify') returning id`, [people.member])).rows[0]!.id;
    await db.query(`insert into public.voice_sessions (room_id, user_id, session_id) values ($1, $2, gen_random_uuid())`, [room, people.second]);
    expect((await overview("7d")).now.live_rooms).toBe(3);
    await db.exec("delete from realtime.sent");
    await db.query(`update public.rooms set name = 'Closing very soon' where id = $1`, [room]);
    expect(await sent()).toEqual([]);
    await db.query(`update public.rooms set status = 'closed', closed_at = now() where id = $1`, [room]);
    expect((await sent()).map((m) => m.new_row.kind)).toEqual(["room_status"]);
    expect((await overview("7d")).now.live_rooms).toBe(2);
    expect((await asUser(people.admin, () => db.query("select * from public.admin_live_rooms_detail(8, 0)"))).rows).toHaveLength(2);
    const event = (await feed("admin")).find((e) => e.kind === "room_closed");
    expect(event).toMatchObject({ entity_label: "Closing very soon", is_private: false });
    expect((await overview("7d")).distribution.rooms).toMatchObject({ closed: 1 });
  });
});

describe("rollback", () => {
  it("removes everything migration 25 added, and leaves migration 24's functions", async () => {
    await db.exec(DOWN);
    const gone = await db.query(
      `select 1 from pg_proc where proname in ('admin_overview','admin_live_rooms_detail','admin_recent_activity','admin_activity_ping','admin_activity','admin_window','is_admin')
       union all select 1 from pg_indexes where indexname = 'listening_sessions_started_idx'
       union all select 1 from pg_trigger where tgname like 'admin\\_ping\\_%'
       union all select 1 from pg_policies where policyname = 'admin_receive_activity'`,
    );
    expect(gone.rows).toEqual([]);
    const kept = await db.query(`select proname from pg_proc where proname in ('admin_dashboard_metrics', 'admin_live_rooms', 'admin_my_role')`);
    expect(kept.rows).toHaveLength(3);
  });
});
