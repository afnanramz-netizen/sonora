/**
 * Tests the REAL migrations (profiles, rooms, friends, rooms-and-invitations, the
 * listening engine, voice chat and migration 10, screen sharing) in an embedded
 * Postgres. Proves: who can present and who cannot; one presenter per room with
 * take-over by the same person's other tab; a stale share disappearing; a host or
 * moderator ending someone's share; that signals only travel between the presenter
 * and ONE other member, in the allowed direction, stamped with the real sender,
 * validated and rate limited per person; that leaving or closing a room ends the
 * share; and who may receive the two kinds of live message. Does NOT prove
 * anything about a live Supabase project (the real Realtime service, real WebRTC):
 * see harness.ts and the Phase 8 report.
 */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { MIGRATIONS, createDb, harness } from "./harness";

let db: PGlite;
const { asUser, asAnon, errorCode, signUp } = harness(() => db);

let host: string;
let ana: string;
let ben: string;
let outsider: string;

beforeAll(async () => {
  db = await createDb([MIGRATIONS.profiles, MIGRATIONS.rooms, MIGRATIONS.friends, MIGRATIONS.invitations, MIGRATIONS.listening, MIGRATIONS.voice, MIGRATIONS.screen]);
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

const q = <T extends object>(userId: string, sql: string, params: unknown[] = []) => asUser(userId, () => db.query<T>(sql, params));
const uuid = () => crypto.randomUUID();

async function createRoom(userId: string): Promise<string> {
  const result = await q<{ id: string }>(
    userId,
    `insert into public.rooms (host_id, name, category, is_private, music_source) values ($1, $2, 'Music', true, 'youtube') returning id`,
    [userId, `Room ${Math.random().toString(16).slice(2, 8)}`],
  );
  return result.rows[0]!.id;
}
async function seat(roomId: string, userId: string, role = "member") {
  await db.query(`insert into public.room_members (room_id, user_id, role) values ($1, $2, $3)`, [roomId, userId, role]);
}
/** A room with the host, Ana and Ben as members. */
async function room3() {
  const roomId = await createRoom(host);
  await seat(roomId, ana);
  await seat(roomId, ben);
  return roomId;
}

const start = (userId: string, roomId: string, session: string, surface?: string) =>
  surface === undefined
    ? q(userId, `select public.start_screen_share($1, $2)`, [roomId, session])
    : q(userId, `select public.start_screen_share($1, $2, $3)`, [roomId, session, surface]);
const stop = (userId: string, roomId: string, session: string) => q(userId, `select public.stop_screen_share($1, $2)`, [roomId, session]);
const beat = async (userId: string, roomId: string, session: string) =>
  (await q<{ screen_share_heartbeat: boolean }>(userId, `select public.screen_share_heartbeat($1, $2)`, [roomId, session])).rows[0]!.screen_share_heartbeat;
const endShare = async (userId: string, roomId: string) => (await q<{ end_screen_share: boolean }>(userId, `select public.end_screen_share($1)`, [roomId])).rows[0]!.end_screen_share;
const current = async (userId: string, roomId: string) =>
  (await q<{ user_id: string; session_id: string; surface: string }>(userId, `select * from public.get_screen_share($1)`, [roomId])).rows;
const signal = (userId: string, roomId: string, to: string, kind: string, data: unknown) =>
  q(userId, `select public.send_screen_signal($1, $2, $3, $4::jsonb)`, [roomId, to, kind, JSON.stringify(data)]);
const age = (roomId: string, seconds: number) =>
  db.query(`update public.screen_shares set last_seen_at = now() - ($2 || ' seconds')::interval where room_id = $1`, [roomId, String(seconds)]);

async function sent(topic: string) {
  return (await db.query<{ event: string; new_row: Record<string, unknown> }>(`select event, new_row from realtime.sent where topic = $1 order by id`, [topic])).rows;
}

const link = "abcdef0123456789";
const offer = { link, type: "offer", sdp: "v=0 fake" };

describe("migration 10", () => {
  it("can be run again without errors", async () => {
    await expect(db.exec(MIGRATIONS.screen)).resolves.toBeDefined();
  });

  it("keeps a running share when it is run again", async () => {
    const roomId = await room3();
    await start(ana, roomId, uuid());
    await db.exec(MIGRATIONS.screen);
    expect(await current(host, roomId)).toHaveLength(1);
  });

  it("gives visitors who are not signed in no access at all", async () => {
    for (const fn of [
      "start_screen_share(uuid, uuid, text)",
      "stop_screen_share(uuid, uuid)",
      "end_screen_share(uuid)",
      "screen_share_heartbeat(uuid, uuid)",
      "get_screen_share(uuid)",
      "send_screen_signal(uuid, uuid, text, jsonb)",
    ]) {
      const ok = await db.query<{ ok: boolean }>(`select has_function_privilege('anon', 'public.${fn}', 'execute') as ok`);
      expect(ok.rows[0]?.ok, fn).toBe(false);
    }
    expect(await asAnon(() => errorCode(() => db.query(`select * from public.screen_shares`)))).toBe("42501");
  });

  it("keeps the internal helpers away from browsers", async () => {
    for (const fn of ["notify_screen_changed(uuid)", "screen_prune(uuid)", "end_screen_for_member()", "end_screen_for_closed_room()"]) {
      const ok = await db.query<{ ok: boolean }>(`select has_function_privilege('authenticated', 'public.${fn}', 'execute') as ok`);
      expect(ok.rows[0]?.ok, fn).toBe(false);
    }
  });

  it("does not let a browser write the tables directly, or read the private ones", async () => {
    const roomId = await room3();
    expect(await errorCode(() => q(host, `insert into public.screen_shares (room_id, user_id, session_id) values ($1, $2, $3)`, [roomId, host, uuid()]))).toBe("42501");
    await start(host, roomId, uuid());
    expect(await errorCode(() => q(host, `update public.screen_shares set surface = 'window' where room_id = $1`, [roomId]))).toBe("42501");
    expect(await errorCode(() => q(host, `delete from public.screen_shares where room_id = $1`, [roomId]))).toBe("42501");
    expect(await errorCode(() => q(host, `select * from public.screen_signal_budget`))).toBe("42501");
    expect(await errorCode(() => q(host, `select last_seen_at from public.screen_shares`))).toBe("42501");
  });

  it("lets members read who is presenting, and nobody else", async () => {
    const roomId = await room3();
    await start(ana, roomId, uuid());
    const asMember = await q<{ user_id: string }>(host, `select user_id from public.screen_shares where room_id = $1`, [roomId]);
    expect(asMember.rows.map((row) => row.user_id)).toEqual([ana]);
    const asOutsider = await q(outsider, `select user_id from public.screen_shares where room_id = $1`, [roomId]);
    expect(asOutsider.rows).toHaveLength(0);
  });
});

describe("starting and stopping", () => {
  it("lets a member present and shows it to every member", async () => {
    const roomId = await room3();
    const session = uuid();
    await start(ana, roomId, session, "window");
    for (const person of [host, ana, ben]) {
      const rows = await current(person, roomId);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ user_id: ana, session_id: session, surface: "window" });
    }
  });

  it("shows nothing when nobody is presenting", async () => {
    const roomId = await room3();
    expect(await current(host, roomId)).toEqual([]);
  });

  it("keeps outsiders out", async () => {
    const roomId = await room3();
    expect(await errorCode(() => start(outsider, roomId, uuid()))).toBe("42501");
    expect(await errorCode(() => current(outsider, roomId))).toBe("42501");
    expect(await errorCode(() => stop(outsider, roomId, uuid()))).toBeNull(); // stopping what you are not doing is harmless
    expect(await errorCode(() => beat(outsider, roomId, uuid()))).toBeNull();
  });

  it("refuses to start in a closed room", async () => {
    const roomId = await room3();
    await q(host, `select public.close_room($1)`, [roomId]);
    expect(await errorCode(() => start(ana, roomId, uuid()))).toBe("55000");
  });

  it("allows ONE presenter at a time", async () => {
    const roomId = await room3();
    await start(ana, roomId, uuid());
    expect(await errorCode(() => start(ben, roomId, uuid()))).toBe("55006");
    expect(await errorCode(() => start(host, roomId, uuid()))).toBe("55006");
    expect((await current(host, roomId))[0]?.user_id).toBe(ana);
  });

  it("lets the next person present as soon as the first one stops", async () => {
    const roomId = await room3();
    const first = uuid();
    await start(ana, roomId, first);
    await stop(ana, roomId, first);
    expect(await current(host, roomId)).toEqual([]);
    await start(ben, roomId, uuid());
    expect((await current(host, roomId))[0]?.user_id).toBe(ben);
  });

  it("lets the same person's second tab take over, and tells the first tab through its heartbeat", async () => {
    const roomId = await room3();
    const first = uuid();
    const second = uuid();
    await start(ana, roomId, first);
    expect(await beat(ana, roomId, first)).toBe(true);
    await start(ana, roomId, second);
    expect((await current(host, roomId))[0]?.session_id).toBe(second);
    expect(await beat(ana, roomId, first)).toBe(false);
    expect(await beat(ana, roomId, second)).toBe(true);
  });

  it("does not let a stale tab end the new tab's share", async () => {
    const roomId = await room3();
    const first = uuid();
    const second = uuid();
    await start(ana, roomId, first);
    await start(ana, roomId, second);
    await stop(ana, roomId, first);
    expect(await current(host, roomId)).toHaveLength(1);
    await stop(ana, roomId, second);
    expect(await current(host, roomId)).toHaveLength(0);
  });

  it("does not let another member stop someone's share with stop_screen_share", async () => {
    const roomId = await room3();
    const session = uuid();
    await start(ana, roomId, session);
    await stop(ben, roomId, session);
    await stop(host, roomId, session);
    expect(await current(ben, roomId)).toHaveLength(1);
  });

  it("drops a share that stopped sending heartbeats, and lets someone else present", async () => {
    const roomId = await room3();
    await start(ana, roomId, uuid());
    await age(roomId, 19);
    expect(await current(host, roomId)).toHaveLength(1); // still within 20 seconds
    await age(roomId, 21);
    expect(await current(host, roomId)).toEqual([]);
    await start(ben, roomId, uuid());
    expect((await current(host, roomId))[0]?.user_id).toBe(ben);
  });

  it("keeps a share alive while it sends heartbeats", async () => {
    const roomId = await room3();
    const session = uuid();
    await start(ana, roomId, session);
    await age(roomId, 15);
    expect(await beat(ana, roomId, session)).toBe(true);
    await age(roomId, 15);
    expect(await current(host, roomId)).toHaveLength(1);
  });

  it("tells a presenter whose share was dropped to stop", async () => {
    const roomId = await room3();
    const session = uuid();
    await start(ana, roomId, session);
    await age(roomId, 30);
    await current(host, roomId); // somebody looks: the stale share is dropped
    expect(await beat(ana, roomId, session)).toBe(false);
  });

  it("keeps only a known label for what is shared", async () => {
    const roomId = await room3();
    await start(ana, roomId, uuid(), "browser");
    expect((await current(host, roomId))[0]?.surface).toBe("browser");
    await stop(ana, roomId, (await db.query<{ session_id: string }>(`select session_id from public.screen_shares where room_id = $1`, [roomId])).rows[0]!.session_id);
    await start(ana, roomId, uuid(), "<script>alert(1)</script>");
    expect((await current(host, roomId))[0]?.surface).toBe("unknown");
    await start(ana, roomId, uuid());
    expect((await current(host, roomId))[0]?.surface).toBe("unknown");
  });

  it("refuses a missing session id", async () => {
    const roomId = await room3();
    expect(await errorCode(() => q(ana, `select public.start_screen_share($1, null)`, [roomId]))).toBe("22023");
  });
});

describe("ending someone's share", () => {
  it("lets the host end it", async () => {
    const roomId = await room3();
    const session = uuid();
    await start(ana, roomId, session);
    expect(await endShare(host, roomId)).toBe(true);
    expect(await current(host, roomId)).toEqual([]);
    expect(await beat(ana, roomId, session)).toBe(false); // the presenter finds out
  });

  it("lets a moderator end it", async () => {
    const roomId = await room3();
    await db.query(`update public.room_members set role = 'co_host' where room_id = $1 and user_id = $2`, [roomId, ben]);
    await start(ana, roomId, uuid());
    expect(await endShare(ben, roomId)).toBe(true);
  });

  it("does not let an ordinary member end it", async () => {
    const roomId = await room3();
    await start(ana, roomId, uuid());
    expect(await errorCode(() => endShare(ben, roomId))).toBe("42501");
    expect(await errorCode(() => endShare(ana, roomId))).toBe("42501"); // the presenter stops with stop_screen_share
    expect(await current(host, roomId)).toHaveLength(1);
  });

  it("does not let an outsider end it", async () => {
    const roomId = await room3();
    await start(ana, roomId, uuid());
    expect(await errorCode(() => endShare(outsider, roomId))).toBe("42501");
  });

  it("says false when nobody was presenting", async () => {
    const roomId = await room3();
    expect(await endShare(host, roomId)).toBe(false);
  });
});

describe("leaving the room and closing it", () => {
  it("ends the share of a person who leaves the room", async () => {
    const roomId = await room3();
    await start(ana, roomId, uuid());
    await db.query(`delete from public.room_members where room_id = $1 and user_id = $2`, [roomId, ana]);
    expect(await current(host, roomId)).toEqual([]);
    expect((await sent(`screen:${roomId}`)).length).toBeGreaterThan(1); // announced
  });

  it("does not touch the share of somebody else when a viewer leaves", async () => {
    const roomId = await room3();
    await start(ana, roomId, uuid());
    await db.query(`delete from public.room_members where room_id = $1 and user_id = $2`, [roomId, ben]);
    expect(await current(host, roomId)).toHaveLength(1);
  });

  it("ends the share when the room closes", async () => {
    const roomId = await room3();
    await start(ana, roomId, uuid());
    await q(host, `select public.close_room($1)`, [roomId]);
    expect((await db.query(`select 1 from public.screen_shares where room_id = $1`, [roomId])).rows).toHaveLength(0);
  });

  it("ends the share when the room is deleted", async () => {
    const roomId = await room3();
    await start(ana, roomId, uuid());
    await db.query(`delete from public.rooms where id = $1`, [roomId]);
    expect((await db.query(`select 1 from public.screen_shares where room_id = $1`, [roomId])).rows).toHaveLength(0);
  });
});

describe("announcements", () => {
  it("tells the room when someone starts, stops or is ended", async () => {
    const roomId = await room3();
    const session = uuid();
    await start(ana, roomId, session);
    expect(await sent(`screen:${roomId}`)).toHaveLength(1);
    await stop(ana, roomId, session);
    expect(await sent(`screen:${roomId}`)).toHaveLength(2);
    await start(ben, roomId, uuid());
    await endShare(host, roomId);
    expect(await sent(`screen:${roomId}`)).toHaveLength(4);
  });

  it("says nothing when nothing changed", async () => {
    const roomId = await room3();
    await stop(ana, roomId, uuid());
    await endShare(host, roomId);
    expect(await sent(`screen:${roomId}`)).toHaveLength(0);
  });
});

describe("signals", () => {
  it("carries a watch request from a viewer to the presenter, stamped with the real sender", async () => {
    const roomId = await room3();
    const session = uuid();
    await start(ana, roomId, session);
    await signal(ben, roomId, ana, "watch", { link });
    const messages = await sent(`screen-signal:${roomId}:${ana}`);
    expect(messages).toHaveLength(1);
    expect(messages[0]!.event).toBe("signal");
    expect(messages[0]!.new_row).toMatchObject({ from: ben, presenterSession: session, kind: "watch", data: { link } });
  });

  it("carries an offer from the presenter to a viewer", async () => {
    const roomId = await room3();
    const session = uuid();
    await start(ana, roomId, session);
    await signal(ana, roomId, ben, "offer", offer);
    const messages = await sent(`screen-signal:${roomId}:${ben}`);
    expect(messages[0]!.new_row).toMatchObject({ from: ana, presenterSession: session, kind: "offer" });
  });

  it("cannot be made to claim another sender: the sender is always the caller", async () => {
    const roomId = await room3();
    await start(ana, roomId, uuid());
    await signal(ben, roomId, ana, "watch", { link, from: host, presenterSession: uuid() });
    const row = (await sent(`screen-signal:${roomId}:${ana}`))[0]!.new_row;
    expect(row.from).toBe(ben);
    expect((row.data as { from?: string }).from).toBe(host); // inside `data` it is just untrusted text
  });

  it("allows only the right messages in each direction", async () => {
    const roomId = await room3();
    await start(ana, roomId, uuid());
    // a viewer may not send offers
    expect(await errorCode(() => signal(ben, roomId, ana, "offer", offer))).toBe("22023");
    // the presenter may not send watch, unwatch or answers
    for (const kind of ["watch", "unwatch"]) expect(await errorCode(() => signal(ana, roomId, ben, kind, { link })), kind).toBe("22023");
    expect(await errorCode(() => signal(ana, roomId, ben, "answer", { link, type: "answer", sdp: "x" }))).toBe("22023");
    // what both may send
    await signal(ben, roomId, ana, "candidates", [{ link, candidate: "candidate:1" }]);
    await signal(ana, roomId, ben, "candidates", [{ link, candidate: "candidate:1" }]);
    await signal(ben, roomId, ana, "hangup", { link });
    await signal(ana, roomId, ben, "hangup", { link });
    await signal(ben, roomId, ana, "answer", { link, type: "answer", sdp: "x" });
    await signal(ben, roomId, ana, "unwatch", { link });
  });

  it("does not let viewers talk to each other, or to someone other than the presenter", async () => {
    const roomId = await room3();
    await start(ana, roomId, uuid());
    expect(await errorCode(() => signal(ben, roomId, host, "watch", { link }))).toBe("22023");
    expect(await errorCode(() => signal(host, roomId, ben, "watch", { link }))).toBe("22023");
  });

  it("refuses everything when nobody is presenting", async () => {
    const roomId = await room3();
    expect(await errorCode(() => signal(ben, roomId, ana, "watch", { link }))).toBe("55000");
    expect(await errorCode(() => signal(ana, roomId, ben, "offer", offer))).toBe("55000");
  });

  it("refuses signals for a presenter whose share went stale", async () => {
    const roomId = await room3();
    await start(ana, roomId, uuid());
    await age(roomId, 30);
    expect(await errorCode(() => signal(ben, roomId, ana, "watch", { link }))).toBe("55000");
  });

  it("keeps outsiders out, in both directions", async () => {
    const roomId = await room3();
    await start(ana, roomId, uuid());
    expect(await errorCode(() => signal(outsider, roomId, ana, "watch", { link }))).toBe("42501");
    expect(await errorCode(() => signal(ana, roomId, outsider, "offer", offer))).toBe("22023");
  });

  it("refuses signals to yourself", async () => {
    const roomId = await room3();
    await start(ana, roomId, uuid());
    expect(await errorCode(() => signal(ana, roomId, ana, "candidates", [{ link, candidate: "c" }]))).toBe("22023");
  });

  it("refuses a closed room", async () => {
    const roomId = await room3();
    await start(ana, roomId, uuid());
    await q(host, `select public.close_room($1)`, [roomId]);
    expect(await errorCode(() => signal(ben, roomId, ana, "watch", { link }))).toBe("55000");
  });

  it("checks the kind and the shape of the data", async () => {
    const roomId = await room3();
    await start(ana, roomId, uuid());
    expect(await errorCode(() => signal(ben, roomId, ana, "voice", { link }))).toBe("22023");
    expect(await errorCode(() => q(ben, `select public.send_screen_signal($1, $2, 'watch', null)`, [roomId, ana]))).toBe("22023");
    expect(await errorCode(() => signal(ben, roomId, ana, "watch", [1, 2]))).toBe("22023"); // an array where an object belongs
    expect(await errorCode(() => signal(ben, roomId, ana, "watch", "text"))).toBe("22023");
    expect(await errorCode(() => signal(ben, roomId, ana, "candidates", { link }))).toBe("22023"); // an object where an array belongs
    const tooMany = Array.from({ length: 26 }, (_, index) => ({ link, candidate: `c${index}` }));
    expect(await errorCode(() => signal(ben, roomId, ana, "candidates", tooMany))).toBe("22023");
    await signal(ben, roomId, ana, "candidates", tooMany.slice(0, 25));
  });

  it("refuses a message that is too big", async () => {
    const roomId = await room3();
    await start(ana, roomId, uuid());
    expect(await errorCode(() => signal(ben, roomId, ana, "answer", { link, type: "answer", sdp: "x".repeat(17_000) }))).toBe("54000");
  });

  it("limits each person to 600 signals a minute, and counts people separately", async () => {
    const roomId = await room3();
    await start(ana, roomId, uuid());
    await db.query(`insert into public.screen_signal_budget (room_id, user_id, used) values ($1, $2, 599)`, [roomId, ben]);
    await signal(ben, roomId, ana, "candidates", [{ link, candidate: "c" }]); // the 600th
    expect(await errorCode(() => signal(ben, roomId, ana, "candidates", [{ link, candidate: "c" }]))).toBe("54000"); // the 601st
    // another viewer, and the presenter, are not affected by Ben's flood
    await signal(host, roomId, ana, "watch", { link });
    await signal(ana, roomId, host, "offer", offer);
  });

  it("starts a fresh allowance after a minute", async () => {
    const roomId = await room3();
    await start(ana, roomId, uuid());
    await db.query(`insert into public.screen_signal_budget (room_id, user_id, used, window_start) values ($1, $2, 600, now() - interval '61 seconds')`, [roomId, ben]);
    await signal(ben, roomId, ana, "candidates", [{ link, candidate: "c" }]);
    const used = await db.query<{ used: number }>(`select used from public.screen_signal_budget where room_id = $1 and user_id = $2`, [roomId, ben]);
    expect(used.rows[0]?.used).toBe(1);
  });

  it("forgets a person's allowance when they leave the room", async () => {
    const roomId = await room3();
    await start(ana, roomId, uuid());
    await signal(ben, roomId, ana, "watch", { link });
    await db.query(`delete from public.room_members where room_id = $1 and user_id = $2`, [roomId, ben]);
    expect((await db.query(`select 1 from public.screen_signal_budget where room_id = $1 and user_id = $2`, [roomId, ben])).rows).toHaveLength(0);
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

  it("lets members, and only members, receive a room's announcements", async () => {
    const roomId = await room3();
    expect(await receivable(host, `screen:${roomId}`)).toBe(true);
    expect(await receivable(ana, `screen:${roomId}`)).toBe(true);
    expect(await receivable(outsider, `screen:${roomId}`)).toBe(false);
  });

  it("lets a person receive ONLY the signals addressed to them", async () => {
    const roomId = await room3();
    expect(await receivable(ana, `screen-signal:${roomId}:${ana}`)).toBe(true);
    expect(await receivable(host, `screen-signal:${roomId}:${ana}`)).toBe(false);
    expect(await receivable(ben, `screen-signal:${roomId}:${ana}`)).toBe(false);
    expect(await receivable(outsider, `screen-signal:${roomId}:${outsider}`)).toBe(false);
  });

  it("stops a person who left the room from receiving", async () => {
    const roomId = await room3();
    expect(await receivable(ana, `screen-signal:${roomId}:${ana}`)).toBe(true);
    await db.query(`delete from public.room_members where room_id = $1 and user_id = $2`, [roomId, ana]);
    expect(await receivable(ana, `screen-signal:${roomId}:${ana}`)).toBe(false);
    expect(await receivable(ana, `screen:${roomId}`)).toBe(false);
  });

  it("ignores malformed topics and other message kinds", async () => {
    const roomId = await room3();
    for (const topic of [`screen:${roomId}:extra`, `screen-signal:${roomId}`, `screen-signal:${roomId}:${ana}:x`, `screen-signal:not-a-uuid:${ana}`, `screen:not-a-uuid`, `SCREEN:${roomId}`]) {
      expect(await receivable(ana, topic), topic).toBe(false);
    }
    expect(await receivable(ana, `screen:${roomId}`, "presence")).toBe(false);
  });

  it("does not let the voice channels be mistaken for screen channels, or the other way round", async () => {
    const roomId = await room3();
    expect(await receivable(outsider, `voice:${roomId}`)).toBe(false);
    expect(await receivable(ana, `voice-signal:${roomId}:${host}`)).toBe(false);
    expect(await receivable(ana, `screen-signal:${roomId}:${host}`)).toBe(false);
  });

  it("gives browsers no way to SEND on a screen channel", async () => {
    const result = await db.query<{ policyname: string }>(`select policyname from pg_policies where schemaname = 'realtime' and tablename = 'messages' and cmd = 'INSERT'`);
    expect(result.rows.map((row) => row.policyname).filter((name) => name.startsWith("screen"))).toEqual([]);
  });
});

describe("coexisting with voice", () => {
  it("does not touch voice sessions", async () => {
    const roomId = await room3();
    await q(ana, `select public.join_voice($1, $2, false, false)`, [roomId, uuid()]);
    const session = uuid();
    await start(ana, roomId, session);
    await stop(ana, roomId, session);
    const voice = await q(ana, `select * from public.list_voice_participants($1)`, [roomId]);
    expect(voice.rows).toHaveLength(1);
  });

  it("does not end a share when someone leaves voice", async () => {
    const roomId = await room3();
    const voiceSession = uuid();
    await q(ana, `select public.join_voice($1, $2, false, false)`, [roomId, voiceSession]);
    await start(ana, roomId, uuid());
    await q(ana, `select public.leave_voice($1, $2)`, [roomId, voiceSession]);
    expect(await current(host, roomId)).toHaveLength(1);
  });

  it("lets someone watch a share without being in voice", async () => {
    const roomId = await room3();
    await start(ana, roomId, uuid());
    await signal(ben, roomId, ana, "watch", { link }); // Ben never joined voice
    expect(await sent(`screen-signal:${roomId}:${ana}`)).toHaveLength(1);
  });
});
