/**
 * Tests the REAL listening-record migration (migration 14) in an embedded
 * Postgres, on top of every earlier migration. Proves the counting rules: only
 * real elapsed time between two good heartbeats is credited (never more, never
 * for a pause, a hidden page, a paused room or a second tab), one session at a
 * time, sessions qualify once after two minutes, shared and night time and
 * companions are credited only when true, days follow the person's own time
 * zone, and the summary reads only the person's own record.
 * Does NOT prove anything about a live Supabase project (see harness.ts).
 */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { MIGRATIONS, createDb, harness } from "./harness";

let db: PGlite;
const { asUser, asAnon, errorCode, errorMessage, signUp } = harness(() => db);

const STACK = () => [
  MIGRATIONS.profiles,
  MIGRATIONS.rooms,
  MIGRATIONS.library,
  MIGRATIONS.catalog,
  MIGRATIONS.friends,
  MIGRATIONS.invitations,
  MIGRATIONS.listening,
  MIGRATIONS.voice,
  MIGRATIONS.screen,
  MIGRATIONS.messaging,
  MIGRATIONS.stickersGifs,
  MIGRATIONS.socialFoundations,
  MIGRATIONS.listeningRecord,
];

let alice: string;
let bob: string;
let carol: string;

beforeAll(async () => {
  db = await createDb(STACK());
});
beforeEach(async () => {
  alice = await signUp("Alice Person");
  bob = await signUp("Bob Person");
  carol = await signUp("Carol Person");
});
afterAll(async () => {
  await db.close();
});

// ---------------------------------------------------------------- helpers
const VIDEO = "dQw4w9WgXcQ";
const SPOTIFY_TRACK = "4uLU6hMCjMI75M1A2tKUQC";
let counter = 0;
const newSession = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;

async function createRoom(host: string, source: "youtube" | "spotify" | "sonora" = "youtube"): Promise<string> {
  const result = await asUser(host, () =>
    db.query<{ id: string }>(`insert into public.rooms (host_id, name, category, is_private, music_source) values ($1, $2, 'Music', $3, $4) returning id`, [host, `Room ${Math.random().toString(16).slice(2, 8)}`, source === "youtube", source]),
  );
  return result.rows[0]!.id;
}

async function join(room: string, user: string) {
  await db.query(`insert into public.room_members (room_id, user_id, role) values ($1, $2, 'member') on conflict do nothing`, [room, user]);
}

/** A YouTube room, with `members` seated and a song in the queue; the shared state is set playing or paused. */
async function youtubeRoom(host: string, members: string[] = [], state: "playing" | "paused" | "none" = "playing"): Promise<string> {
  const room = await createRoom(host, "youtube");
  for (const member of members) await join(room, member);
  await setRoomState(room, state);
  return room;
}

async function setRoomState(room: string, state: "playing" | "paused" | "none") {
  if (state === "none") {
    await db.query(`delete from public.room_playback_state where room_id = $1`, [room]);
    return;
  }
  const item = await db.query<{ id: string }>(`select id from public.room_queue_items where room_id = $1 and provider_item_id = $2`, [room, VIDEO]);
  let itemId = item.rows[0]?.id;
  if (!itemId) {
    itemId = (await db.query<{ id: string }>(`insert into public.room_queue_items (room_id, provider, provider_item_id, added_by) values ($1, 'youtube', $2, null) returning id`, [room, VIDEO])).rows[0]!.id;
  }
  await db.query(
    `insert into public.room_playback_state (room_id, music_source, queue_item_id, provider_item_id, status, position_ms, anchor_server_time_ms)
     values ($1, 'youtube', $2, $3, $4, 0, 0)
     on conflict (room_id) do update set status = excluded.status, queue_item_id = excluded.queue_item_id, provider_item_id = excluded.provider_item_id, revision = public.room_playback_state.revision + 1`,
    [room, itemId, VIDEO, state],
  );
}

async function spotifyRoom(host: string, members: string[] = []): Promise<string> {
  const room = await createRoom(host, "spotify");
  for (const member of members) await join(room, member);
  await db.query(`insert into public.room_queue_items (room_id, provider, provider_item_id, added_by) values ($1, 'spotify', $2, null)`, [room, SPOTIFY_TRACK]);
  return room;
}

type Beat = { playing?: boolean; visible?: boolean; track?: string | null };
async function beat(user: string, room: string, session: string, options: Beat = {}): Promise<string> {
  const { playing = true, visible = true, track = null } = options;
  return asUser(user, async () => (await db.query<{ listening_heartbeat: string }>(`select public.listening_heartbeat($1, $2, $3, $4, $5)`, [room, session, playing, visible, track])).rows[0]!.listening_heartbeat);
}

/** Pretends time passed: moves this person's latest heartbeat that many seconds into the past. */
async function age(user: string, seconds: number) {
  await db.query(
    `update public.listening_sessions set last_beat_at = last_beat_at - make_interval(secs => $2)
      where id = (select id from public.listening_sessions where user_id = $1 order by last_beat_at desc limit 1)`,
    [user, seconds],
  );
}

/** A heartbeat after `gap` seconds. */
async function beatAfter(user: string, room: string, session: string, gap: number, options: Beat = {}) {
  await age(user, gap);
  return beat(user, room, session, options);
}

const credited = async (user: string) => Number((await db.query<{ s: string }>(`select coalesce(sum(credited_seconds), 0) as s from public.listening_sessions where user_id = $1`, [user])).rows[0]!.s);
const daySeconds = async (user: string, source?: string) =>
  Number((await db.query<{ s: string }>(`select coalesce(sum(seconds), 0) as s from public.listening_days where user_id = $1 and ($2::text is null or source = $2)`, [user, source ?? null])).rows[0]!.s);
const sessionRows = async (user: string) => (await db.query<{ id: string; credited_seconds: number; shared_seconds: number; night_seconds: number; qualified_at: string | null; client_session_id: string; room_id: string | null; last_ok: boolean }>(`select * from public.listening_sessions where user_id = $1 order by started_at, id`, [user])).rows;

/** Listens `count` good 30-second stretches in a row (the first heartbeat starts the session). */
async function listen(user: string, room: string, session: string, steps: number, options: Beat = {}) {
  await beat(user, room, session, options);
  for (let i = 0; i < steps; i += 1) await beatAfter(user, room, session, 30, options);
}

const summary = (user: string, from: string, to: string) =>
  asUser(user, async () => (await db.query<{ get_listening_summary: Summary }>(`select public.get_listening_summary($1::date, $2::date)`, [from, to])).rows[0]!.get_listening_summary);

type Summary = {
  from: string;
  to: string;
  time_zone: string;
  today: string;
  first_day: string | null;
  totals: { seconds: number; verified_seconds: number; reported_seconds: number; shared_seconds: number; night_seconds: number; sessions: number; active_days: number };
  previous: { from: string; to: string; seconds: number };
  days: { day: string; seconds: number }[];
  streak: { current: number; longest: number };
  top_tracks: { provider: string; id: string; seconds: number }[];
  companions: { id: string; username: string; display_name: string; avatar_path: string | null; seconds: number }[];
};

async function putDay(user: string, day: string, seconds: number, source: "youtube" | "spotify" = "youtube", extra: { shared?: number; night?: number; sessions?: number } = {}) {
  await db.query(
    `insert into public.listening_days (user_id, day, source, seconds, shared_seconds, night_seconds, sessions) values ($1, $2, $3, $4, $5, $6, $7)
     on conflict (user_id, day, source) do update set seconds = excluded.seconds, shared_seconds = excluded.shared_seconds, night_seconds = excluded.night_seconds, sessions = excluded.sessions`,
    [user, day, source, seconds, extra.shared ?? 0, extra.night ?? 0, extra.sessions ?? 0],
  );
}

// ---------------------------------------------------------------- setup and locking
describe("the migration", () => {
  it("is safe to run twice and keeps what is there", async () => {
    const room = await youtubeRoom(alice);
    await listen(alice, room, newSession(), 2);
    const before = await credited(alice);
    await db.exec(MIGRATIONS.listeningRecord);
    expect(await credited(alice)).toBe(before);
    expect(before).toBe(60);
  });

  it("keeps the four new tables away from browsers entirely", async () => {
    for (const table of ["listening_sessions", "listening_days", "listening_tracks", "listening_companions"]) {
      const rls = await db.query<{ relrowsecurity: boolean }>(`select relrowsecurity from pg_class where oid = ('public.' || $1)::regclass`, [table]);
      expect(rls.rows[0]?.relrowsecurity, table).toBe(true);
      expect(await asUser(alice, () => errorCode(() => db.query(`select * from public.${table}`))), table).toBe("42501");
      expect(await asAnon(() => errorCode(() => db.query(`select * from public.${table}`))), table).toBe("42501");
      expect(await asUser(alice, () => errorCode(() => db.query(`delete from public.${table}`))), `${table} delete`).toBe("42501");
    }
    expect(await asUser(alice, () => errorCode(() => db.query(`insert into public.listening_days (user_id, day, source, seconds) values ($1, '2026-12-14', 'youtube', 99999)`, [alice])))).toBe("42501");
    expect(await asUser(alice, () => errorCode(() => db.query(`update public.listening_days set seconds = 99999`)))).toBe("42501");
  });

  it("lets signed-in people call only the app functions", async () => {
    const app = ["listening_heartbeat(uuid, uuid, boolean, boolean, text)", "get_listening_summary(date, date)", "get_listening_top_tracks(date, date, integer)", "clear_my_listening_history()", "get_my_time_zone()", "set_my_time_zone(text)"];
    for (const fn of app) {
      const row = (await db.query<{ a: boolean; n: boolean }>(`select has_function_privilege('authenticated', 'public.${fn}', 'execute') as a, has_function_privilege('anon', 'public.${fn}', 'execute') as n`)).rows[0]!;
      expect(row.a, `${fn} authenticated`).toBe(true);
      expect(row.n, `${fn} anon`).toBe(false);
    }
    const helper = (await db.query<{ a: boolean; n: boolean }>(`select has_function_privilege('authenticated', 'public.valid_time_zone(text)', 'execute') as a, has_function_privilege('anon', 'public.valid_time_zone(text)', 'execute') as n`)).rows[0]!;
    expect(helper).toEqual({ a: false, n: false });
  });

  it("refuses everything to someone who is not signed in", async () => {
    const room = await youtubeRoom(alice);
    for (const sql of [`select public.get_my_time_zone()`, `select public.clear_my_listening_history()`]) expect(await asAnon(() => errorCode(() => db.query(sql))), sql).toBe("42501");
    expect(await asAnon(() => errorCode(() => db.query(`select public.listening_heartbeat($1, $2, true, true, null)`, [room, newSession()])))).toBe("42501");
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '', false);`);
    try {
      expect(await errorMessage(() => db.query(`select public.listening_heartbeat($1, $2, true, true, null)`, [room, newSession()]))).toContain("not_signed_in");
      expect(await errorMessage(() => db.query(`select public.get_listening_summary('2026-12-01', '2026-12-14')`))).toContain("not_signed_in");
      expect(await errorMessage(() => db.query(`select public.set_my_time_zone('UTC')`))).toContain("not_signed_in");
    } finally {
      await db.exec(`reset role;`);
    }
  });
});

// ---------------------------------------------------------------- time zones
describe("time zones", () => {
  it("are unset until chosen, then saved and read back", async () => {
    const mine = () => asUser(alice, async () => (await db.query<{ get_my_time_zone: string | null }>(`select public.get_my_time_zone()`)).rows[0]!.get_my_time_zone);
    expect(await mine()).toBeNull();
    expect(await asUser(alice, async () => (await db.query<{ set_my_time_zone: string }>(`select public.set_my_time_zone('Europe/Berlin')`)).rows[0]!.set_my_time_zone)).toBe("Europe/Berlin");
    expect(await mine()).toBe("Europe/Berlin");
    await asUser(alice, () => db.query(`select public.set_my_time_zone('Asia/Tokyo')`));
    expect(await mine()).toBe("Asia/Tokyo");
  });

  it("do not change who can see the profile, and are not changed by privacy saves", async () => {
    await asUser(alice, () => db.query(`select public.set_my_time_zone('Asia/Tokyo')`));
    expect((await asUser(alice, async () => (await db.query<{ get_my_privacy: Record<string, string> }>(`select public.get_my_privacy()`)).rows[0]!.get_my_privacy))).toEqual({ profile_visibility: "friends", artists_visibility: "friends", history_visibility: "nobody" });
    await asUser(alice, () => db.query(`select public.set_my_privacy('everyone', 'everyone', 'everyone')`));
    expect((await db.query<{ time_zone: string }>(`select time_zone from public.user_privacy where user_id = $1`, [alice])).rows[0]?.time_zone).toBe("Asia/Tokyo");
  });

  it("refuse anything the database does not know, and write nothing", async () => {
    for (const bad of ["Mars/Base", "", "x;drop table y", "../etc", "a".repeat(80), "Europe/Berlin\n", null]) {
      expect(await asUser(alice, () => errorMessage(() => db.query(`select public.set_my_time_zone($1)`, [bad]))), String(bad)).toContain("invalid_time_zone");
    }
    expect((await db.query(`select 1 from public.user_privacy where user_id = $1`, [alice])).rows).toHaveLength(0);
  });

  it("know the usual names and offsets", async () => {
    for (const good of ["UTC", "Europe/Berlin", "America/New_York", "Asia/Kolkata", "Etc/GMT-5", "Pacific/Kiritimati"]) {
      expect(await asUser(alice, () => errorCode(() => db.query(`select public.set_my_time_zone($1)`, [good]))), good).toBeNull();
    }
  });

  it("have a table-level shape check too", async () => {
    expect(await errorCode(() => db.query(`insert into public.user_privacy (user_id, time_zone) values ($1, 'bad zone!')`, [alice]))).toBe("23514");
  });

  it("allow 20 changes an hour per person", async () => {
    for (let i = 0; i < 20; i += 1) await asUser(carol, () => db.query(`select public.set_my_time_zone($1)`, [i % 2 ? "UTC" : "Europe/Paris"]));
    expect(await asUser(carol, () => errorCode(() => db.query(`select public.set_my_time_zone('UTC')`)))).toBe("54000");
  });
});

// ---------------------------------------------------------------- the heartbeat
describe("the heartbeat: what is credited", () => {
  it("credits nothing for the first heartbeat, then exactly the real time between good ones", async () => {
    const room = await youtubeRoom(alice);
    const s = newSession();
    expect(await beat(alice, room, s)).toBe("counted");
    expect(await credited(alice)).toBe(0);
    await beatAfter(alice, room, s, 30);
    expect(await credited(alice)).toBe(30);
    await beatAfter(alice, room, s, 30);
    expect(await credited(alice)).toBe(60);
    await beatAfter(alice, room, s, 17);
    expect(await credited(alice)).toBe(77);
    expect(await daySeconds(alice, "youtube")).toBe(77);
    expect((await sessionRows(alice))).toHaveLength(1);
  });

  it("can never be inflated by sending heartbeats faster: the time between them is all that counts", async () => {
    const room = await youtubeRoom(alice);
    const s = newSession();
    for (let i = 0; i < 8; i += 1) await beat(alice, room, s);
    expect(await credited(alice)).toBe(0);
    // a ninth in the same minute is refused by the rate limit
    expect(await asUser(alice, () => errorCode(() => db.query(`select public.listening_heartbeat($1, $2, true, true, null)`, [room, s])))).toBe("54000");
    expect(await credited(alice)).toBe(0);
  });

  it("never credits more than 45 seconds for one gap", async () => {
    const room = await youtubeRoom(alice);
    const s = newSession();
    await beat(alice, room, s);
    await beatAfter(alice, room, s, 80);
    expect(await credited(alice)).toBe(45);
    expect(await sessionRows(alice)).toHaveLength(1);
  });

  it("ends a session after a silence of more than 90 seconds and credits the gap to nobody", async () => {
    const room = await youtubeRoom(alice);
    const s = newSession();
    await listen(alice, room, s, 2);
    expect(await credited(alice)).toBe(60);
    await beatAfter(alice, room, s, 100);
    const rows = await sessionRows(alice);
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.credited_seconds)).toEqual([60, 0]);
    expect(await daySeconds(alice)).toBe(60);
  });

  it("credits nothing for a pause, and nothing for the first beat after it", async () => {
    const room = await youtubeRoom(alice);
    const s = newSession();
    await listen(alice, room, s, 2);
    await beatAfter(alice, room, s, 30, { playing: false });
    expect(await credited(alice)).toBe(60);
    await beatAfter(alice, room, s, 30, { playing: false });
    await beatAfter(alice, room, s, 30);
    expect(await credited(alice)).toBe(60);
    await beatAfter(alice, room, s, 30);
    expect(await credited(alice)).toBe(90);
  });

  it("credits nothing while the page is hidden (no background listening)", async () => {
    const room = await youtubeRoom(alice);
    const s = newSession();
    await listen(alice, room, s, 1);
    await beatAfter(alice, room, s, 30, { visible: false });
    await beatAfter(alice, room, s, 30, { visible: false });
    expect(await credited(alice)).toBe(30);
    await beatAfter(alice, room, s, 30);
    expect(await credited(alice)).toBe(30);
  });

  it("credits nothing in a YouTube room whose own saved state says paused, whatever the page says", async () => {
    const room = await youtubeRoom(alice, [], "paused");
    const s = newSession();
    await listen(alice, room, s, 3);
    expect(await credited(alice)).toBe(0);
    await setRoomState(room, "playing");
    await listen(alice, room, s, 2);
    // the first good beat only restarts the clock; the two that follow earn 30 seconds each
    expect(await credited(alice)).toBe(60);
  });

  it("credits nothing in a YouTube room with no song loaded", async () => {
    const room = await youtubeRoom(alice, [], "none");
    await listen(alice, room, newSession(), 3);
    expect(await credited(alice)).toBe(0);
  });

  it("stops crediting the moment the room pauses, even if the page keeps saying playing", async () => {
    const room = await youtubeRoom(alice);
    const s = newSession();
    await listen(alice, room, s, 2);
    await setRoomState(room, "paused");
    await beatAfter(alice, room, s, 30);
    expect(await credited(alice)).toBe(60);
    await setRoomState(room, "playing");
    await beatAfter(alice, room, s, 30);
    expect(await credited(alice)).toBe(60);
    await beatAfter(alice, room, s, 30);
    expect(await credited(alice)).toBe(90);
  });

  it("treats missing or odd values as 'not playing'", async () => {
    const room = await youtubeRoom(alice);
    const s = newSession();
    await beat(alice, room, s);
    await age(alice, 30);
    await asUser(alice, () => db.query(`select public.listening_heartbeat($1, $2, null, null, null)`, [room, s]));
    expect(await credited(alice)).toBe(0);
  });
});

describe("the heartbeat: sessions", () => {
  it("qualifies a session once, when it reaches two minutes, and counts it on that day only", async () => {
    const room = await youtubeRoom(alice);
    const s = newSession();
    await listen(alice, room, s, 3);
    expect((await sessionRows(alice))[0]!.qualified_at).toBeNull();
    expect(Number((await db.query<{ n: string }>(`select coalesce(sum(sessions), 0) as n from public.listening_days where user_id = $1`, [alice])).rows[0]!.n)).toBe(0);
    await beatAfter(alice, room, s, 30);
    const [row] = await sessionRows(alice);
    expect(row!.credited_seconds).toBe(120);
    expect(row!.qualified_at).not.toBeNull();
    await beatAfter(alice, room, s, 30);
    await beatAfter(alice, room, s, 30);
    expect(Number((await db.query<{ n: string }>(`select coalesce(sum(sessions), 0) as n from public.listening_days where user_id = $1`, [alice])).rows[0]!.n)).toBe(1);
  });

  it("lets a person have one active session at a time: a second page is told it was replaced and earns nothing", async () => {
    const room = await youtubeRoom(alice);
    const first = newSession();
    const second = newSession();
    await listen(alice, room, first, 2);
    expect(await beat(alice, room, second)).toBe("replaced");
    expect(await beat(alice, room, second)).toBe("replaced");
    expect(await credited(alice)).toBe(60);
    expect(await sessionRows(alice)).toHaveLength(1);
    // the first page carries on as the one session
    expect(await beatAfter(alice, room, first, 30)).toBe("counted");
    expect(await credited(alice)).toBe(90);
  });

  it("lets the second page take over once the first has been silent for more than 90 seconds", async () => {
    const room = await youtubeRoom(alice);
    const first = newSession();
    const second = newSession();
    await listen(alice, room, first, 1);
    await age(alice, 100);
    expect(await beat(alice, room, second)).toBe("counted");
    const rows = await sessionRows(alice);
    expect(rows).toHaveLength(2);
    expect(rows[1]!.client_session_id).toBe(second);
    // and now the first page is the one that is replaced
    expect(await beat(alice, room, first)).toBe("replaced");
  });

  it("does not let a second room earn while the first is alive", async () => {
    const roomOne = await youtubeRoom(alice);
    const roomTwo = await youtubeRoom(bob, [alice]);
    await listen(alice, roomOne, newSession(), 1);
    expect(await beat(alice, roomTwo, newSession())).toBe("replaced");
    expect(await credited(alice)).toBe(30);
  });

  it("does not let the same page earn in a second room while it is still earning in the first", async () => {
    const roomOne = await youtubeRoom(alice);
    const roomTwo = await youtubeRoom(bob, [alice]);
    const page = newSession();
    await listen(alice, roomOne, page, 1);
    expect(await beat(alice, roomTwo, page)).toBe("replaced");
    expect(await beatAfter(alice, roomTwo, page, 30)).toBe("replaced");
    expect(await credited(alice)).toBe(30);
    expect((await sessionRows(alice)).map((row) => row.room_id)).toEqual([roomOne]);
  });

  it("only lets members in, and only open rooms", async () => {
    const room = await youtubeRoom(alice);
    expect(await asUser(bob, () => errorMessage(() => db.query(`select public.listening_heartbeat($1, $2, true, true, null)`, [room, newSession()])))).toContain("not_member");
    expect(await asUser(bob, () => errorMessage(() => db.query(`select public.listening_heartbeat('11111111-1111-4111-8111-111111111111', $1, true, true, null)`, [newSession()])))).toContain("not_member");
    expect(await asUser(alice, () => errorMessage(() => db.query(`select public.listening_heartbeat(null, $1, true, true, null)`, [newSession()])))).toContain("not_member");
    expect(await asUser(alice, () => errorMessage(() => db.query(`select public.listening_heartbeat($1, null, true, true, null)`, [room])))).toContain("not_member");
    await db.query(`update public.rooms set status = 'closed', closed_at = now() where id = $1`, [room]);
    expect(await asUser(alice, () => errorMessage(() => db.query(`select public.listening_heartbeat($1, $2, true, true, null)`, [room, newSession()])))).toContain("room_closed");
    expect(await sessionRows(bob)).toHaveLength(0);
  });

  it("never touches anyone else's record", async () => {
    const room = await youtubeRoom(alice, [bob]);
    await listen(alice, room, newSession(), 2);
    expect(await credited(bob)).toBe(0);
    expect(await sessionRows(bob)).toHaveLength(0);
    expect(await daySeconds(bob)).toBe(0);
  });

  it("keeps the history when a room is deleted", async () => {
    const room = await youtubeRoom(alice);
    await listen(alice, room, newSession(), 2);
    await db.query(`delete from public.rooms where id = $1`, [room]);
    const [row] = await sessionRows(alice);
    expect(row!.room_id).toBeNull();
    expect(row!.credited_seconds).toBe(60);
    expect(await daySeconds(alice)).toBe(60);
  });

  it("goes away with the account", async () => {
    const room = await youtubeRoom(alice);
    await listen(alice, room, newSession(), 2);
    await db.query(`delete from auth.users where id = $1`, [alice]);
    for (const table of ["listening_sessions", "listening_days", "listening_tracks", "listening_companions"]) {
      expect((await db.query(`select 1 from public.${table} where user_id = $1`, [alice])).rows, table).toHaveLength(0);
    }
  });

  it("records nothing for a source that cannot play yet", async () => {
    const room = await createRoom(alice, "sonora");
    expect(await beat(alice, room, newSession())).toBe("counted");
    expect(await sessionRows(alice)).toHaveLength(0);
  });
});

describe("the heartbeat: which song and which source", () => {
  it("credits a YouTube room's song from the room's own state and ignores what the page claims", async () => {
    const room = await youtubeRoom(alice);
    const s = newSession();
    await beat(alice, room, s, { track: SPOTIFY_TRACK });
    await beatAfter(alice, room, s, 30, { track: "zzzzzzzzzzz" });
    const rows = (await db.query<{ provider: string; track_id: string; seconds: number }>(`select provider, track_id, seconds from public.listening_tracks where user_id = $1`, [alice])).rows;
    expect(rows).toEqual([{ provider: "youtube", track_id: VIDEO, seconds: 30 }]);
  });

  it("adds a song's time up over many heartbeats, across days' rows of the same song", async () => {
    const room = await youtubeRoom(alice);
    await listen(alice, room, newSession(), 4);
    const rows = (await db.query<{ track_id: string; seconds: number }>(`select track_id, seconds from public.listening_tracks where user_id = $1`, [alice])).rows;
    expect(rows).toEqual([{ track_id: VIDEO, seconds: 120 }]);
  });

  it("keeps verified (YouTube) and reported (Spotify) time apart", async () => {
    const yt = await youtubeRoom(alice);
    await listen(alice, yt, newSession(), 2);
    await age(alice, 100);
    const sp = await spotifyRoom(bob, [alice]);
    await listen(alice, sp, newSession(), 1);
    expect(await daySeconds(alice, "youtube")).toBe(60);
    expect(await daySeconds(alice, "spotify")).toBe(30);
    expect(await daySeconds(alice)).toBe(90);
  });

  it("counts Spotify time on the page's word alone, but not while it says paused or hidden", async () => {
    const room = await spotifyRoom(alice);
    const s = newSession();
    await listen(alice, room, s, 2);
    expect(await daySeconds(alice, "spotify")).toBe(60);
    await beatAfter(alice, room, s, 30, { playing: false });
    await beatAfter(alice, room, s, 30);
    await beatAfter(alice, room, s, 30, { visible: false });
    expect(await daySeconds(alice, "spotify")).toBe(60);
  });

  it("attributes a Spotify song only if it really is in the room's queue", async () => {
    const room = await spotifyRoom(alice);
    const s = newSession();
    await beat(alice, room, s, { track: SPOTIFY_TRACK });
    await beatAfter(alice, room, s, 30, { track: SPOTIFY_TRACK });
    await beatAfter(alice, room, s, 30, { track: "1111111111111111111111" });
    await beatAfter(alice, room, s, 30, { track: "not a track" });
    await beatAfter(alice, room, s, 30, { track: "' or 1=1 --" });
    await beatAfter(alice, room, s, 30);
    const rows = (await db.query<{ track_id: string; seconds: number }>(`select track_id, seconds from public.listening_tracks where user_id = $1`, [alice])).rows;
    expect(rows).toEqual([{ track_id: SPOTIFY_TRACK, seconds: 30 }]);
    expect(await daySeconds(alice)).toBe(150); // the time still counts
  });

  it("will not take a song from another room's queue", async () => {
    const other = await spotifyRoom(bob);
    const mine = await createRoom(alice, "spotify");
    const s = newSession();
    await beat(alice, mine, s, { track: SPOTIFY_TRACK });
    await beatAfter(alice, mine, s, 30, { track: SPOTIFY_TRACK });
    expect(other).toBeTruthy();
    expect((await db.query(`select 1 from public.listening_tracks where user_id = $1`, [alice])).rows).toHaveLength(0);
    expect(await daySeconds(alice)).toBe(30);
  });
});

describe("the heartbeat: shared time and companions", () => {
  it("credits shared time only while another member also has a good heartbeat in the last minute", async () => {
    const room = await youtubeRoom(alice, [bob]);
    const a = newSession();
    const b = newSession();
    await beat(alice, room, a);
    await beatAfter(alice, room, a, 30); // alone
    expect((await sessionRows(alice))[0]!.shared_seconds).toBe(0);
    await beat(bob, room, b);
    await beatAfter(alice, room, a, 30); // bob is here now
    expect((await sessionRows(alice))[0]!.shared_seconds).toBe(30);
    await age(bob, 61); // bob has gone quiet
    await beatAfter(alice, room, a, 30);
    expect((await sessionRows(alice))[0]!.shared_seconds).toBe(30);
    expect((await sessionRows(alice))[0]!.credited_seconds).toBe(90);
  });

  it("does not count a paused or hidden member as company", async () => {
    const room = await youtubeRoom(alice, [bob]);
    const a = newSession();
    const b = newSession();
    await beat(alice, room, a);
    await beat(bob, room, b, { playing: false });
    await beatAfter(alice, room, a, 30);
    expect((await sessionRows(alice))[0]!.shared_seconds).toBe(0);
    await beat(bob, room, b, { visible: false });
    await beatAfter(alice, room, a, 30);
    expect((await sessionRows(alice))[0]!.shared_seconds).toBe(0);
  });

  it("does not count a member of a different room", async () => {
    const roomA = await youtubeRoom(alice);
    const roomB = await youtubeRoom(bob);
    await beat(bob, roomB, newSession());
    await listen(alice, roomA, newSession(), 2);
    expect((await sessionRows(alice))[0]!.shared_seconds).toBe(0);
    expect((await db.query(`select 1 from public.listening_companions where user_id = any($1::uuid[])`, [[alice, bob]])).rows).toHaveLength(0);
  });

  it("never counts someone either of you blocked", async () => {
    const room = await youtubeRoom(alice, [bob]);
    await asUser(alice, () => db.query(`select public.block_user($1)`, [bob]));
    await beat(bob, room, newSession());
    await listen(alice, room, newSession(), 2);
    expect((await sessionRows(alice))[0]!.shared_seconds).toBe(0);
    expect((await db.query(`select 1 from public.listening_companions where user_id = any($1::uuid[])`, [[alice, bob]])).rows).toHaveLength(0);
  });

  it("records companions both ways, one row per day, adding up", async () => {
    const room = await youtubeRoom(alice, [bob]);
    const a = newSession();
    const b = newSession();
    await beat(alice, room, a);
    await beat(bob, room, b);
    for (let i = 0; i < 3; i += 1) {
      await beatAfter(alice, room, a, 30);
      await beatAfter(bob, room, b, 30);
    }
    const rows = (await db.query<{ user_id: string; other_user_id: string; seconds: number }>(`select user_id, other_user_id, seconds from public.listening_companions where user_id = any($1::uuid[]) order by user_id, other_user_id`, [[alice, bob]])).rows;
    expect(rows).toHaveLength(2);
    const byUser = Object.fromEntries(rows.map((row) => [row.user_id, row]));
    expect(byUser[alice]).toMatchObject({ other_user_id: bob, seconds: 90 });
    expect(byUser[bob]).toMatchObject({ other_user_id: alice, seconds: 90 });
  });

  it("looks at no more than ten companions at once", async () => {
    const guests: string[] = [];
    for (let i = 0; i < 12; i += 1) guests.push(await signUp(`Guest ${i}`));
    const room = await youtubeRoom(alice, guests);
    for (const guest of guests) await beat(guest, room, newSession());
    await listen(alice, room, newSession(), 2);
    const rows = await db.query(`select 1 from public.listening_companions where user_id = $1`, [alice]);
    expect(rows.rows).toHaveLength(10);
    expect((await sessionRows(alice))[0]!.shared_seconds).toBe(60);
  });
});

describe("the heartbeat: days and nights follow the person's own time zone", () => {
  /** A zone where it is currently the given local hour. */
  async function zoneAtHour(hour: number): Promise<string> {
    const utcHour = Number((await db.query<{ h: string }>(`select extract(hour from now() at time zone 'UTC')::int as h`)).rows[0]!.h);
    let offset = (hour - utcHour + 24) % 24;
    if (offset > 12) offset -= 24;
    return offset >= 0 ? `Etc/GMT-${offset}` : `Etc/GMT+${-offset}`;
  }

  it("credits night time only between midnight and five in the person's own zone", async () => {
    const night = await zoneAtHour(2);
    await asUser(alice, () => db.query(`select public.set_my_time_zone($1)`, [night]));
    const room = await youtubeRoom(alice);
    await listen(alice, room, newSession(), 2);
    expect((await sessionRows(alice))[0]!.night_seconds).toBe(60);

    const noon = await zoneAtHour(12);
    await asUser(bob, () => db.query(`select public.set_my_time_zone($1)`, [noon]));
    const room2 = await youtubeRoom(bob);
    await listen(bob, room2, newSession(), 2);
    expect((await sessionRows(bob))[0]!.night_seconds).toBe(0);
    // the day totals agree with the session
    expect(Number((await db.query<{ n: string }>(`select sum(night_seconds) as n from public.listening_days where user_id = $1`, [alice])).rows[0]!.n)).toBe(60);
  });

  it("files the time under the person's own calendar day", async () => {
    for (const [user, zone] of [[alice, "Pacific/Kiritimati"], [bob, "Pacific/Pago_Pago"]] as const) {
      await asUser(user, () => db.query(`select public.set_my_time_zone($1)`, [zone]));
      const room = await youtubeRoom(user);
      await listen(user, room, newSession(), 1);
      const day = (await db.query<{ day: string }>(`select to_char(day, 'YYYY-MM-DD') as day from public.listening_days where user_id = $1`, [user])).rows[0]!.day;
      const expected = (await db.query<{ d: string }>(`select to_char((now() at time zone $1)::date, 'YYYY-MM-DD') as d`, [zone])).rows[0]!.d;
      expect(day, zone).toBe(expected);
    }
  });

  it("uses UTC for someone who never chose a zone", async () => {
    const room = await youtubeRoom(alice);
    await listen(alice, room, newSession(), 1);
    const day = (await db.query<{ day: string }>(`select to_char(day, 'YYYY-MM-DD') as day from public.listening_days where user_id = $1`, [alice])).rows[0]!.day;
    expect(day).toBe((await db.query<{ d: string }>(`select to_char(now() at time zone 'UTC', 'YYYY-MM-DD') as d`)).rows[0]!.d);
  });
});

// ---------------------------------------------------------------- the table rules
describe("the table rules", () => {
  it("refuse impossible numbers even from the database owner", async () => {
    const base = { u: alice, day: "2026-12-14" };
    expect(await errorCode(() => db.query(`insert into public.listening_days (user_id, day, source, seconds) values ($1, $2, 'youtube', -1)`, [base.u, base.day]))).toBe("23514");
    expect(await errorCode(() => db.query(`insert into public.listening_days (user_id, day, source, seconds, shared_seconds) values ($1, $2, 'youtube', 10, 11)`, [base.u, base.day]))).toBe("23514");
    expect(await errorCode(() => db.query(`insert into public.listening_days (user_id, day, source, seconds, night_seconds) values ($1, $2, 'youtube', 10, 11)`, [base.u, base.day]))).toBe("23514");
    expect(await errorCode(() => db.query(`insert into public.listening_days (user_id, day, source, seconds) values ($1, $2, 'tidal', 10)`, [base.u, base.day]))).toBe("23514");
    expect(await errorCode(() => db.query(`insert into public.listening_tracks (user_id, day, provider, track_id, seconds) values ($1, $2, 'spotify', 'short', 10)`, [base.u, base.day]))).toBe("23514");
    expect(await errorCode(() => db.query(`insert into public.listening_tracks (user_id, day, provider, track_id, seconds) values ($1, $2, 'youtube', 'a b', 10)`, [base.u, base.day]))).toBe("23514");
    expect(await errorCode(() => db.query(`insert into public.listening_companions (user_id, day, other_user_id, seconds) values ($1, $2, $1, 10)`, [base.u, base.day]))).toBe("23514");
    expect(await errorCode(() => db.query(`insert into public.listening_sessions (user_id, client_session_id, source, credited_seconds, shared_seconds) values ($1, $2, 'youtube', 10, 20)`, [base.u, newSession()]))).toBe("23514");
    expect(await errorCode(() => db.query(`insert into public.listening_sessions (user_id, client_session_id, source) values ($1, $2, 'sonora')`, [base.u, newSession()]))).toBe("23514");
  });

  it("allow only one row per person, day and source", async () => {
    await putDay(alice, "2026-12-14", 100);
    expect(await errorCode(() => db.query(`insert into public.listening_days (user_id, day, source, seconds) values ($1, '2026-12-14', 'youtube', 5)`, [alice]))).toBe("23505");
  });
});

// ---------------------------------------------------------------- reading the summary
describe("the summary", () => {
  it("is empty and zero-filled for someone who never listened", async () => {
    const result = await summary(alice, "2026-12-08", "2026-12-14");
    expect(result.totals).toEqual({ seconds: 0, verified_seconds: 0, reported_seconds: 0, shared_seconds: 0, night_seconds: 0, sessions: 0, active_days: 0 });
    expect(result.days).toHaveLength(7);
    expect(result.days.every((day) => day.seconds === 0)).toBe(true);
    expect(result.days[0]!.day).toBe("2026-12-08");
    expect(result.days[6]!.day).toBe("2026-12-14");
    expect(result.first_day).toBeNull();
    expect(result.streak).toEqual({ current: 0, longest: 0 });
    expect(result.top_tracks).toEqual([]);
    expect(result.companions).toEqual([]);
    expect(result.time_zone).toBe("UTC");
  });

  it("refuses a range that makes no sense", async () => {
    for (const [from, to] of [["2026-12-14", "2026-12-13"], ["2025-12-01", "2026-12-14"], [null, "2026-12-14"], ["2026-12-01", null]]) {
      expect(await asUser(alice, () => errorMessage(() => db.query(`select public.get_listening_summary($1::date, $2::date)`, [from, to]))), `${from}..${to}`).toContain("invalid_range");
    }
    // exactly 366 days is the largest
    expect((await summary(alice, "2025-12-14", "2026-12-14")).days).toHaveLength(366);
  });

  it("adds up only your own days, inside the range, both ends included", async () => {
    await putDay(alice, "2026-12-07", 1000);
    await putDay(alice, "2026-12-08", 200);
    await putDay(alice, "2026-12-14", 300);
    await putDay(alice, "2026-12-15", 4000);
    await putDay(bob, "2026-12-10", 9999);
    const result = await summary(alice, "2026-12-08", "2026-12-14");
    expect(result.totals.seconds).toBe(500);
    expect(result.days.map((day) => day.seconds)).toEqual([200, 0, 0, 0, 0, 0, 300]);
    expect(result.first_day).toBe("2026-12-07");
  });

  it("keeps verified and reported time apart and sums them per day", async () => {
    await putDay(alice, "2026-12-14", 600, "youtube", { shared: 100, night: 50, sessions: 1 });
    await putDay(alice, "2026-12-14", 400, "spotify", { shared: 40, night: 0, sessions: 2 });
    const result = await summary(alice, "2026-12-14", "2026-12-14");
    expect(result.totals).toEqual({ seconds: 1000, verified_seconds: 600, reported_seconds: 400, shared_seconds: 140, night_seconds: 50, sessions: 3, active_days: 1 });
    expect(result.days).toEqual([{ day: "2026-12-14", seconds: 1000 }]);
  });

  it("calls a day active from two minutes, counting all sources together", async () => {
    await putDay(alice, "2026-12-10", 119);
    await putDay(alice, "2026-12-11", 120);
    await putDay(alice, "2026-12-12", 60, "youtube");
    await putDay(alice, "2026-12-12", 60, "spotify");
    await putDay(alice, "2026-12-13", 59, "youtube");
    await putDay(alice, "2026-12-13", 59, "spotify");
    expect((await summary(alice, "2026-12-08", "2026-12-14")).totals.active_days).toBe(2);
  });

  it("compares with the period of the same length just before", async () => {
    await putDay(alice, "2026-12-01", 111);
    await putDay(alice, "2026-12-07", 222);
    await putDay(alice, "2026-12-08", 5000);
    const result = await summary(alice, "2026-12-08", "2026-12-14");
    expect(result.previous).toEqual({ from: "2026-12-01", to: "2026-12-07", seconds: 333 });
    expect((await summary(alice, "2026-12-14", "2026-12-14")).previous).toEqual({ from: "2026-12-13", to: "2026-12-13", seconds: 0 });
  });

  it("counts streaks over your whole history: a gap breaks a run, and today or yesterday keeps it alive", async () => {
    const today = (await summary(alice, "2026-12-14", "2026-12-14")).today;
    const dayAt = (offset: number) => new Date(Date.parse(`${today}T00:00:00Z`) + offset * 86400000).toISOString().slice(0, 10);
    for (const offset of [-10, -9, -8, -7, -6]) await putDay(alice, dayAt(offset), 200); // a run of 5, long ago
    for (const offset of [-3, -2, -1, 0]) await putDay(alice, dayAt(offset), 150); // a run of 4 ending today
    const live = await summary(alice, dayAt(-2), dayAt(0));
    expect(live.streak).toEqual({ current: 4, longest: 5 });

    // a run that ended yesterday is still "current"
    await db.query(`delete from public.listening_days where user_id = $1 and day = $2`, [alice, dayAt(0)]);
    expect((await summary(alice, dayAt(-2), dayAt(0))).streak).toEqual({ current: 3, longest: 5 });

    // a run that ended two days ago is over
    await db.query(`delete from public.listening_days where user_id = $1 and day = $2`, [alice, dayAt(-1)]);
    expect((await summary(alice, dayAt(-2), dayAt(0))).streak).toEqual({ current: 0, longest: 5 });
  });

  it("does not let a day under two minutes extend a streak", async () => {
    const today = (await summary(alice, "2026-12-14", "2026-12-14")).today;
    const dayAt = (offset: number) => new Date(Date.parse(`${today}T00:00:00Z`) + offset * 86400000).toISOString().slice(0, 10);
    await putDay(alice, dayAt(0), 130);
    await putDay(alice, dayAt(-1), 119);
    await putDay(alice, dayAt(-2), 500);
    expect((await summary(alice, dayAt(-2), dayAt(0))).streak).toEqual({ current: 1, longest: 1 });
  });

  it("lists the ten most-listened songs, most first, with ties in a steady order", async () => {
    for (let i = 0; i < 12; i += 1) {
      await db.query(`insert into public.listening_tracks (user_id, day, provider, track_id, seconds) values ($1, '2026-12-14', 'youtube', $2, $3)`, [alice, `video${String(i).padStart(6, "0")}`, 100 + i]);
    }
    await db.query(`insert into public.listening_tracks (user_id, day, provider, track_id, seconds) values ($1, '2026-12-13', 'youtube', 'video000011', 50)`, [alice]);
    await db.query(`insert into public.listening_tracks (user_id, day, provider, track_id, seconds) values ($1, '2026-12-14', 'youtube', 'video000000', 5000)`, [bob]);
    const result = await summary(alice, "2026-12-13", "2026-12-14");
    expect(result.top_tracks).toHaveLength(10);
    expect(result.top_tracks[0]).toEqual({ provider: "youtube", id: "video000011", seconds: 161 + 0 });
    expect(result.top_tracks.map((track) => track.seconds)).toEqual([161, 110, 109, 108, 107, 106, 105, 104, 103, 102]);
    expect((await summary(alice, "2026-12-14", "2026-12-14")).top_tracks[0]).toMatchObject({ id: "video000011", seconds: 111 });
  });

  it("lists up to five companions with at least a minute together, most first, never blocked people, never yourself", async () => {
    const others: string[] = [];
    for (let i = 0; i < 7; i += 1) others.push(await signUp(`Companion ${i}`));
    for (const [i, other] of others.entries()) await db.query(`insert into public.listening_companions (user_id, day, other_user_id, seconds) values ($1, '2026-12-14', $2, $3)`, [alice, other, 800 - i * 100]);
    await db.query(`insert into public.listening_companions (user_id, day, other_user_id, seconds) values ($1, '2026-12-14', $2, 59)`, [alice, bob]);
    await db.query(`insert into public.listening_companions (user_id, day, other_user_id, seconds) values ($1, '2026-12-13', $2, 120)`, [others[0], alice]);
    let result = await summary(alice, "2026-12-14", "2026-12-14");
    expect(result.companions.map((c) => c.id)).toEqual(others.slice(0, 5));
    expect(result.companions[0]).toMatchObject({ display_name: "Companion 0", seconds: 800 });
    expect(result.companions.some((c) => c.id === bob)).toBe(false); // under a minute
    // a block removes someone from the list, whichever of you did it
    await asUser(alice, () => db.query(`select public.block_user($1)`, [others[0]]));
    await asUser(others[1]!, () => db.query(`select public.block_user($1)`, [alice]));
    result = await summary(alice, "2026-12-14", "2026-12-14");
    expect(result.companions.map((c) => c.id)).toEqual(others.slice(2, 7));
  });

  it("sums companion time over the range", async () => {
    await db.query(`insert into public.listening_companions (user_id, day, other_user_id, seconds) values ($1, '2026-12-13', $2, 40), ($1, '2026-12-14', $2, 40)`, [alice, bob]);
    expect((await summary(alice, "2026-12-13", "2026-12-14")).companions[0]).toMatchObject({ id: bob, seconds: 80 });
    expect((await summary(alice, "2026-12-14", "2026-12-14")).companions).toEqual([]);
  });

  it("is read in the person's own time zone for 'today'", async () => {
    await asUser(alice, () => db.query(`select public.set_my_time_zone('Pacific/Kiritimati')`));
    const result = await summary(alice, "2026-12-08", "2026-12-14");
    const expected = (await db.query<{ d: string }>(`select to_char((now() at time zone 'Pacific/Kiritimati')::date, 'YYYY-MM-DD') as d`)).rows[0]!.d;
    expect(result.time_zone).toBe("Pacific/Kiritimati");
    expect(result.today).toBe(expected);
  });

  it("allows 60 reads a minute per person", async () => {
    for (let i = 0; i < 60; i += 1) await summary(dave(), "2026-12-14", "2026-12-14");
    expect(await asUser(dave(), () => errorCode(() => db.query(`select public.get_listening_summary('2026-12-14', '2026-12-14')`)))).toBe("54000");
    await summary(alice, "2026-12-14", "2026-12-14");
  });
});

let daveId: string | null = null;
function dave(): string {
  if (!daveId) throw new Error("dave is created in the test below");
  return daveId;
}
beforeEach(async () => {
  daveId = await signUp("Dave Person");
});

describe("top songs for the genre chart", () => {
  const SP = (n: number) => `${"S".repeat(20)}${String(n).padStart(2, "0")}`;

  it("lists only your own Spotify songs in the range, most first, and clamps the limit", async () => {
    for (let i = 0; i < 5; i += 1) await db.query(`insert into public.listening_tracks (user_id, day, provider, track_id, seconds) values ($1, '2026-12-14', 'spotify', $2, $3)`, [alice, SP(i), 100 * (i + 1)]);
    await db.query(`insert into public.listening_tracks (user_id, day, provider, track_id, seconds) values ($1, '2026-12-14', 'youtube', 'video000000', 9999)`, [alice]);
    await db.query(`insert into public.listening_tracks (user_id, day, provider, track_id, seconds) values ($1, '2026-12-14', 'spotify', $2, 9999)`, [bob, SP(50)]);
    const top = (from: string, to: string, limit: number | null) =>
      asUser(alice, async () => (await db.query<{ provider: string; track_id: string; seconds: number }>(`select * from public.get_listening_top_tracks($1::date, $2::date, $3)`, [from, to, limit])).rows);
    const all = await top("2026-12-14", "2026-12-14", 40);
    expect(all.map((row) => row.track_id)).toEqual([SP(4), SP(3), SP(2), SP(1), SP(0)]);
    expect(all.every((row) => row.provider === "spotify")).toBe(true);
    expect(await top("2026-12-14", "2026-12-14", 2)).toHaveLength(2);
    expect(await top("2026-12-14", "2026-12-14", 0)).toHaveLength(1);
    expect(await top("2026-12-14", "2026-12-14", -5)).toHaveLength(1);
    expect(await top("2026-12-14", "2026-12-14", null)).toHaveLength(5);
    expect(await top("2026-12-01", "2026-12-13", 40)).toEqual([]);
    expect(await asUser(alice, () => errorMessage(() => db.query(`select * from public.get_listening_top_tracks('2026-12-14', '2026-12-01')`)))).toContain("invalid_range");
  });
});

// ---------------------------------------------------------------- erasing the record
describe("clearing your listening history", () => {
  it("erases all of yours and nothing of anyone else's", async () => {
    const room = await youtubeRoom(alice, [bob]);
    const a = newSession();
    const b = newSession();
    await beat(bob, room, b);
    await listen(alice, room, a, 2);
    await beatAfter(bob, room, b, 30);
    expect(await credited(alice)).toBe(60);
    expect(await credited(bob)).toBeGreaterThan(0);
    const bobBefore = await daySeconds(bob);
    await asUser(alice, () => db.query(`select public.clear_my_listening_history()`));
    for (const table of ["listening_sessions", "listening_days", "listening_tracks", "listening_companions"]) {
      expect((await db.query(`select 1 from public.${table} where user_id = $1`, [alice])).rows, table).toHaveLength(0);
    }
    expect(await daySeconds(bob)).toBe(bobBefore);
    expect(await credited(bob)).toBeGreaterThan(0);
    // the room carries on and a new session simply starts again
    expect(await beat(alice, room, a)).toBe("counted");
  });

  it("allows five a hour", async () => {
    for (let i = 0; i < 5; i += 1) await asUser(carol, () => db.query(`select public.clear_my_listening_history()`));
    expect(await asUser(carol, () => errorCode(() => db.query(`select public.clear_my_listening_history()`)))).toBe("54000");
  });
});
