/**
 * Measures SONORA's own database functions and the table reads the app makes, on
 * generated data (Phase 11B). For every call: one warm-up, then the median of five
 * runs, as a signed-in person (so Row Level Security is in the timing). Writes a
 * table to the console and, when PERF_OUT is set, to that file.
 *
 * What it proves and what it does not: it is real Postgres (the same planner) running
 * the real functions on realistic volumes, so it finds work that grows with the data
 * (scans, nested loops). It is one connection on one laptop, so the absolute numbers are
 * NOT what Supabase will show; compare numbers with each other, not with a promise.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createDb, harness } from "../db/harness";
import { loadData, sizeFromEnv, uid } from "./data";

const DIR = join(process.cwd(), "supabase/migrations");
const size = sizeFromEnv();
let db: PGlite;
const { asUser } = harness(() => db);

type Row = { name: string; ms: number; rows: string; note: string };
const results: Row[] = [];

async function median(run: () => Promise<unknown>, runs = 5): Promise<number> {
  await run(); // warm-up (plans, caches)
  const times: number[] = [];
  for (let i = 0; i < runs; i += 1) {
    const start = performance.now();
    await run();
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  return times[Math.floor(times.length / 2)]!;
}

async function measure(name: string, user: string, sql: string, params: unknown[] = []) {
  try {
    let last: unknown;
    const ms = await median(async () => {
      const result = await asUser(user, () => db.query(sql, params));
      last = result.rows;
      await db.exec(`delete from public.chat_budget`); // limits must not get in the way of timing
    });
    const rows = last as Record<string, unknown>[];
    const text = rows.length === 1 ? JSON.stringify(Object.values(rows[0]!)[0] ?? null) : JSON.stringify(rows);
    results.push({ name, ms: Math.round(ms * 10) / 10, rows: rows.length === 1 ? `${text.length} chars` : `${rows.length} rows`, note: "" });
  } catch (error) {
    results.push({ name, ms: -1, rows: "", note: (error as Error).message.slice(0, 90) });
  }
}

beforeAll(async () => {
  const started = performance.now();
  db = await createDb(readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort().map((f) => readFileSync(join(DIR, f), "utf8")));
  const counts = await loadData(db, size);
  const seconds = Math.round((performance.now() - started) / 100) / 10;
  console.log(`generated ${JSON.stringify(size)} in ${seconds}s`);
  console.log("rows:", JSON.stringify(counts));
  if (process.env.PERF_OUT) writeFileSync(`${process.env.PERF_OUT}.counts.json`, JSON.stringify({ size, seconds, counts }, null, 2));
}, 1_800_000);
afterAll(async () => {
  await db.close();
});

describe("hot paths on generated data", () => {
  it("measures every hot function", async () => {
    const U = size.users;
    // Five people: first, middle, last and two in between; a host of a public room each.
    const people = [1, Math.floor(U / 7), Math.floor(U / 3), Math.floor(U / 2), U - 1].map((i) => uid(i));
    const me = people[2]!;
    const myUsername = `user_${Math.floor(U / 3)}`;
    const hostedRoom = (await db.query<{ id: string }>(`select id from public.rooms where host_id = $1 and not is_private limit 1`, [me])).rows[0]?.id
      ?? (await db.query<{ id: string }>(`select id from public.rooms where not is_private limit 1`)).rows[0]!.id;
    const roomHost = (await db.query<{ host_id: string }>(`select host_id from public.rooms where id = $1`, [hostedRoom])).rows[0]!.host_id;
    const conv = (await db.query<{ id: string }>(`select id from public.conversations where user_a = $1 or user_b = $1 limit 1`, [me])).rows[0]!.id;
    const friend = (await db.query<{ u: string }>(`select username as u from public.profiles where id = (select case when requester_id = $1 then addressee_id else requester_id end from public.friendships where (requester_id = $1 or addressee_id = $1) and status = 'accepted' limit 1)`, [me])).rows[0]?.u ?? "user_2";
    const stranger = "user_" + (Math.floor(U / 3) + 17);

    for (const [index, person] of people.entries()) {
      await measure(`get_chat_summary (person ${index + 1})`, person, `select public.get_chat_summary()`);
    }
    await measure("list_notifications 30", me, `select public.list_notifications(30, null)`);
    await measure("list_conversations 50", me, `select public.list_conversations(null, 50)`);
    await measure("list_conversations search", me, `select public.list_conversations('user_1', 50)`);
    await measure("list_room_messages 30", roomHost, `select public.list_room_messages($1, null, 30)`, [hostedRoom]);
    await measure("list_direct_messages 30", me, `select public.list_direct_messages($1, null, 30)`, [conv]);
    await measure("search_messages in a room", roomHost, `select public.search_messages('lo-fi', $1, null, null, 20)`, [hostedRoom]);
    await measure("search_messages in a conversation", me, `select public.search_messages('dm 1', null, $1, null, 20)`, [conv]);
    await measure("search_messages everywhere", me, `select public.search_messages('lo-fi', null, null, null, 20)`);
    await measure("list_shared_files (room)", roomHost, `select public.list_shared_files($1, null, null, 20)`, [hostedRoom]);
    await measure("get_feed all", me, `select public.get_feed('all', 20, null, null)`);
    await measure("get_feed friends", me, `select public.get_feed('friends', 20, null, null)`);
    await measure("get_feed rooms", me, `select public.get_feed('rooms', 20, null, null)`);
    await measure("get_feed achievements", me, `select public.get_feed('achievements', 20, null, null)`);
    await measure("get_listening_now", me, `select public.get_listening_now()`);
    await measure("discover_rooms newest", me, `select * from public.discover_rooms(null, null, 'newest', 24, 0, null, null)`);
    await measure("discover_rooms popular", me, `select * from public.discover_rooms(null, null, 'active', 24, 0, null, null)`);
    await measure("discover_rooms trending", me, `select * from public.discover_rooms(null, null, 'trending', 24, 0, null, null)`);
    await measure("discover_rooms listening now", me, `select * from public.discover_rooms(null, null, 'listening', 24, 0, null, null)`);
    await measure("discover_rooms search 'jazz'", me, `select * from public.discover_rooms('jazz', null, 'newest', 24, 0, null, null)`);
    await measure("discover_rooms tag filter", me, `select * from public.discover_rooms(null, null, 'newest', 24, 0, null, 'jazz')`);
    await measure("discover_rooms page 10", me, `select * from public.discover_rooms(null, null, 'newest', 24, 216, null, null)`);
    await measure("list_room_tags", me, `select public.list_room_tags(20)`);
    await measure("get_room_community", roomHost, `select public.get_room_community($1)`, [hostedRoom]);
    await measure("list_open_rooms 12", me, `select * from public.list_open_rooms(12)`);
    await measure("discover_people (suggestions)", me, `select public.discover_people(null, null, 12, 0)`);
    await measure("discover_people search name", me, `select public.discover_people('user_12', null, 12, 0)`);
    await measure("discover_people genre", me, `select public.discover_people(null, 'jazz', 12, 0)`);
    await measure("get_profile (friend)", me, `select public.get_profile($1)`, [friend]);
    await measure("get_profile (stranger)", me, `select public.get_profile($1)`, [stranger]);
    await measure("get_profile (self)", me, `select public.get_profile($1)`, [myUsername]);
    await measure("get_listening_summary 30 days", me, `select public.get_listening_summary(current_date - 29, current_date)`);
    await measure("get_listening_summary 365 days", me, `select public.get_listening_summary(current_date - 364, current_date)`);
    await measure("get_my_achievements (evaluates)", me, `select public.get_my_achievements()`);
    await measure("get_unseen_achievements", me, `select public.get_unseen_achievements()`);
    await measure("list_friendships", me, `select * from public.list_friendships()`);
    await measure("list_my_invitations", me, `select * from public.list_my_invitations()`);
    await measure("list_room_members", roomHost, `select * from public.list_room_members($1)`, [hostedRoom]);
    await measure("list_my_follows followers", me, `select public.list_my_follows('followers')`);
    await measure("list_my_follows following", me, `select public.list_my_follows('following')`);
    await measure("list_blocks", me, `select * from public.list_blocks()`);
    await measure("get_my_privacy", me, `select public.get_my_privacy()`);
    // Phase 12B: the account functions. The download is measured for a typical person and for the person who wrote the most messages.
    const busiest = (await db.query<{ sender_id: string }>(`select sender_id from public.messages group by sender_id order by count(*) desc limit 1`)).rows[0]!.sender_id;
    await measure("export_my_data (typical person)", me, `select public.export_my_data()`);
    await measure("export_my_data (busiest writer)", busiest, `select public.export_my_data()`);
    await measure("my_storage_objects (typical person)", me, `select public.my_storage_objects(0, 500)`);
    await measure("touch_presence", me, `select public.touch_presence()`);
    // The reads the web app makes straight on tables (Row Level Security applies).
    await measure("table: my rooms (room_members + rooms)", me, `select r.id, r.name, m.role from public.room_members m join public.rooms r on r.id = m.room_id where m.user_id = $1 order by m.joined_at desc limit 50`, [me]);
    await measure("table: rooms visible to me (count)", me, `select count(*) from public.rooms`);
    await measure("table: a room by id", roomHost, `select * from public.rooms where id = $1`, [hostedRoom]);
    await measure("table: liked tracks page", me, `select * from public.user_liked_tracks where user_id = $1 order by created_at desc, id desc limit 20`, [me]);
    await measure("table: recently played", me, `select * from public.user_recently_played where user_id = $1 order by played_at desc limit 20`, [me]);
    await measure("table: my playlists", me, `select * from public.playlists where owner_id = $1 order by updated_at desc limit 50`, [me]);
    await measure("table: a playlist's tracks", me, `select t.* from public.playlist_tracks t join public.playlists p on p.id = t.playlist_id where p.owner_id = $1 order by p.updated_at desc, t.position limit 12`, [me]);
    await measure("table: friendships mine", me, `select * from public.friendships where requester_id = $1 or addressee_id = $1`, [me]);
    await measure("table: room queue", roomHost, `select * from public.room_queue_items where room_id = $1 order by sort_key, created_at, id`, [hostedRoom]);

    // Deleting a room or a person cascades through many tables: time it, then undo.
    for (const [name, sql, params] of [
      ["cascade: delete a room", `delete from public.rooms where id = $1`, [hostedRoom]],
      ["cascade: delete a person", `delete from auth.users where id = $1`, [me]],
    ] as const) {
      try {
        await db.exec("begin");
        const start = performance.now();
        await db.query(sql, [...params]);
        const ms = performance.now() - start;
        await db.exec("rollback");
        results.push({ name, ms: Math.round(ms * 10) / 10, rows: "", note: "single run" });
      } catch (error) {
        await db.exec("rollback").catch(() => {});
        results.push({ name, ms: -1, rows: "", note: (error as Error).message.slice(0, 90) });
      }
    }

    // Phase 12B: the whole "Delete account" function (its checks, the cascade, the clean-up), once each, for a light person, a typical one,
    // the person who hosts the most rooms and the person who wrote the most messages. Supabase stops a browser's database call after
    // 8 seconds, so anything near that would fail for real people. Single runs, undone afterwards.
    const biggestHost = (await db.query<{ host_id: string }>(`select host_id from public.rooms group by host_id order by count(*) desc limit 1`)).rows[0]!.host_id;
    for (const [label, person] of [
      ["light person", uid(U - 1)],
      ["typical person", me],
      ["host of the most rooms", biggestHost],
      ["writer of the most messages", busiest],
    ] as const) {
      try {
        const username = (await db.query<{ username: string }>(`select username from public.profiles where id = $1`, [person])).rows[0]!.username;
        await db.exec("begin");
        await db.query(`update auth.users set last_sign_in_at = now() where id = $1`, [person]);
        await db.query(`delete from public.chat_budget`);
        const start = performance.now();
        await asUser(person, () => db.query(`select public.delete_my_account($1)`, [username]));
        const ms = performance.now() - start;
        await db.exec("rollback");
        results.push({ name: `delete_my_account (${label})`, ms: Math.round(ms * 10) / 10, rows: "", note: "single run" });
      } catch (error) {
        await db.exec("rollback").catch(() => {});
        results.push({ name: `delete_my_account (${label})`, ms: -1, rows: "", note: (error as Error).message.slice(0, 90) });
      }
    }

    const sorted = [...results].sort((a, b) => b.ms - a.ms);
    const text = ["| call | ms | answer | note |", "| --- | ---: | --- | --- |", ...sorted.map((r) => `| ${r.name} | ${r.ms} | ${r.rows} | ${r.note} |`)].join("\n");
    console.log("\n" + text + "\n");
    if (process.env.PERF_OUT) writeFileSync(process.env.PERF_OUT, text);
    expect(results.length).toBeGreaterThan(40);
    expect(results.filter((r) => r.ms < 0).map((r) => `${r.name}: ${r.note}`)).toEqual([]);

    // Budgets for the things Phase 11B fixed, at the default size (3,000 people). Generous (about three times
    // what a laptop measured after the fix) so a slow machine does not fail them, but far below what these
    // calls cost before the fix, so a change that makes them grow with the whole database again does.
    // (Before the fix, at this size: search 333 ms, unread summary 70 to 90 ms, suggestions 281 ms, deleting a person 69 ms.)
    if (size.users === 3000) {
      const budgets: [string, number][] = [
        ["search_messages everywhere", 60],
        ["get_chat_summary (person 1)", 30],
        ["get_chat_summary (person 2)", 30],
        ["get_chat_summary (person 3)", 30],
        ["get_chat_summary (person 4)", 30],
        ["get_chat_summary (person 5)", 30],
        ["discover_people (suggestions)", 150],
        ["discover_people genre", 120],
        ["discover_rooms newest", 40],
        ["discover_rooms page 10", 40],
        ["cascade: delete a person", 45],
        // Phase 12B. Supabase stops a browser's database call after 8,000 ms; these are far below that, and a change that makes
        // them grow with the whole database would show here.
        ["export_my_data (typical person)", 60],
        ["export_my_data (busiest writer)", 60],
        ["delete_my_account (host of the most rooms)", 150],
        ["delete_my_account (writer of the most messages)", 150],
        ["delete_my_account (typical person)", 100],
      ];
      for (const [name, limit] of budgets) {
        const row = results.find((r) => r.name === name);
        expect(row, name).toBeDefined();
        expect(row!.ms, `${name} took ${row!.ms} ms, budget ${limit} ms`).toBeLessThan(limit);
      }
    }
  });
});
