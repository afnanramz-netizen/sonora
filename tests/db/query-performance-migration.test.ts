/**
 * Tests the REAL query-performance migration (migration 20): it must give exactly the
 * same answers as the functions it replaces, only faster. Method: fill a database with
 * generated data (people, friends, rooms, chat, feed, listening, library), ask every
 * rewritten function a long list of questions as a dozen different people BEFORE the
 * migration, run the migration, ask again, and compare the answers one by one. The
 * speed itself is measured separately (docs/PHASE11B_DATABASE_PERFORMANCE.md).
 * Also proves the three new unread rules (counts stop at 100; a scan of one room does
 * not read the other rooms) and that the new indexes exist.
 * Does NOT prove anything about a live Supabase project (see harness.ts).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { loadData, roomId, uid } from "../perf/data";
import { createDb, harness } from "./harness";

const DIR = join(process.cwd(), "supabase/migrations");
const FILES = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort();
const NEW_FILE = "20261214320000_query_performance.sql";
const PERFORMANCE = readFileSync(join(DIR, NEW_FILE), "utf8");

const SIZE = { users: 400, rooms: 200, roomMessages: 60, dmMessages: 12 };
const PEOPLE = [1, 2, 7, 50, 99, 150, 199, 250, 300, 333, 399, 400].map((i) => uid(i));

let db: PGlite;
const { asUser, errorCode } = harness(() => db);

type Question = { name: string; sql: string; params?: unknown[] };
const shared: Question[] = [];
const byPerson = new Map<string, Question[]>();
const rooms = [roomId(2), roomId(8), roomId(14), roomId(31)];

beforeAll(async () => {
  db = await createDb(FILES.filter((f) => f !== NEW_FILE).map((f) => readFileSync(join(DIR, f), "utf8")));
  await loadData(db, SIZE);
  // Keep time from moving the answers between the two runs: sessions are either clearly live or clearly old.
  await db.exec(`
    update public.listening_sessions set last_beat_at = now() - interval '20 seconds' where room_id is not null and last_beat_at > now() - interval '5 minutes';
    update public.listening_sessions set last_beat_at = now() - interval '2 hours' where last_beat_at <= now() - interval '5 minutes' and last_beat_at > now() - interval '75 seconds' - interval '1 second';
  `);
  // Things the answers must treat correctly (each rewritten rule needs data that would show a mistake):
  // removed messages, closed rooms, rooms with different head-counts, people who joined twice in a day,
  // a pair with many shared friends and shared rooms, attachments in rooms and in direct messages.
  await db.exec(`
    set session_replication_role = replica;
    update public.messages set deleted_at = now() where seq % 37 = 0 or body in ('dm 2', 'dm 5');
    update public.rooms set status = 'closed', closed_at = now() where id in (select perf.rid(n) from generate_series(3, 40, 3) n);
    insert into public.room_members (room_id, user_id, role, joined_at)
      select perf.rid(n), perf.uid(1 + ((n * 31 + k * 17) % ${SIZE.users})), 'member', now() - (k || ' hours')::interval
        from generate_series(1, ${SIZE.rooms}) n, generate_series(1, 15) k where n % 7 = 0 on conflict do nothing;
    insert into public.room_events (room_id, kind, actor_id, subject_id, created_at)
      select perf.rid(n), 'joined', perf.uid(1 + (n % 90)), perf.uid(1 + (n % 90)), now() - (k || ' minutes')::interval from generate_series(1, ${SIZE.rooms}) n, generate_series(1, 3) k where n % 5 = 0;
    insert into public.room_events (room_id, kind, actor_id, subject_id, created_at)
      select perf.rid(n), 'joined', perf.uid(100 + k), perf.uid(100 + k), now() - (k || ' minutes')::interval from generate_series(1, ${SIZE.rooms}) n, generate_series(1, 6) k where n % 9 = 0;
    delete from public.friendships where (requester_id = perf.uid(99) or addressee_id = perf.uid(99) or requester_id = perf.uid(101) or addressee_id = perf.uid(101)) and (requester_id between perf.uid(201) and perf.uid(208) or addressee_id between perf.uid(201) and perf.uid(208));
    insert into public.friendships (requester_id, addressee_id, status, responded_at)
      select perf.uid(m), perf.uid(x), 'accepted', now() from generate_series(201, 208) m, (values (99), (101)) v(x);
    update public.user_privacy set profile_visibility = 'everyone' where user_id = perf.uid(101);
    delete from public.friendships where least(requester_id, addressee_id) = least(perf.uid(99), perf.uid(101)) and greatest(requester_id, addressee_id) = greatest(perf.uid(99), perf.uid(101));
    delete from public.user_follows where follower_id = perf.uid(99) and followee_id = perf.uid(101);
    delete from public.user_blocks where (blocker_id = perf.uid(99) and blocked_id = perf.uid(101)) or (blocker_id = perf.uid(101) and blocked_id = perf.uid(99));
    insert into public.room_members (room_id, user_id, role) select perf.rid(n), perf.uid(x), 'member' from (values (4), (8), (10), (14)) r(n), (values (99), (101)) v(x) on conflict do nothing;
    insert into public.message_attachments (message_id, uploader_id, room_id, storage_path, file_name, mime_type, size_bytes, status, verified_at)
      select m.id, m.sender_id, m.room_id, 'room/' || m.room_id || '/' || m.sender_id || '/' || m.id || '.png', 'beats-cover-' || m.seq || '.png', 'image/png', 100, 'ready', now()
        from public.messages m where m.room_id is not null and m.seq % 211 = 0;
    insert into public.message_attachments (message_id, uploader_id, conversation_id, storage_path, file_name, mime_type, size_bytes, status, verified_at)
      select m.id, m.sender_id, m.conversation_id, 'dm/' || m.conversation_id || '/' || m.sender_id || '/' || m.id || '.png', 'voice-note-' || m.seq || '.png', 'image/png', 100, 'ready', now()
        from public.messages m where m.conversation_id is not null and m.seq % 53 = 0;
    reset session_replication_role;
    analyze;
  `);

  for (const room of rooms) {
    shared.push({ name: `search in room ${room}`, sql: `select public.search_messages('lo-fi', $1, null, null, 20)`, params: [room] });
    shared.push({ name: `search by file name in ${room}`, sql: `select public.search_messages('beats-cover', $1, null, null, 20)`, params: [room] });
  }
  for (const word of ["lo-fi", "message 1", "beats", "dm 3", "dm 2", "voice-note", "zzz-nothing", "50%"]) {
    shared.push({ name: `search everywhere '${word}'`, sql: `select public.search_messages($1, null, null, null, 20)`, params: [word] });
    shared.push({ name: `search everywhere '${word}' limit 3`, sql: `select public.search_messages($1, null, null, null, 3)`, params: [word] });
    shared.push({ name: `search everywhere '${word}' before 5000`, sql: `select public.search_messages($1, null, null, 5000, 10)`, params: [word] });
  }
  shared.push({ name: "summary", sql: `select public.get_chat_summary()` });
  for (const sort of ["newest", "active", "trending", "listening", "unknown"]) {
    for (const [offset, limit] of [[0, 12], [0, 24], [24, 24], [96, 24], [5000, 5]]) {
      shared.push({ name: `rooms ${sort} ${offset}/${limit}`, sql: `select to_jsonb(d) from public.discover_rooms(null, null, $1, $2, $3, null, null) d`, params: [sort, limit, offset] });
    }
    shared.push({ name: `rooms ${sort} search`, sql: `select to_jsonb(d) from public.discover_rooms('jazz', null, $1, 24, 0, null, null) d`, params: [sort] });
    shared.push({ name: `rooms ${sort} tag`, sql: `select to_jsonb(d) from public.discover_rooms(null, null, $1, 24, 0, null, 'lo-fi') d`, params: [sort] });
    shared.push({ name: `rooms ${sort} category and source`, sql: `select to_jsonb(d) from public.discover_rooms(null, 'spotify', $1, 24, 0, 'Chill', null) d`, params: [sort] });
  }
  for (const [query, genre, limit, offset] of [
    [null, null, 12, 0], [null, null, 24, 0], [null, null, 12, 12], [null, null, 12, 600],
    ["user_1", null, 12, 0], ["USER_1", null, 12, 0], ["User 2", null, 24, 0], ["%", null, 12, 0], ["user_", null, 12, 24],
    [null, "jazz", 12, 0], [null, "Lo-Fi", 24, 0], ["user_3", "rock", 12, 0], [null, "nothing-like-this", 12, 0],
  ] as const) {
    shared.push({ name: `people ${query ?? "-"} ${genre ?? "-"} ${limit}/${offset}`, sql: `select public.discover_people($1, $2, $3, $4)`, params: [query, genre, limit, offset] });
  }

  // Questions that depend on who is asking: inside one of MY rooms or conversations (these need the person to be in them).
  for (const person of PEOPLE) {
    const myRoom = (await db.query<{ room_id: string }>(`select m.room_id from public.room_members m join public.rooms r on r.id = m.room_id and r.status = 'open' where m.user_id = $1 order by m.joined_at, m.room_id limit 1`, [person])).rows[0]?.room_id;
    const myConversation = (await db.query<{ conversation_id: string }>(`select conversation_id from public.conversation_participants where user_id = $1 order by conversation_id limit 1`, [person])).rows[0]?.conversation_id;
    const list: Question[] = [];
    if (myRoom) {
      const lofi = (await db.query<{ seq: string }>(`select max(seq) as seq from public.messages where room_id = $1 and body like '%lo-fi%' and deleted_at is null`, [myRoom])).rows[0]!.seq;
      list.push(
        { name: "search my room", sql: `select public.search_messages('message', $1, null, null, 20)`, params: [myRoom] },
        { name: "search my room, 3 at a time", sql: `select public.search_messages('message', $1, null, null, 3)`, params: [myRoom] },
        { name: "search my room, before the newest lo-fi", sql: `select public.search_messages('lo-fi', $1, null, $2::bigint, 10)`, params: [myRoom, lofi] },
        { name: "search my room, from the newest lo-fi's number on", sql: `select public.search_messages('lo-fi', $1, null, ($2::bigint + 1), 10)`, params: [myRoom, lofi] },
        { name: "search my room for a file", sql: `select public.search_messages('beats-cover', $1, null, null, 20)`, params: [myRoom] },
        { name: "search my room (conversation words)", sql: `select public.search_messages('dm', $1, null, null, 20)`, params: [myRoom] },
      );
    }
    if (myConversation) {
      const dm = (await db.query<{ seq: string }>(`select max(seq) as seq from public.messages where conversation_id = $1 and body like 'dm %' and deleted_at is null`, [myConversation])).rows[0]!.seq;
      list.push(
        { name: "search my conversation", sql: `select public.search_messages('dm', null, $1, null, 20)`, params: [myConversation] },
        { name: "search my conversation, 3 at a time", sql: `select public.search_messages('dm', null, $1, null, 3)`, params: [myConversation] },
        { name: "search my conversation for removed messages", sql: `select public.search_messages('dm 2', null, $1, null, 20)`, params: [myConversation] },
        { name: "search my conversation before its newest", sql: `select public.search_messages('dm', null, $1, $2::bigint, 10)`, params: [myConversation, dm] },
        { name: "search my conversation for a file", sql: `select public.search_messages('voice-note', null, $1, null, 20)`, params: [myConversation] },
        { name: "search my conversation (room words)", sql: `select public.search_messages('message', null, $1, null, 20)`, params: [myConversation] },
      );
    }
    byPerson.set(person, list);
  }
}, 300_000);
afterAll(async () => {
  await db.close();
});

const questionsFor = (person: string): Question[] => [...shared, ...(byPerson.get(person) ?? [])];

async function ask(person: string, question: Question): Promise<string> {
  await db.query(`delete from public.chat_budget`); // limits are not what is being compared
  try {
    const result = await asUser(person, () => db.query<Record<string, unknown>>(question.sql, question.params ?? []));
    return JSON.stringify(result.rows.map((row) => Object.values(row)[0]));
  } catch (error) {
    return `ERROR ${(error as { code?: string }).code ?? (error as Error).message}`;
  }
}

describe("migration 20 gives the same answers as the functions it replaces", () => {
  const before = new Map<string, string>();

  it("asks every question before the migration", async () => {
    for (const person of PEOPLE) for (const question of questionsFor(person)) before.set(`${person}|${question.name}`, await ask(person, question));
    expect(before.size).toBe(PEOPLE.reduce((n, person) => n + questionsFor(person).length, 0));
    // The questions really do return things (an empty answer everywhere would prove nothing).
    const filled = [...before.values()].filter((answer) => answer.length > 40 && !answer.startsWith("ERROR"));
    expect(filled.length).toBeGreaterThan(before.size * 0.45);
  }, 600_000);

  it("runs twice without error", async () => {
    await expect(db.exec(PERFORMANCE)).resolves.toBeDefined();
    await expect(db.exec(PERFORMANCE)).resolves.toBeDefined();
  });

  it("asks them all again, and every answer is the same", async () => {
    const differences: string[] = [];
    let compared = 0;
    for (const person of PEOPLE) {
      for (const question of questionsFor(person)) {
        const now = await ask(person, question);
        compared += 1;
        if (now !== before.get(`${person}|${question.name}`)) differences.push(`${question.name} as ${person.slice(-4)}`);
      }
    }
    expect(differences).toEqual([]);
    expect(compared).toBeGreaterThan(1100);
  }, 600_000);
});

describe("what changed on purpose", () => {
  const me = uid(7);

  it("counts at most 100 unread per room and per conversation", async () => {
    const room = (await db.query<{ id: string }>(`select room_id as id from public.room_members where user_id = $1 limit 1`, [me])).rows[0]!.id;
    await db.query(`update public.chat_room_state set last_read_seq = 0 where user_id = $1`, [me]);
    await db.query(`delete from public.chat_room_state where room_id = $1 and user_id = $2`, [room, me]);
    // Make the room's history longer than 100 and the reader behind: with no read record, "unread" is what came after joining.
    await db.query(`update public.room_members set joined_at = now() - interval '1000 days' where room_id = $1 and user_id = $2`, [room, me]);
    await db.query(`set session_replication_role = replica`);
    await db.query(`insert into public.messages (room_id, sender_id, body, created_at, kind) select $1, $2, 'x' || n, now() - (n || ' seconds')::interval, 'text' from generate_series(1, 150) n`, [room, uid(399)]);
    await db.query(`reset session_replication_role`);
    const summary = await asUser(me, async () => (await db.query<{ s: { rooms: { roomId: string; unread: number }[]; directUnread: number } }>(`select public.get_chat_summary() as s`)).rows[0]!.s);
    const entry = summary.rooms.find((r) => r.roomId === room);
    expect(entry?.unread).toBe(100);
    for (const r of summary.rooms) expect(r.unread).toBeLessThanOrEqual(100);
    expect(summary.directUnread).toBeGreaterThanOrEqual(0);
  });

  it("counts unread exactly as 'the number of unread messages, up to 100, per room and per conversation' (checked against a plain, slow count)", async () => {
    const other = uid(399);
    const conversation = (await db.query<{ conversation_id: string }>(`select conversation_id from public.conversation_participants where user_id = $1 limit 1`, [me])).rows[0]!.conversation_id;
    await db.query(`update public.conversation_participants set last_read_seq = 0 where conversation_id = $1 and user_id = $2`, [conversation, me]);
    await db.query(`set session_replication_role = replica`);
    await db.query(`insert into public.messages (conversation_id, sender_id, body, created_at, kind) select $1, $2, 'y' || n, now() - (n || ' seconds')::interval, 'text' from generate_series(1, 130) n`, [conversation, other]);
    await db.query(`reset session_replication_role`);
    const summary = await asUser(me, async () => (await db.query<{ s: { rooms: { roomId: string; unread: number }[]; directUnread: number } }>(`select public.get_chat_summary() as s`)).rows[0]!.s);
    const expectedDirect = (
      await db.query<{ n: string }>(
        `select coalesce(sum(least(c.n, 100)), 0) as n from (
           select (select count(*) from public.messages m where m.conversation_id = cp.conversation_id and m.seq > cp.last_read_seq and m.sender_id <> $1 and m.deleted_at is null) as n
             from public.conversation_participants cp where cp.user_id = $1) c`,
        [me],
      )
    ).rows[0]!.n;
    expect(Number(summary.directUnread)).toBe(Number(expectedDirect));
    expect(Number(summary.directUnread)).toBeGreaterThanOrEqual(100);
    const expectedRooms = (
      await db.query<{ room_id: string; n: string }>(
        `select rm.room_id, least((select count(*) from public.messages m where m.room_id = rm.room_id and m.seq > public.chat_room_read_seq(rm.room_id, $1) and m.sender_id <> $1 and m.deleted_at is null), 100) as n
           from public.room_members rm join public.rooms r on r.id = rm.room_id and r.status = 'open' where rm.user_id = $1`,
        [me],
      )
    ).rows
      .filter((r) => Number(r.n) > 0)
      .map((r) => `${r.room_id}:${r.n}`)
      .sort();
    expect(summary.rooms.map((r) => `${r.roomId}:${r.unread}`).sort()).toEqual(expectedRooms);
  });

  it("creates the three indexes that make deleting an account cheap, and replaces the partial feed index with a full one", async () => {
    const names = (await db.query<{ indexname: string }>(`select indexname from pg_indexes where schemaname = 'public' and indexname in ('messages_pinned_by_idx', 'notifications_actor_idx', 'activity_events_actor_all_idx', 'activity_events_actor_idx')`)).rows.map((r) => r.indexname).sort();
    expect(names).toEqual(["activity_events_actor_all_idx", "messages_pinned_by_idx", "notifications_actor_idx"]);
  });

  it("keeps who may call what: the rewritten functions are still for signed-in people only", async () => {
    for (const fn of ["search_messages(text, uuid, uuid, bigint, integer)", "get_chat_summary()", "discover_rooms(text, text, text, integer, integer, text, text)", "discover_people(text, text, integer, integer)"]) {
      const row = (await db.query<{ a: boolean; n: boolean }>(`select has_function_privilege('authenticated', 'public.${fn}', 'execute') as a, has_function_privilege('anon', 'public.${fn}', 'execute') as n`)).rows[0]!;
      expect(row, fn).toEqual({ a: true, n: false });
    }
    expect(await errorCode(() => db.query(`select public.get_chat_summary()`))).not.toBeNull(); // the owner without a login: refused
  });
});
