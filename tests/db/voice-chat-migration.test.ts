/**
 * Tests the REAL migrations (profiles, rooms, friends, rooms-and-invitations,
 * the listening engine and migration 9, voice chat) in an embedded Postgres.
 * Proves: who can join voice and who cannot; one session per person with
 * take-over by a second tab; the capacity of 8; stale sessions disappearing;
 * that signals can only be sent between two people who are both in voice in the
 * same open room, are stamped with the real sender, and are validated and rate
 * limited; that leaving or closing a room ends voice; and who may receive the two
 * kinds of live message. Does NOT prove anything about a live Supabase project
 * (the real Realtime service, real WebRTC): see harness.ts and the Phase 7 report.
 */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { MIGRATIONS, createDb, harness } from "./harness";

let db: PGlite;
const { asUser, asAnon, errorCode, errorMessage, signUp } = harness(() => db);

let host: string;
let ana: string;
let ben: string;
let outsider: string;

beforeAll(async () => {
  db = await createDb([MIGRATIONS.profiles, MIGRATIONS.rooms, MIGRATIONS.friends, MIGRATIONS.invitations, MIGRATIONS.listening, MIGRATIONS.voice]);
});
beforeEach(async () => {
  host = await signUp("Host Person");
  ana = await signUp("Ana Person");
  ben = await signUp("Ben Person");
  outsider = await signUp("Outsider Person");
  await db.exec(`delete from realtime.sent`);
});
afterAll(async () => {
  await db.close();
});

const q = <T extends object>(userId: string, sql: string, params: unknown[] = []) =>
  asUser(userId, () => db.query<T>(sql, params));
const uuid = () => crypto.randomUUID();

async function createRoom(userId: string): Promise<string> {
  const result = await q<{ id: string }>(
    userId,
    `insert into public.rooms (host_id, name, category, is_private, music_source) values ($1, $2, 'Music', true, 'youtube') returning id`,
    [userId, `Room ${Math.random().toString(16).slice(2, 8)}`],
  );
  return result.rows[0]!.id;
}
async function seat(roomId: string, userId: string) {
  await db.query(`insert into public.room_members (room_id, user_id, role) values ($1, $2, 'member')`, [roomId, userId]);
}
/** A room with the host, Ana and Ben as members. */
async function room3() {
  const roomId = await createRoom(host);
  await seat(roomId, ana);
  await seat(roomId, ben);
  return roomId;
}

const join = (userId: string, roomId: string, session: string, muted = false, listenOnly = false) =>
  q(userId, `select public.join_voice($1, $2, $3, $4)`, [roomId, session, muted, listenOnly]);
const leave = (userId: string, roomId: string, session: string) => q(userId, `select public.leave_voice($1, $2)`, [roomId, session]);
const beat = async (userId: string, roomId: string, session: string) =>
  (await q<{ voice_heartbeat: boolean }>(userId, `select public.voice_heartbeat($1, $2)`, [roomId, session])).rows[0]!.voice_heartbeat;
const setState = async (userId: string, roomId: string, session: string, muted: boolean | null, listenOnly: boolean | null) =>
  (await q<{ update_voice_state: boolean }>(userId, `select public.update_voice_state($1, $2, $3, $4)`, [roomId, session, muted, listenOnly])).rows[0]!.update_voice_state;
const list = async (userId: string, roomId: string) =>
  (await q<{ user_id: string; session_id: string; muted: boolean; listen_only: boolean }>(userId, `select * from public.list_voice_participants($1)`, [roomId])).rows;
const signal = (userId: string, roomId: string, to: string, kind: string, data: unknown) =>
  q(userId, `select public.send_voice_signal($1, $2, $3, $4::jsonb)`, [roomId, to, kind, JSON.stringify(data)]);

async function sent(topic: string) {
  return (await db.query<{ event: string; new_row: Record<string, unknown> }>(`select event, new_row from realtime.sent where topic = $1 order by id`, [topic])).rows;
}
const ageSession = (roomId: string, userId: string, seconds: number) =>
  db.query(`update public.voice_sessions set last_seen_at = now() - ($3 || ' seconds')::interval where room_id = $1 and user_id = $2`, [roomId, userId, String(seconds)]);

describe("migration 9", () => {
  it("can be run again without errors", async () => {
    await expect(db.exec(MIGRATIONS.voice)).resolves.toBeDefined();
  });

  it("keeps working sessions when it is run again", async () => {
    const roomId = await room3();
    const session = uuid();
    await join(host, roomId, session);
    await db.exec(MIGRATIONS.voice);
    expect(await list(host, roomId)).toHaveLength(1);
  });

  it("gives visitors who are not signed in no access at all", async () => {
    for (const fn of ["join_voice(uuid, uuid, boolean, boolean)", "leave_voice(uuid, uuid)", "voice_heartbeat(uuid, uuid)", "update_voice_state(uuid, uuid, boolean, boolean)", "list_voice_participants(uuid)", "send_voice_signal(uuid, uuid, text, jsonb)"]) {
      const ok = await db.query<{ ok: boolean }>(`select has_function_privilege('anon', 'public.${fn}', 'execute') as ok`);
      expect(ok.rows[0]?.ok, fn).toBe(false);
    }
    expect(await asAnon(() => errorCode(() => db.query(`select * from public.voice_sessions`)))).toBe("42501");
  });

  it("keeps the internal helpers away from browsers", async () => {
    for (const fn of ["notify_voice_changed(uuid)", "voice_prune(uuid)", "end_voice_for_member()", "end_voice_for_closed_room()"]) {
      const ok = await db.query<{ ok: boolean }>(`select has_function_privilege('authenticated', 'public.${fn}', 'execute') as ok`);
      expect(ok.rows[0]?.ok, fn).toBe(false);
    }
  });

  it("does not let a browser write the sessions table directly", async () => {
    const roomId = await room3();
    expect(await errorCode(() => q(host, `insert into public.voice_sessions (room_id, user_id, session_id) values ($1, $2, $3)`, [roomId, host, uuid()]))).toBe("42501");
    await join(host, roomId, uuid());
    expect(await errorCode(() => q(host, `update public.voice_sessions set muted = true where room_id = $1`, [roomId]))).toBe("42501");
    expect(await errorCode(() => q(host, `delete from public.voice_sessions where room_id = $1`, [roomId]))).toBe("42501");
  });
});

describe("joining and leaving", () => {
  it("lets members join and shows them to each other", async () => {
    const roomId = await room3();
    const hostSession = uuid();
    const anaSession = uuid();
    await join(host, roomId, hostSession);
    await join(ana, roomId, anaSession, true, true);
    // Two joins in the same millisecond can get the same time stamp in the test database,
    // so make "the host was first" a fact instead of luck.
    await db.query(`update public.voice_sessions set joined_at = now() - interval '1 minute' where room_id = $1 and user_id = $2`, [roomId, host]);
    const seenByBen = await list(ben, roomId); // Ben is a member but not in voice: he can still see who is
    expect(seenByBen.map((row) => row.user_id)).toEqual([host, ana]);
    expect(seenByBen[1]).toMatchObject({ session_id: anaSession, muted: true, listen_only: true });
    expect(seenByBen[0]).toMatchObject({ session_id: hostSession, muted: false, listen_only: false });
  });

  it("refuses someone who is not in the room, and tells them nothing", async () => {
    const roomId = await room3();
    expect(await errorMessage(() => join(outsider, roomId, uuid()))).toContain("not_allowed");
    expect(await errorMessage(() => list(outsider, roomId))).toContain("not_allowed");
    // and the table itself shows an outsider nothing
    await join(host, roomId, uuid());
    expect((await q(outsider, `select room_id, user_id from public.voice_sessions`)).rows).toHaveLength(0);
    // a member sees the sessions, but never the private signal counters
    expect((await q(ana, `select room_id, user_id, session_id, muted from public.voice_sessions where room_id = $1`, [roomId])).rows).toHaveLength(1);
    expect(await errorCode(() => q(ana, `select signal_count from public.voice_sessions where room_id = $1`, [roomId]))).toBe("42501");
    expect(await errorCode(() => q(ana, `select last_seen_at from public.voice_sessions where room_id = $1`, [roomId]))).toBe("42501");
  });

  it("refuses joining a closed room", async () => {
    const roomId = await room3();
    await q(host, `select public.close_room($1)`, [roomId]);
    expect(await errorMessage(() => join(host, roomId, uuid()))).toContain("room_closed");
  });

  it("announces a join once, on the room's voice channel", async () => {
    const roomId = await room3();
    await join(host, roomId, uuid());
    const messages = await sent(`voice:${roomId}`);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ event: "changed" });
  });

  it("lets a person leave, and announces it", async () => {
    const roomId = await room3();
    const session = uuid();
    await join(host, roomId, session);
    await db.exec(`delete from realtime.sent`);
    await leave(host, roomId, session);
    expect(await list(host, roomId)).toHaveLength(0);
    expect(await sent(`voice:${roomId}`)).toHaveLength(1);
  });

  it("treats leaving when not in voice as nothing, with no announcement", async () => {
    const roomId = await room3();
    await leave(ana, roomId, uuid());
    expect(await sent(`voice:${roomId}`)).toHaveLength(0);
  });

  it("lets a second tab take over, and tells the first tab to leave", async () => {
    const roomId = await room3();
    const first = uuid();
    const second = uuid();
    await join(host, roomId, first);
    await join(host, roomId, second);
    expect(await list(host, roomId)).toEqual([expect.objectContaining({ user_id: host, session_id: second })]);
    expect(await beat(host, roomId, first)).toBe(false); // the old tab is refused: it must leave voice
    expect(await beat(host, roomId, second)).toBe(true);
    // the old tab cannot end the new session by leaving
    await leave(host, roomId, first);
    expect(await list(host, roomId)).toHaveLength(1);
    await leave(host, roomId, second);
    expect(await list(host, roomId)).toHaveLength(0);
  });

  it("allows 8 people in voice and refuses the 9th until someone leaves", async () => {
    const roomId = await createRoom(host);
    const people = [host];
    for (let n = 0; n < 8; n += 1) {
      const person = await signUp(`Guest ${n}`);
      await seat(roomId, person);
      people.push(person);
    }
    const sessions = people.map(() => uuid());
    for (let n = 0; n < 8; n += 1) await join(people[n]!, roomId, sessions[n]!);
    expect(await list(host, roomId)).toHaveLength(8);
    expect(await errorMessage(() => join(people[8]!, roomId, sessions[8]!))).toContain("voice_full");
    // a person who is already in can rejoin (take over) while the room is full
    await expect(join(people[0]!, roomId, uuid())).resolves.toBeDefined();
    await leave(people[1]!, roomId, sessions[1]!);
    await expect(join(people[8]!, roomId, sessions[8]!)).resolves.toBeDefined();
  });
});

describe("heartbeats and stale sessions", () => {
  it("keeps a session alive while it beats", async () => {
    const roomId = await room3();
    const session = uuid();
    await join(host, roomId, session);
    await ageSession(roomId, host, 30);
    expect(await beat(host, roomId, session)).toBe(true);
    expect(await list(ana, roomId)).toHaveLength(1);
  });

  it("removes a session that stopped beating, for whoever looks next, and announces it", async () => {
    const roomId = await room3();
    await join(host, roomId, uuid());
    await join(ana, roomId, uuid());
    await ageSession(roomId, ana, 120);
    await db.exec(`delete from realtime.sent`);
    const seen = await list(host, roomId);
    expect(seen.map((row) => row.user_id)).toEqual([host]);
    expect(await sent(`voice:${roomId}`)).toHaveLength(1);
    expect((await db.query(`select 1 from public.voice_sessions where room_id = $1 and user_id = $2`, [roomId, ana])).rows).toHaveLength(0);
  });

  it("tells a person whose session went stale that it is gone", async () => {
    const roomId = await room3();
    const session = uuid();
    await join(ana, roomId, session);
    await ageSession(roomId, ana, 120);
    await join(host, roomId, uuid()); // any join prunes
    expect(await beat(ana, roomId, session)).toBe(false);
  });

  it("frees a seat when a stale session is pruned at the capacity limit", async () => {
    const roomId = await createRoom(host);
    const people = [host];
    for (let n = 0; n < 8; n += 1) {
      const person = await signUp(`Guest ${n}`);
      await seat(roomId, person);
      people.push(person);
    }
    for (let n = 0; n < 8; n += 1) await join(people[n]!, roomId, uuid());
    await ageSession(roomId, people[3]!, 300);
    await expect(join(people[8]!, roomId, uuid())).resolves.toBeDefined();
  });
});

describe("muted and listening-only", () => {
  it("changes the state, announces only real changes, and ignores a stale session", async () => {
    const roomId = await room3();
    const session = uuid();
    await join(ana, roomId, session);
    await db.exec(`delete from realtime.sent`);
    expect(await setState(ana, roomId, session, true, null)).toBe(true);
    expect((await list(host, roomId))[0]).toMatchObject({ muted: true, listen_only: false });
    expect(await sent(`voice:${roomId}`)).toHaveLength(1);
    expect(await setState(ana, roomId, session, true, null)).toBe(true); // same again: no new announcement
    expect(await sent(`voice:${roomId}`)).toHaveLength(1);
    expect(await setState(ana, roomId, uuid(), false, null)).toBe(false); // not the current session
    expect((await list(host, roomId))[0]).toMatchObject({ muted: true });
  });
});

describe("sending signals", () => {
  async function twoInVoice() {
    const roomId = await room3();
    const hostSession = uuid();
    const anaSession = uuid();
    await join(host, roomId, hostSession);
    await join(ana, roomId, anaSession);
    await db.exec(`delete from realtime.sent`);
    return { roomId, hostSession, anaSession };
  }

  it("delivers to the other person's private topic, stamped with the real sender", async () => {
    const { roomId, hostSession, anaSession } = await twoInVoice();
    await signal(host, roomId, ana, "offer", { type: "offer", sdp: "v=0..." });
    const messages = await sent(`voice-signal:${roomId}:${ana}`);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ event: "signal" });
    expect(messages[0]!.new_row).toEqual({
      from: host,
      fromSession: hostSession,
      toSession: anaSession,
      kind: "offer",
      data: { type: "offer", sdp: "v=0..." },
    });
    // and nothing went anywhere else
    expect(await sent(`voice-signal:${roomId}:${host}`)).toHaveLength(0);
  });

  it("cannot be made to look like someone else sent it (the sender is never a parameter)", async () => {
    const { roomId } = await twoInVoice();
    await signal(host, roomId, ana, "answer", { type: "answer", sdp: "x", from: ben, fromSession: uuid() });
    const [message] = await sent(`voice-signal:${roomId}:${ana}`);
    expect(message!.new_row.from).toBe(host);
    // a spoofed "from" inside the data stays inside data, where the receiver never reads it as the sender
    expect((message!.new_row.data as Record<string, unknown>).from).toBe(ben);
  });

  it("accepts the four kinds, with the right shape for each", async () => {
    const { roomId } = await twoInVoice();
    await signal(host, roomId, ana, "offer", { sdp: "a" });
    await signal(host, roomId, ana, "answer", { sdp: "b" });
    await signal(host, roomId, ana, "candidates", [{ candidate: "c1" }, { candidate: "c2" }]);
    await signal(host, roomId, ana, "hangup", {});
    expect(await sent(`voice-signal:${roomId}:${ana}`)).toHaveLength(4);
  });

  it("refuses unknown kinds and the wrong shapes", async () => {
    const { roomId } = await twoInVoice();
    for (const [kind, data] of [
      ["explode", {}],
      ["offer", []],
      ["offer", "text"],
      ["answer", null],
      ["candidates", { candidate: "x" }],
      ["hangup", [1]],
    ] as const) {
      expect(await errorMessage(() => signal(host, roomId, ana, kind, data)), `${kind} ${JSON.stringify(data)}`).toContain("invalid_signal");
    }
    expect(await sent(`voice-signal:${roomId}:${ana}`)).toHaveLength(0);
  });

  it("refuses more than 25 candidates in one message and anything over 16 KB", async () => {
    const { roomId } = await twoInVoice();
    const many = Array.from({ length: 26 }, (_, n) => ({ candidate: `c${n}` }));
    expect(await errorMessage(() => signal(host, roomId, ana, "candidates", many))).toContain("invalid_signal");
    expect(await errorMessage(() => signal(host, roomId, ana, "offer", { sdp: "x".repeat(17_000) }))).toContain("signal_too_large");
    await expect(signal(host, roomId, ana, "offer", { sdp: "x".repeat(15_000) })).resolves.toBeDefined();
  });

  it("refuses a message to yourself", async () => {
    const { roomId } = await twoInVoice();
    expect(await errorMessage(() => signal(host, roomId, host, "offer", {}))).toContain("invalid_signal");
  });

  it("needs both people to be in voice", async () => {
    const roomId = await room3();
    await join(host, roomId, uuid());
    expect(await errorMessage(() => signal(host, roomId, ana, "offer", {}))).toContain("peer_not_in_voice");
    expect(await errorMessage(() => signal(ben, roomId, host, "offer", {}))).toContain("not_in_voice");
  });

  it("will not reach someone whose session has gone stale", async () => {
    const { roomId } = await twoInVoice();
    await ageSession(roomId, ana, 120);
    expect(await errorMessage(() => signal(host, roomId, ana, "offer", {}))).toContain("peer_not_in_voice");
  });

  it("refuses people outside the room, and messages to people outside it", async () => {
    const { roomId } = await twoInVoice();
    expect(await errorMessage(() => signal(outsider, roomId, ana, "offer", {}))).toContain("not_allowed");
    expect(await errorMessage(() => signal(host, roomId, outsider, "offer", {}))).toContain("peer_not_in_voice");
  });

  it("does not work across rooms", async () => {
    const one = await room3();
    const two = await room3();
    await join(host, one, uuid());
    await join(ana, two, uuid());
    expect(await errorMessage(() => signal(host, one, ana, "offer", {}))).toContain("peer_not_in_voice");
  });

  it("refuses after a room closes", async () => {
    const { roomId } = await twoInVoice();
    await q(host, `select public.close_room($1)`, [roomId]);
    expect(await errorMessage(() => signal(host, roomId, ana, "offer", {}))).toContain("room_closed");
  });

  it("limits each person to 600 signals a minute, then lets them continue in the next minute", async () => {
    const { roomId } = await twoInVoice();
    await q(host, `select public.send_voice_signal($1, $2, 'candidates', '[]'::jsonb) from generate_series(1, 600)`, [roomId, ana]);
    expect(await errorMessage(() => signal(host, roomId, ana, "candidates", []))).toContain("too_many_signals");
    // another person's budget is separate
    await expect(signal(ana, roomId, host, "candidates", [])).resolves.toBeDefined();
    await db.query(`update public.voice_sessions set signal_window_start = now() - interval '2 minutes' where room_id = $1 and user_id = $2`, [roomId, host]);
    await expect(signal(host, roomId, ana, "candidates", [])).resolves.toBeDefined();
  });
});

describe("leaving the room ends voice", () => {
  it("removes the session of someone who leaves or is removed, and announces it", async () => {
    const roomId = await room3();
    await join(ana, roomId, uuid());
    await join(host, roomId, uuid());
    await db.exec(`delete from realtime.sent`);
    await db.query(`delete from public.room_members where room_id = $1 and user_id = $2`, [roomId, ana]);
    expect((await list(host, roomId)).map((row) => row.user_id)).toEqual([host]);
    expect(await sent(`voice:${roomId}`)).toHaveLength(1);
  });

  it("removes everyone when the room closes", async () => {
    const roomId = await room3();
    await join(ana, roomId, uuid());
    await join(host, roomId, uuid());
    await db.exec(`delete from realtime.sent`);
    await q(host, `select public.close_room($1)`, [roomId]);
    expect((await db.query(`select 1 from public.voice_sessions where room_id = $1`, [roomId])).rows).toHaveLength(0);
    expect(await sent(`voice:${roomId}`)).toHaveLength(1);
  });

  it("removes sessions when the room is deleted", async () => {
    const roomId = await room3();
    await join(host, roomId, uuid());
    await db.query(`delete from public.rooms where id = $1`, [roomId]);
    expect((await db.query(`select 1 from public.voice_sessions where room_id = $1`, [roomId])).rows).toHaveLength(0);
  });
});

describe("who may receive the live messages", () => {
  async function receivable(userId: string, topic: string, extension = "broadcast") {
    await db.query(`insert into realtime.messages (topic, extension) values ($1, $2)`, [topic, extension]);
    return asUser(userId, async () => {
      await db.exec(`select set_config('realtime.topic', '${topic}', false);`);
      try {
        const result = await db.query(`select 1 from realtime.messages where topic = '${topic}' and extension = '${extension}'`);
        return result.rows.length > 0;
      } finally {
        await db.exec(`select set_config('realtime.topic', '', false);`);
      }
    });
  }

  it("lets members, and only members, receive a room's voice announcements", async () => {
    const roomId = await room3();
    expect(await receivable(host, `voice:${roomId}`)).toBe(true);
    expect(await receivable(ana, `voice:${roomId}`)).toBe(true);
    expect(await receivable(outsider, `voice:${roomId}`)).toBe(false);
  });

  it("lets a person receive ONLY the signals addressed to them", async () => {
    const roomId = await room3();
    expect(await receivable(ana, `voice-signal:${roomId}:${ana}`)).toBe(true);
    expect(await receivable(host, `voice-signal:${roomId}:${ana}`)).toBe(false); // another member cannot listen in
    expect(await receivable(ben, `voice-signal:${roomId}:${ana}`)).toBe(false);
    expect(await receivable(outsider, `voice-signal:${roomId}:${outsider}`)).toBe(false); // not a member of that room
  });

  it("stops a person who left the room from receiving", async () => {
    const roomId = await room3();
    expect(await receivable(ana, `voice-signal:${roomId}:${ana}`)).toBe(true);
    await db.query(`delete from public.room_members where room_id = $1 and user_id = $2`, [roomId, ana]);
    expect(await receivable(ana, `voice-signal:${roomId}:${ana}`)).toBe(false);
    expect(await receivable(ana, `voice:${roomId}`)).toBe(false);
  });

  it("ignores malformed topics and other message kinds", async () => {
    const roomId = await room3();
    for (const topic of [`voice:${roomId}:extra`, `voice-signal:${roomId}`, `voice-signal:${roomId}:${ana}:x`, `voice-signal:not-a-uuid:${ana}`, `voice:not-a-uuid`, `VOICE:${roomId}`]) {
      expect(await receivable(ana, topic), topic).toBe(false);
    }
    expect(await receivable(ana, `voice:${roomId}`, "presence")).toBe(false);
  });

  it("gives browsers no way to SEND on a voice channel", async () => {
    const result = await db.query<{ policyname: string }>(`select policyname from pg_policies where schemaname = 'realtime' and tablename = 'messages' and cmd = 'INSERT'`);
    // the only insert policy that exists is the older presence one; nothing for voice
    expect(result.rows.map((row) => row.policyname).filter((name) => name.startsWith("voice"))).toEqual([]);
    const withCheck = await db.query<{ with_check: string }>(`select with_check from pg_policies where schemaname = 'realtime' and tablename = 'messages' and cmd = 'INSERT'`);
    for (const row of withCheck.rows) expect(row.with_check).toContain("presence");
  });
});
