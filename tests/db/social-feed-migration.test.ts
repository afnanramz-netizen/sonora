/**
 * Tests the REAL social-feed migration (migration 16) in an embedded Postgres, on
 * top of every earlier migration. Proves: events are written only by the database
 * at the moment the real thing happens, once each, and never for a private room;
 * the feed shows a person only what the owner's privacy, blocks and the room's
 * present state allow; ranking, filters and paging behave as documented; reactions
 * and "listening now" follow the same rules; live pings go only to people who may
 * see the event; and a fault in recording never breaks the thing that caused it.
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
  MIGRATIONS.achievements,
  MIGRATIONS.socialFeed,
];

let alice: string;
let bob: string;
let carol: string;
let dave: string;

beforeAll(async () => {
  db = await createDb(STACK());
});
beforeEach(async () => {
  // Every test starts with an empty feed and no pings; people are new each time.
  await db.query(`delete from public.activity_events`);
  await db.query(`delete from realtime.sent`);
  alice = await signUp("Alice Person");
  bob = await signUp("Bob Person");
  carol = await signUp("Carol Person");
  dave = await signUp("Dave Person");
});
afterAll(async () => {
  await db.close();
});

// ---------------------------------------------------------------- helpers
let counter = 0;
const newSession = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;

type EventRow = { id: string; kind: string; room_id: string | null; target_id: string | null; code: string | null; dedupe_key: string; hidden_at: string | null };
const rows = async (actor: string) =>
  (await db.query<EventRow>(`select id, kind, room_id, target_id, code, dedupe_key, hidden_at from public.activity_events where actor_id = $1 order by created_at, dedupe_key`, [actor])).rows;
const ofKind = async (actor: string, kind: string) => (await rows(actor)).filter((row) => row.kind === kind);
const countAll = async () => (await db.query<{ n: number }>(`select count(*)::int as n from public.activity_events`)).rows[0]!.n;

async function befriend(a: string, b: string) {
  await db.query(`insert into public.friendships (requester_id, addressee_id, status, responded_at) values ($1, $2, 'accepted', now())`, [a, b]);
}

async function privacy(user: string, parts: { profile?: string; activity?: string; achievements?: string }) {
  await db.query(`insert into public.user_privacy (user_id) values ($1) on conflict do nothing`, [user]);
  if (parts.profile) await db.query(`update public.user_privacy set profile_visibility = $2 where user_id = $1`, [user, parts.profile]);
  if (parts.activity) await db.query(`update public.user_privacy set activity_visibility = $2 where user_id = $1`, [user, parts.activity]);
  if (parts.achievements) await db.query(`update public.user_privacy set achievements_visibility = $2 where user_id = $1`, [user, parts.achievements]);
}

/** Opens a profile and its activity to everyone (so a follower, not only a friend, may see it). */
const openUp = (user: string) => privacy(user, { profile: "everyone", activity: "everyone", achievements: "everyone" });

async function follow(follower: string, target: string) {
  await db.query(`insert into public.user_privacy (user_id) values ($1) on conflict do nothing`, [target]);
  await db.query(`update public.user_privacy set profile_visibility = 'everyone' where user_id = $1`, [target]);
  await asUser(follower, () => db.query(`select public.follow_user($1)`, [target]));
}

async function createRoom(host: string, source: "youtube" | "spotify" = "spotify"): Promise<string> {
  const result = await asUser(host, () =>
    db.query<{ id: string }>(`insert into public.rooms (host_id, name, category, is_private, music_source) values ($1, $2, 'Music', $3, $4) returning id`, [host, `Room ${Math.random().toString(16).slice(2, 8)}`, source === "youtube", source]),
  );
  return result.rows[0]!.id;
}

const join = (room: string, user: string) => db.query(`insert into public.room_members (room_id, user_id, role) values ($1, $2, 'member') on conflict do nothing`, [room, user]);

const beat = (user: string, room: string, session: string, playing = true) =>
  asUser(user, () => db.query(`select public.listening_heartbeat($1, $2, $3, true, null)`, [room, session, playing]));

async function ageBeat(user: string, seconds: number) {
  await db.query(
    `update public.listening_sessions set last_beat_at = last_beat_at - make_interval(secs => $2)
      where id = (select id from public.listening_sessions where user_id = $1 order by last_beat_at desc limit 1)`,
    [user, seconds],
  );
}

async function listen(user: string, room: string, session: string, steps: number) {
  await beat(user, room, session);
  for (let i = 0; i < steps; i += 1) {
    await ageBeat(user, 30);
    await beat(user, room, session);
  }
}

/** An event written straight into the table (for ordering and paging tests). `ago` is in seconds. */
async function addEvent(actor: string, over: { ago?: number; kind?: string; room?: string; target?: string; code?: string } = {}): Promise<string> {
  const kind = over.kind ?? "achievement";
  const code = kind === "achievement" ? (over.code ?? "first_listen") : null;
  const result = await db.query<{ id: string }>(
    `insert into public.activity_events (actor_id, kind, room_id, target_id, code, dedupe_key, created_at)
     values ($1, $2, $3, $4, $5, $6, now() - make_interval(secs => $7)) returning id`,
    [actor, kind, over.room ?? null, over.target ?? null, code, `test:${++counter}:${Math.random().toString(16).slice(2)}`, over.ago ?? 0],
  );
  return result.rows[0]!.id;
}

/**
 * Sets `event`'s time to exactly `secs` seconds after `reference`'s time. The tie tests need two items whose
 * scores are EXACTLY equal; making them with two "now() minus N" inserts leaves them a few thousandths of a
 * second apart, so which one wins depended on how fast the machine was.
 */
async function pinTime(event: string, reference: string, secs: number): Promise<void> {
  await db.query(
    `update public.activity_events set created_at = (select created_at from public.activity_events where id = $2) + make_interval(secs => $3) where id = $1`,
    [event, reference, secs],
  );
}

type FeedItem = {
  id: string;
  kind: string;
  created_at: string;
  relationship: string;
  actor: { id: string; username: string; display_name: string; avatar_path: string | null };
  room: { id: string; name: string; category: string; music_source: string; member_count: number } | null;
  target: { id: string; username: string; display_name: string; avatar_path: string | null } | null;
  achievement: { code: string; name: string; category: string; rarity: string } | null;
  reactions: Record<string, number>;
  mine: string[];
};
type Feed = { items: FeedItem[]; next: { score: number; id: string } | null };

const feed = (viewer: string, filter = "all", limit = 20, cursor: Feed["next"] = null) =>
  asUser(viewer, async () => (await db.query<{ get_feed: Feed }>(`select public.get_feed($1, $2, $3::bigint, $4::uuid)`, [filter, limit, cursor?.score ?? null, cursor?.id ?? null])).rows[0]!.get_feed);
const feedKinds = async (viewer: string, filter = "all") => (await feed(viewer, filter)).items.map((item) => item.kind);
/** The ids of the named events, in the order the feed lists them (other items, such as your own follow notices, are left out). */
const orderOf = async (viewer: string, known: string[]) => (await feed(viewer)).items.map((item) => item.id).filter((id) => known.includes(id));
const feedActors = async (viewer: string, filter = "all") => (await feed(viewer, filter)).items.map((item) => item.actor.id);

type Now = { user: { id: string; username: string; display_name: string; avatar_path: string | null }; relationship: string; room: { id: string; name: string; category: string; music_source: string; member_count: number }; since: string };
const listeningNow = (viewer: string) => asUser(viewer, async () => (await db.query<{ get_listening_now: Now[] }>(`select public.get_listening_now()`)).rows[0]!.get_listening_now);

const toggle = (viewer: string, event: string, emoji = "❤️") =>
  asUser(viewer, async () => (await db.query<{ toggle_activity_reaction: { id: string; reactions: Record<string, number>; mine: string[] } }>(`select public.toggle_activity_reaction($1, $2)`, [event, emoji])).rows[0]!.toggle_activity_reaction);

const sent = async (topic: string) => (await db.query<{ event: string; new_row: Record<string, unknown> }>(`select event, new_row from realtime.sent where topic = $1 order by id`, [topic])).rows;
const clearSent = () => db.query(`delete from realtime.sent`);

const earned = async (user: string) => (await db.query<{ code: string }>(`select code from public.user_achievements where user_id = $1 order by code`, [user])).rows.map((row) => row.code);

// ---------------------------------------------------------------- setup and locking
describe("the migration", () => {
  it("is safe to run twice and keeps what was recorded", async () => {
    const room = await createRoom(alice);
    expect(await ofKind(alice, "room_opened")).toHaveLength(1);
    await db.exec(MIGRATIONS.socialFeed);
    const again = await ofKind(alice, "room_opened");
    expect(again).toHaveLength(1);
    expect(again[0]!.room_id).toBe(room);
    const policies = await db.query<{ n: number }>(`select count(*)::int as n from pg_policies where schemaname = 'realtime' and policyname = 'feed_owner_receives'`);
    expect(policies.rows[0]!.n).toBe(1);
    const triggers = await db.query<{ n: number }>(`select count(*)::int as n from pg_trigger where tgname like 'activity_on_%' and not tgisinternal`);
    expect(triggers.rows[0]!.n).toBe(6);
  });

  it("keeps both new tables away from browsers entirely", async () => {
    for (const table of ["activity_events", "activity_reactions"]) {
      const rls = await db.query<{ relrowsecurity: boolean }>(`select relrowsecurity from pg_class where oid = ('public.' || $1)::regclass`, [table]);
      expect(rls.rows[0]?.relrowsecurity, table).toBe(true);
      expect((await db.query(`select 1 from pg_policies where schemaname = 'public' and tablename = $1`, [table])).rows, `${table} policies`).toHaveLength(0);
      expect(await asUser(alice, () => errorCode(() => db.query(`select * from public.${table}`))), table).toBe("42501");
      expect(await asAnon(() => errorCode(() => db.query(`select * from public.${table}`))), table).toBe("42501");
      expect(await asUser(alice, () => errorCode(() => db.query(`delete from public.${table}`))), `${table} delete`).toBe("42501");
      expect(await asUser(alice, () => errorCode(() => db.query(`update public.${table} set created_at = now()`))), `${table} update`).toBe("42501");
    }
  });

  it("gives nobody a way to write an event or a reaction", async () => {
    expect(await asUser(alice, () => errorCode(() => db.query(`insert into public.activity_events (actor_id, kind, code, dedupe_key) values ($1, 'achievement', 'first_listen', 'forged-key-1')`, [alice])))).toBe("42501");
    const event = await addEvent(bob);
    expect(await asUser(alice, () => errorCode(() => db.query(`insert into public.activity_reactions (event_id, user_id, emoji) values ($1, $2, '❤️')`, [event, alice])))).toBe("42501");
  });

  it("lets signed-in people call only the four feed functions and the two privacy functions", async () => {
    const callable = ["get_feed(text, integer, bigint, uuid)", "get_listening_now()", "toggle_activity_reaction(uuid, text)", "hide_my_activity(uuid)", "set_my_privacy(text, text, text, text, text)", "get_my_privacy()"];
    for (const fn of callable) {
      const row = (await db.query<{ a: boolean; n: boolean }>(`select has_function_privilege('authenticated', 'public.${fn}', 'execute') as a, has_function_privilege('anon', 'public.${fn}', 'execute') as n`)).rows[0]!;
      expect(row.a, `${fn} authenticated`).toBe(true);
      expect(row.n, `${fn} anon`).toBe(false);
    }
    const internal = [
      "activity_can_see_person(uuid, uuid)",
      "activity_event_visible(text, uuid, uuid, uuid, text, uuid)",
      "activity_reactions_json(uuid, uuid)",
      "activity_record(uuid, text, uuid, uuid, text, text)",
      "activity_after_room()",
      "activity_after_room_event()",
      "activity_after_listening()",
      "activity_after_achievement()",
      "activity_after_follow()",
      "achv_after_activity_reaction()",
      "achievement_progress(uuid, text)",
      "effective_privacy(uuid)",
    ];
    for (const fn of internal) {
      const row = (await db.query<{ a: boolean; n: boolean }>(`select has_function_privilege('authenticated', 'public.${fn}', 'execute') as a, has_function_privilege('anon', 'public.${fn}', 'execute') as n`)).rows[0]!;
      expect(row, fn).toEqual({ a: false, n: false });
    }
  });

  it("refuses everything to someone who is not signed in", async () => {
    const event = await addEvent(bob);
    const sqls = [`select public.get_feed('all', 5, null, null)`, `select public.get_listening_now()`, `select public.toggle_activity_reaction('${event}', '❤️')`, `select public.hide_my_activity('${event}')`];
    for (const sql of sqls) expect(await asAnon(() => errorCode(() => db.query(sql))), sql).toBe("42501");
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '', false);`);
    try {
      for (const sql of sqls) expect(await errorMessage(() => db.query(sql)), sql).toContain("not_signed_in");
    } finally {
      await db.exec(`reset role;`);
    }
  });

  it("only accepts rows of a sensible shape", async () => {
    const room = await createRoom(alice);
    const insert = (kind: string, roomId: string | null, target: string | null, code: string | null, key = `shape-key-${++counter}`) =>
      errorCode(() => db.query(`insert into public.activity_events (actor_id, kind, room_id, target_id, code, dedupe_key) values ($1, $2, $3, $4, $5, $6)`, [alice, kind, roomId, target, code, key]));
    expect(await insert("room_opened", null, null, null)).toBe("23514"); // a room kind needs a room
    expect(await insert("room_opened", room, bob, null)).toBe("23514"); // and nothing else
    expect(await insert("room_joined", room, null, "first_listen")).toBe("23514");
    expect(await insert("achievement", null, null, null)).toBe("23514"); // needs a code
    expect(await insert("achievement", room, null, "first_listen")).toBe("23514");
    expect(await insert("achievement", null, null, "Bad Code!")).toBe("23514");
    expect(await insert("followed", null, null, null)).toBe("23514");
    expect(await insert("followed", null, alice, null)).toBe("23514"); // not yourself
    expect(await insert("shared", null, null, "first_listen")).toBe("23514"); // unknown kind
    expect(await insert("achievement", null, null, "first_listen", "short")).toBe("23514"); // key too short
    expect(await insert("followed", null, bob, null)).toBeNull();
  });

  it("allows one event per dedupe key and only the eight chat emoji as reactions", async () => {
    await db.query(`insert into public.activity_events (actor_id, kind, code, dedupe_key) values ($1, 'achievement', 'first_listen', 'same-key-123')`, [alice]);
    expect(await errorCode(() => db.query(`insert into public.activity_events (actor_id, kind, code, dedupe_key) values ($1, 'achievement', 'first_listen', 'same-key-123')`, [alice]))).toBe("23505");
    const event = await addEvent(alice);
    expect(await errorCode(() => db.query(`insert into public.activity_reactions (event_id, user_id, emoji) values ($1, $2, '💩')`, [event, bob]))).toBe("23514");
    await db.query(`insert into public.activity_reactions (event_id, user_id, emoji) values ($1, $2, '🔥')`, [event, bob]);
    expect(await errorCode(() => db.query(`insert into public.activity_reactions (event_id, user_id, emoji) values ($1, $2, '🔥')`, [event, bob]))).toBe("23505");
  });
});

// ---------------------------------------------------------------- the fifth privacy choice
describe("the fifth privacy choice: who sees your activity", () => {
  const save = (user: string, ...args: (string | null)[]) =>
    asUser(user, async () => (await db.query<{ set_my_privacy: Record<string, string> }>(`select public.set_my_privacy(${args.map((_, i) => `$${i + 1}`).join(", ")})`, args)).rows[0]!.set_my_privacy);
  const read = (user: string) => asUser(user, async () => (await db.query<{ get_my_privacy: Record<string, string> }>(`select public.get_my_privacy()`)).rows[0]!.get_my_privacy);

  it("is friends-only for everybody until they change it, and the other four defaults are untouched", async () => {
    expect(await read(alice)).toEqual({ profile_visibility: "friends", artists_visibility: "friends", history_visibility: "nobody", achievements_visibility: "friends", activity_visibility: "friends" });
    expect((await db.query<{ activity_visibility: string }>(`select * from public.effective_privacy($1)`, [alice])).rows[0]!.activity_visibility).toBe("friends");
  });

  it("saves the fifth choice, keeps it when an older four-value call is made, and sets it when given", async () => {
    expect(await save(alice, "friends", "friends", "nobody", "friends", "everyone")).toMatchObject({ activity_visibility: "everyone" });
    expect(await save(alice, "friends", "friends", "nobody", "everyone")).toMatchObject({ achievements_visibility: "everyone", activity_visibility: "everyone" });
    expect(await save(alice, "everyone", "friends", "nobody")).toMatchObject({ profile_visibility: "everyone", achievements_visibility: "everyone", activity_visibility: "everyone" });
    expect(await save(alice, "friends", "friends", "nobody", null, "nobody")).toMatchObject({ activity_visibility: "nobody", achievements_visibility: "everyone" });
    expect(await read(alice)).toMatchObject({ activity_visibility: "nobody" });
  });

  it("starts a new person's saved row at the defaults when only an older call is made", async () => {
    expect(await save(bob, "everyone", "everyone", "everyone")).toEqual({ profile_visibility: "everyone", artists_visibility: "everyone", history_visibility: "everyone", achievements_visibility: "friends", activity_visibility: "friends" });
  });

  it("refuses values that are not allowed, and nobody else's choices change", async () => {
    expect(await errorCode(() => save(alice, "friends", "friends", "nobody", "friends", "private"))).toBe("22023");
    expect(await errorCode(() => save(alice, "friends", "friends", "nobody", "friends", "Everyone"))).toBe("22023");
    expect(await errorCode(() => save(alice, "friends", "friends", "nobody", "friends", ""))).toBe("22023");
    expect(await errorCode(() => db.query(`insert into public.user_privacy (user_id, activity_visibility) values ($1, 'private')`, [alice]))).toBe("23514");
    expect(await read(alice)).toMatchObject({ activity_visibility: "friends" });
  });

  it("leaves exactly one set_my_privacy, still removing followers when the profile closes", async () => {
    expect((await db.query<{ n: number }>(`select count(*)::int as n from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'set_my_privacy'`)).rows[0]!.n).toBe(1);
    await follow(bob, alice);
    expect((await db.query(`select 1 from public.user_follows where followee_id = $1`, [alice])).rows).toHaveLength(1);
    await save(alice, "friends", "friends", "nobody");
    expect((await db.query(`select 1 from public.user_follows where followee_id = $1`, [alice])).rows).toHaveLength(0);
  });
});

// ---------------------------------------------------------------- what gets recorded
describe("what is recorded, and when", () => {
  it("records a public room being opened, once, and a private room never", async () => {
    const room = await createRoom(alice, "spotify");
    const opened = await ofKind(alice, "room_opened");
    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatchObject({ room_id: room, target_id: null, code: null, dedupe_key: `room_opened:${room}`, hidden_at: null });
    await createRoom(bob, "youtube");
    expect((await rows(bob)).filter((row) => row.kind.startsWith("room_"))).toEqual([]); // only Room Creator, an achievement, was recorded
  });

  it("records a room that is made public later, once however often the switch is flipped", async () => {
    const room = await createRoom(alice, "spotify");
    await db.query(`update public.rooms set is_private = true where id = $1`, [room]);
    await db.query(`update public.rooms set is_private = false where id = $1`, [room]);
    await db.query(`update public.rooms set is_private = true where id = $1`, [room]);
    await db.query(`update public.rooms set is_private = false where id = $1`, [room]);
    expect(await ofKind(alice, "room_opened")).toHaveLength(1);
    const hidden = await createRoom(bob, "spotify");
    await db.query(`update public.rooms set is_private = true where id = $1`, [hidden]);
    expect(await ofKind(bob, "room_opened")).toHaveLength(1); // opened as public, so it was recorded when it opened
    const later = await createRoom(carol, "spotify");
    await db.query(`delete from public.activity_events where room_id = $1`, [later]);
    await db.query(`update public.rooms set is_private = true where id = $1`, [later]);
    expect(await ofKind(carol, "room_opened")).toHaveLength(0);
    await db.query(`update public.rooms set is_private = false where id = $1`, [later]);
    expect(await ofKind(carol, "room_opened")).toHaveLength(1);
  });

  it("records joining a public room (not the host's own entry), once even after leaving and coming back", async () => {
    const room = await createRoom(alice);
    expect(await ofKind(alice, "room_joined")).toHaveLength(0);
    await join(room, bob);
    const joined = await ofKind(bob, "room_joined");
    expect(joined).toHaveLength(1);
    expect(joined[0]).toMatchObject({ room_id: room, dedupe_key: `room_joined:${room}:${bob}` });
    await db.query(`delete from public.room_members where room_id = $1 and user_id = $2`, [room, bob]);
    await join(room, bob);
    expect(await ofKind(bob, "room_joined")).toHaveLength(1);
    await join(room, carol);
    expect(await ofKind(carol, "room_joined")).toHaveLength(1);
  });

  it("never records joining a private room", async () => {
    const room = await createRoom(alice, "youtube");
    await join(room, bob);
    expect(await rows(bob)).toEqual([]);
    expect((await db.query<{ n: number }>(`select count(*)::int as n from public.activity_events where kind like 'room_%'`)).rows[0]!.n).toBe(0);
  });

  it("records a listening session in a public room once it passes two minutes, through the real heartbeat, once", async () => {
    const room = await createRoom(alice, "spotify");
    await join(room, bob);
    const session = newSession();
    await listen(bob, room, session, 2); // 60 credited seconds: not yet
    expect(await ofKind(bob, "room_listened")).toHaveLength(0);
    await ageBeat(bob, 30);
    await beat(bob, room, session);
    await ageBeat(bob, 30);
    await beat(bob, room, session);
    await ageBeat(bob, 30);
    await beat(bob, room, session);
    const listened = await ofKind(bob, "room_listened");
    expect(listened).toHaveLength(1);
    const sessionId = (await db.query<{ id: string }>(`select id from public.listening_sessions where user_id = $1`, [bob])).rows[0]!.id;
    expect(listened[0]).toMatchObject({ room_id: room, dedupe_key: `room_listened:${sessionId}` });
    await ageBeat(bob, 30);
    await beat(bob, room, session);
    expect(await ofKind(bob, "room_listened")).toHaveLength(1);
  });

  it("never records a listening session in a private room", async () => {
    const room = await createRoom(alice, "youtube");
    await join(room, bob);
    const sessionId = (await db.query<{ id: string }>(`insert into public.listening_sessions (user_id, client_session_id, room_id, source, credited_seconds) values ($1, $2, $3, 'youtube', 60) returning id`, [bob, newSession(), room])).rows[0]!.id;
    await db.query(`update public.listening_sessions set credited_seconds = 300, qualified_at = now() where id = $1`, [sessionId]);
    expect(await ofKind(bob, "room_listened")).toHaveLength(0);
    // a session whose room was deleted has no room to name either
    const gone = (await db.query<{ id: string }>(`insert into public.listening_sessions (user_id, client_session_id, source) values ($1, $2, 'spotify') returning id`, [carol, newSession()])).rows[0]!.id;
    await db.query(`update public.listening_sessions set credited_seconds = 300, qualified_at = now() where id = $1`, [gone]);
    expect(await ofKind(carol, "room_listened")).toHaveLength(0);
  });

  it("records an unlocked achievement, one event per achievement", async () => {
    await createRoom(alice, "youtube"); // unlocks Room Creator
    expect(await earned(alice)).toContain("room_creator");
    const events = await ofKind(alice, "achievement");
    expect(events.map((event) => event.code)).toEqual(["room_creator"]);
    expect(events[0]).toMatchObject({ dedupe_key: `achievement:${alice}:room_creator`, room_id: null, target_id: null });
    await db.query(`select public.evaluate_achievements($1)`, [alice]);
    expect(await ofKind(alice, "achievement")).toHaveLength(1);
  });

  it("records a follow, and a second follow after unfollowing adds nothing", async () => {
    await follow(alice, bob);
    const followed = await ofKind(alice, "followed");
    expect(followed).toHaveLength(1);
    expect(followed[0]).toMatchObject({ target_id: bob, room_id: null, code: null, dedupe_key: `followed:${alice}:${bob}` });
    await asUser(alice, () => db.query(`select public.unfollow_user($1)`, [bob]));
    await follow(alice, bob);
    expect(await ofKind(alice, "followed")).toHaveLength(1);
  });

  it("records at most 40 new events per person per hour and no more", async () => {
    for (let i = 0; i < 40; i += 1) await addEvent(alice);
    await follow(alice, bob);
    expect(await ofKind(alice, "followed")).toHaveLength(0);
    await db.query(`update public.activity_events set created_at = now() - interval '2 hours' where actor_id = $1`, [alice]);
    await follow(alice, carol);
    expect(await ofKind(alice, "followed")).toHaveLength(1);
  });

  it("never lets a fault in recording break the thing that caused it", async () => {
    await db.exec(`create or replace function public.activity_record(p_actor uuid, p_kind text, p_room uuid, p_target uuid, p_code text, p_key text) returns void language plpgsql as $$ begin raise exception 'boom'; end $$;`);
    try {
      const room = await createRoom(alice, "spotify");
      await join(room, bob);
      await follow(bob, carol);
      await db.query(`insert into public.user_achievements (user_id, code) values ($1, 'first_listen')`, [alice]);
      await db.query(`insert into public.listening_sessions (user_id, client_session_id, room_id, source) values ($1, $2, $3, 'spotify')`, [bob, newSession(), room]);
      await db.query(`update public.listening_sessions set credited_seconds = 300, qualified_at = now() where user_id = $1`, [bob]);
      expect((await db.query(`select 1 from public.rooms where id = $1`, [room])).rows).toHaveLength(1);
      expect((await db.query(`select 1 from public.room_members where room_id = $1 and user_id = $2`, [room, bob])).rows).toHaveLength(1);
      expect((await db.query(`select 1 from public.user_follows where follower_id = $1`, [bob])).rows).toHaveLength(1);
      expect((await db.query(`select 1 from public.user_achievements where user_id = $1 and code = 'first_listen'`, [alice])).rows).toHaveLength(1);
      expect(await countAll()).toBe(0);
    } finally {
      await db.exec(MIGRATIONS.socialFeed);
    }
  });

  it("goes away with the room and with the account", async () => {
    const room = await createRoom(alice, "spotify");
    await join(room, bob);
    await follow(carol, bob);
    const mine = await addEvent(bob);
    await db.query(`insert into public.activity_reactions (event_id, user_id, emoji) values ($1, $2, '🔥')`, [mine, alice]);
    await db.query(`delete from public.rooms where id = $1`, [room]);
    expect(await ofKind(alice, "room_opened")).toHaveLength(0);
    expect(await ofKind(bob, "room_joined")).toHaveLength(0);
    await db.query(`delete from auth.users where id = $1`, [bob]);
    expect(await rows(bob)).toEqual([]);
    expect(await ofKind(carol, "followed")).toHaveLength(0); // about someone who no longer exists
    expect((await db.query(`select 1 from public.activity_reactions`)).rows).toHaveLength(0);
  });
});

// ---------------------------------------------------------------- who sees what
describe("who sees an event", () => {
  const canSee = async (actor: string, viewer: string) =>
    (await db.query<{ ok: boolean }>(`select public.activity_can_see_person($1, $2) as ok`, [actor, viewer])).rows[0]!.ok;

  it("gives a person the right answer for every mix of profile choice, activity choice and relationship", async () => {
    const friend = await signUp("Friend");
    const stranger = await signUp("Stranger");
    await befriend(alice, friend);
    for (const profile of ["everyone", "friends", "private"]) {
      for (const activity of ["everyone", "friends", "nobody"]) {
        await privacy(alice, { profile, activity });
        const label = `${profile}/${activity}`;
        expect(await canSee(alice, alice), `${label} self`).toBe(true);
        expect(await canSee(alice, friend), `${label} friend`).toBe(profile !== "private" && activity !== "nobody");
        expect(await canSee(alice, stranger), `${label} stranger`).toBe(profile === "everyone" && activity === "everyone");
      }
    }
  });

  it("never shows an item of a kind it does not know", async () => {
    await privacy(alice, { profile: "everyone", activity: "everyone" });
    const unknown = (await db.query<{ v: boolean }>(`select public.activity_event_visible('mystery', $1, null, null, null, $2) as v`, [alice, bob])).rows[0]!.v;
    expect(unknown).toBe(false);
    expect((await db.query<{ v: boolean }>(`select public.activity_event_visible('achievement', $1, null, null, 'first_listen', $2) as v`, [alice, bob])).rows[0]!.v).toBe(false); // alice's achievements choice is friends and bob is no friend
  });

  it("answers no for a person who does not exist, nobody, and anyone blocked either way", async () => {
    await privacy(alice, { profile: "everyone", activity: "everyone" });
    expect(await canSee(alice, bob)).toBe(true);
    expect(await canSee("00000000-0000-4000-8000-00000000ffff", bob)).toBe(false);
    expect(await canSee("00000000-0000-4000-8000-00000000ffff", "00000000-0000-4000-8000-00000000ffff")).toBe(false);
    expect((await db.query<{ ok: boolean }>(`select public.activity_can_see_person(null, $1) as ok`, [bob])).rows[0]!.ok).toBe(false);
    expect((await db.query<{ ok: boolean }>(`select public.activity_can_see_person($1, null) as ok`, [bob])).rows[0]!.ok).toBe(false);
    await db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [bob, alice]);
    expect(await canSee(alice, bob)).toBe(false);
    expect(await canSee(bob, alice)).toBe(false);
    expect(await canSee(alice, alice)).toBe(true);
  });

  it("shows you yourself, your friends and the people you follow, and nobody else", async () => {
    await befriend(alice, bob);
    await openUp(carol);
    await follow(alice, carol);
    await openUp(dave); // everyone could see dave, but alice neither follows nor befriends him
    const stranger = await signUp("Stranger");
    for (const person of [alice, bob, carol, dave, stranger]) await createRoom(person, "spotify");
    const actors = new Set(await feedActors(alice));
    expect(actors).toEqual(new Set([alice, bob, carol]));
  });

  it("hides a follower's view of someone whose activity choice is friends-only (the default), until they open it up", async () => {
    await follow(alice, carol);
    await createRoom(carol, "spotify");
    expect(await feedActors(alice)).not.toContain(carol);
    await privacy(carol, { activity: "everyone" });
    expect(await feedActors(alice)).toContain(carol);
    await privacy(carol, { activity: "nobody" });
    expect(await feedActors(alice)).not.toContain(carol);
    expect(await feedActors(carol)).toContain(carol); // you always see your own
  });

  it("shows a friend someone's activity unless they chose nobody or a private profile", async () => {
    await befriend(alice, bob);
    await createRoom(bob, "spotify");
    expect(await feedActors(alice)).toContain(bob);
    await privacy(bob, { activity: "everyone" });
    expect(await feedActors(alice)).toContain(bob);
    await privacy(bob, { activity: "nobody" });
    expect(await feedActors(alice)).not.toContain(bob);
    await privacy(bob, { activity: "everyone", profile: "private" });
    expect(await feedActors(alice)).not.toContain(bob);
    await privacy(bob, { activity: "friends", profile: "friends" });
    expect(await feedActors(alice)).toContain(bob);
  });

  it("hides both people from each other the moment either blocks the other", async () => {
    await befriend(alice, bob);
    await createRoom(alice, "spotify");
    await createRoom(bob, "spotify");
    expect(await feedActors(alice)).toContain(bob);
    expect(await feedActors(bob)).toContain(alice);
    await db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [alice, bob]);
    expect(await feedActors(alice)).not.toContain(bob);
    expect(await feedActors(bob)).not.toContain(alice);
    await db.query(`delete from public.user_blocks`);
    await db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [bob, alice]);
    expect(await feedActors(alice)).not.toContain(bob);
    expect(await feedActors(bob)).not.toContain(alice);
  });

  it("shows an achievement only if the owner's achievements choice allows the viewer, and keeps their room activity visible", async () => {
    await befriend(alice, bob);
    await db.query(`insert into public.user_achievements (user_id, code) values ($1, 'first_listen')`, [bob]);
    await createRoom(bob, "spotify");
    expect(await feedKinds(alice)).toContain("achievement");
    await privacy(bob, { achievements: "nobody" });
    const kinds = await feedKinds(alice);
    expect(kinds).not.toContain("achievement");
    expect(kinds).toContain("room_opened");
    expect(await feedKinds(bob)).toContain("achievement"); // the owner always sees their own
    await privacy(bob, { achievements: "everyone" });
    expect(await feedKinds(alice)).toContain("achievement");
  });

  it("stops showing an achievement that has been switched off", async () => {
    await befriend(alice, bob);
    await db.query(`insert into public.user_achievements (user_id, code) values ($1, 'first_listen')`, [bob]);
    expect(await feedKinds(alice)).toContain("achievement");
    await db.query(`update public.achievement_definitions set active = false where code = 'first_listen'`);
    try {
      expect(await feedKinds(alice)).not.toContain("achievement");
    } finally {
      await db.query(`update public.achievement_definitions set active = true where code = 'first_listen'`);
    }
  });

  it("shows room events only while the room is public and open", async () => {
    await befriend(alice, bob);
    const room = await createRoom(bob, "spotify");
    await join(room, carol);
    expect(await feedKinds(alice)).toContain("room_opened");
    await db.query(`update public.rooms set is_private = true where id = $1`, [room]);
    expect(await feedKinds(alice)).not.toContain("room_opened");
    await db.query(`update public.rooms set is_private = false where id = $1`, [room]);
    expect(await feedKinds(alice)).toContain("room_opened");
    await asUser(bob, () => db.query(`select public.close_room($1)`, [room]));
    expect(await feedKinds(alice)).not.toContain("room_opened");
  });

  it("never names a private room, even to a friend of the host", async () => {
    await befriend(alice, bob);
    const room = await createRoom(bob, "youtube");
    await join(room, carol);
    const everything = JSON.stringify(await feed(alice));
    expect(everything).not.toContain(room);
    expect((await feed(alice)).items.filter((item) => item.room !== null)).toEqual([]);
  });

  it("shows a follow to the actor's friends only while it still stands and the viewer may open the followed profile", async () => {
    await befriend(alice, bob);
    await follow(bob, carol); // carol's profile is open to everyone now
    expect(await feedKinds(alice)).toContain("followed");
    await privacy(carol, { profile: "friends" }); // alice is not carol's friend
    expect(await feedKinds(alice)).not.toContain("followed");
    await privacy(carol, { profile: "everyone" });
    expect(await feedKinds(alice)).toContain("followed");
    await asUser(bob, () => db.query(`select public.unfollow_user($1)`, [carol]));
    expect(await feedKinds(alice)).not.toContain("followed");
    await follow(bob, carol);
    expect(await feedKinds(alice)).toContain("followed");
    await db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [alice, carol]);
    expect(await feedKinds(alice)).not.toContain("followed");
  });

  it("shows a follow to the person who was followed", async () => {
    await befriend(alice, bob);
    await follow(bob, alice);
    const item = (await feed(alice)).items.find((entry) => entry.kind === "followed");
    expect(item?.target?.id).toBe(alice);
    expect(item?.actor.id).toBe(bob);
    await privacy(alice, { profile: "private" });
    expect(await feedKinds(alice)).toContain("followed"); // still your own follow notice about you
  });

  it("lets you remove your own items for everyone, only yours, and never re-posts them", async () => {
    await befriend(alice, bob);
    const room = await createRoom(bob, "spotify");
    const event = (await ofKind(bob, "room_opened"))[0]!.id;
    expect((await feed(alice)).items.map((item) => item.id)).toContain(event);
    expect(await asUser(alice, () => errorMessage(() => db.query(`select public.hide_my_activity($1)`, [event])))).toContain("event_not_found");
    expect((await feed(alice)).items.map((item) => item.id)).toContain(event);
    await asUser(bob, () => db.query(`select public.hide_my_activity($1)`, [event]));
    expect((await feed(alice)).items.map((item) => item.id)).not.toContain(event);
    expect((await feed(bob)).items.map((item) => item.id)).not.toContain(event);
    expect(await asUser(bob, () => errorMessage(() => db.query(`select public.hide_my_activity($1)`, [event])))).toContain("event_not_found");
    expect(await asUser(bob, () => errorMessage(() => db.query(`select public.hide_my_activity('00000000-0000-4000-8000-00000000fff0')`)))).toContain("event_not_found");
    await db.query(`update public.rooms set is_private = true where id = $1`, [room]);
    await db.query(`update public.rooms set is_private = false where id = $1`, [room]);
    expect(await ofKind(bob, "room_opened")).toHaveLength(1);
    expect((await ofKind(bob, "room_opened"))[0]!.hidden_at).not.toBeNull();
    expect((await feed(bob)).items.filter((item) => item.kind === "room_opened")).toEqual([]);
  });
});

// ---------------------------------------------------------------- the feed itself
describe("the feed: contents, ranking, filters and pages", () => {
  it("shows what each item is about, with only the fields the screen needs", async () => {
    await befriend(alice, bob);
    const room = await createRoom(bob, "spotify");
    await join(room, carol);
    const items = (await feed(alice)).items;
    const opened = items.find((item) => item.kind === "room_opened")!;
    expect(Object.keys(opened).sort()).toEqual(["achievement", "actor", "created_at", "id", "kind", "mine", "reactions", "relationship", "room", "target"]);
    expect(Object.keys(opened.actor).sort()).toEqual(["avatar_path", "display_name", "id", "username"]);
    expect(opened).toMatchObject({ relationship: "friend", target: null, achievement: null, reactions: {}, mine: [] });
    expect(opened.room).toMatchObject({ id: room, category: "Music", music_source: "spotify", member_count: 2 });
    expect(Object.keys(opened.room!).sort()).toEqual(["category", "id", "member_count", "music_source", "name"]);
    const achievement = items.find((item) => item.kind === "achievement" && item.actor.id === bob);
    expect(achievement?.achievement).toMatchObject({ code: "room_creator", name: "Room Creator", rarity: "common" });
    expect(Object.keys(achievement!.achievement!).sort()).toEqual(["category", "code", "name", "rarity"]);
  });

  it("labels yourself, your friends and the people you follow", async () => {
    await befriend(alice, bob);
    await openUp(carol);
    await follow(alice, carol);
    for (const person of [alice, bob, carol]) await addEvent(person);
    const by = Object.fromEntries((await feed(alice)).items.map((item) => [item.actor.id, item.relationship]));
    expect(by).toEqual({ [alice]: "self", [bob]: "friend", [carol]: "following" });
  });

  it("lists a friend you also follow once, as a friend", async () => {
    await befriend(alice, bob);
    await openUp(bob);
    await follow(alice, bob);
    await addEvent(bob);
    const items = (await feed(alice)).items.filter((item) => item.actor.id === bob);
    expect(items).toHaveLength(1);
    expect(items[0]!.relationship).toBe("friend");
  });

  it("filters by friends, rooms and achievements", async () => {
    await befriend(alice, bob);
    await openUp(carol);
    await follow(alice, carol);
    await createRoom(bob, "spotify"); // room_opened + room_creator achievement
    await createRoom(carol, "spotify");
    await createRoom(alice, "spotify");
    const all = await feedKinds(alice);
    expect(all.filter((kind) => kind === "room_opened")).toHaveLength(3);
    const friends = await feed(alice, "friends");
    expect(new Set(friends.items.map((item) => item.actor.id))).toEqual(new Set([bob]));
    const rooms = await feedKinds(alice, "rooms");
    expect(rooms).toEqual(["room_opened", "room_opened", "room_opened"]);
    const achievements = await feedKinds(alice, "achievements");
    expect(achievements.length).toBeGreaterThan(0);
    expect(new Set(achievements)).toEqual(new Set(["achievement"]));
  });

  it("shows every kind of room item in the Rooms view and nothing else", async () => {
    await befriend(alice, bob);
    const room = await createRoom(carol, "spotify");
    const kinds = ["room_opened", "room_joined", "room_listened"];
    const ids: string[] = [];
    for (const kind of kinds) ids.push(await addEvent(bob, { kind, room }));
    ids.push(await addEvent(bob, { kind: "followed", target: carol }));
    await follow(bob, carol);
    ids.push(await addEvent(bob)); // an achievement
    const shown = (await feed(alice, "rooms")).items;
    expect(shown.map((item) => item.kind).sort()).toEqual([...kinds].sort());
    expect((await feed(alice, "achievements")).items.map((item) => item.kind)).toEqual(["achievement"]);
  });

  it("refuses a filter it does not know", async () => {
    for (const filter of ["everything", "ALL", "", "rooms;drop"]) expect(await errorMessage(() => feed(alice, filter)), filter).toContain("invalid_filter");
    expect(await asUser(alice, () => errorMessage(() => db.query(`select public.get_feed(null)`)))).toContain("invalid_filter");
  });

  it("puts a friend's older item above a followed person's newer one, within the head start", async () => {
    await befriend(alice, bob);
    await openUp(carol);
    await follow(alice, carol);
    const friendOld = await addEvent(bob, { ago: 2 * 3600 }); // +3 h head start: as new as 1 h in the future
    const followNew = await addEvent(carol, { ago: 1800 }); // +1 h head start: 30 min in the future
    expect(await orderOf(alice, [friendOld, followNew])).toEqual([friendOld, followNew]);
  });

  it("lets a newer item win once it is more than the head start newer", async () => {
    await befriend(alice, bob);
    await openUp(carol);
    await follow(alice, carol);
    const friendOld = await addEvent(bob, { ago: 4 * 3600 });
    const followNew = await addEvent(carol, { ago: 1800 });
    expect(await orderOf(alice, [followNew, friendOld])).toEqual([followNew, friendOld]);
  });

  it("gives your own items no head start", async () => {
    await befriend(alice, bob);
    const own = await addEvent(alice, { ago: 3600 });
    const friend = await addEvent(bob, { ago: 7200 }); // 2 h old + 3 h head start beats 1 h old
    expect(await orderOf(alice, [friend, own])).toEqual([friend, own]);
    const olderFriend = await addEvent(bob, { ago: 5 * 3600 + 1800 }); // 5.5 h old + 3 h: behind your 1 h old item
    expect(await orderOf(alice, [friend, own, olderFriend])).toEqual([friend, own, olderFriend]);
  });

  it("gives people you follow an hour's head start, and none to yourself for sharing your own interests", async () => {
    await openUp(carol);
    await follow(alice, carol);
    await db.query(`update public.profiles set favorite_genres = array['Jazz'] where id = $1`, [alice]); // alice "shares" Jazz with herself: no bonus for that
    const own = await addEvent(alice, { ago: 1800 }); // 30 min old, no head start
    const followed = await addEvent(carol, { ago: 4500 }); // 75 min old + 1 h follow head start = as good as 15 min old: ahead of yours
    expect(await orderOf(alice, [own, followed])).toEqual([followed, own]);
    const olderOwn = await addEvent(alice, { ago: 3600 }); // 60 min old, no head start
    const followedOlder = await addEvent(carol, { ago: 7200 }); // 2 h old + 1 h = as good as 1 h old: ties with yours, the later id first
    await pinTime(followedOlder, olderOwn, -3600); // exactly 1 h older than yours, so the tie is exact
    const tie = await orderOf(alice, [olderOwn, followedOlder]);
    expect(tie).toEqual([olderOwn, followedOlder].sort((a, b) => (a < b ? 1 : -1)));
  });

  it("adds an hour for a shared favourite genre or interest, only for other people", async () => {
    await openUp(bob);
    await openUp(carol);
    await follow(alice, bob);
    await follow(alice, carol);
    await db.query(`update public.profiles set favorite_genres = array['Jazz', 'Lo-Fi'] where id = $1`, [alice]);
    await db.query(`update public.profiles set listening_interests = array['JAZZ'] where id = $1`, [bob]); // shares Jazz, in another case
    await db.query(`update public.profiles set favorite_genres = array['Metal'] where id = $1`, [carol]);
    const shared = await addEvent(bob, { ago: 5400 }); // 1.5 h old, +1 h follow +1 h shared: 0.5 h in the future
    const other = await addEvent(carol, { ago: 1800 }); // 30 min old, +1 h follow: 0.5 h in the future... a tie broken by newest id
    await pinTime(other, shared, 3600); // exactly 1 h newer than the first, so the tie is exact
    const result = await orderOf(alice, [shared, other]);
    expect(result).toHaveLength(2);
    // Equal scores: the later id comes first.
    expect(result).toEqual([shared, other].sort((a, b) => (a < b ? 1 : -1)));
    const more = await addEvent(bob, { ago: 4000 }); // 66 min old +2 h = 54 min ahead; carol's 30 min item +1 h = 30 min ahead
    expect((await orderOf(alice, [shared, other, more]))[0]).toBe(more);
  });

  it("gives someone with no shared words no bonus and an empty tag list no error", async () => {
    await openUp(bob);
    await follow(alice, bob);
    await db.query(`update public.profiles set favorite_genres = '{}', listening_interests = '{}' where id in ($1, $2)`, [alice, bob]);
    const event = await addEvent(bob);
    expect(await orderOf(alice, [event])).toEqual([event]);
  });

  it("shows only the last 30 days", async () => {
    await befriend(alice, bob);
    const fresh = await addEvent(bob, { ago: 29 * 86400 });
    await addEvent(bob, { ago: 31 * 86400 });
    expect((await feed(alice)).items.map((item) => item.id)).toEqual([fresh]);
  });

  it("pages through everything once, newest first, with no repeats and no gaps", async () => {
    await befriend(alice, bob);
    const made: string[] = [];
    for (let i = 0; i < 7; i += 1) made.push(await addEvent(bob, { ago: (i + 1) * 600 }));
    const seen: string[] = [];
    let cursor: Feed["next"] = null;
    const sizes: number[] = [];
    for (let guard = 0; guard < 10; guard += 1) {
      const page: Feed = await feed(alice, "all", 3, cursor);
      sizes.push(page.items.length);
      seen.push(...page.items.map((item) => item.id));
      if (!page.next) break;
      cursor = page.next;
    }
    expect(sizes).toEqual([3, 3, 1]);
    expect(seen).toEqual(made); // newest (smallest "ago") first
    expect(new Set(seen).size).toBe(7);
  });

  it("returns no 'next' when the last page is exactly full", async () => {
    await befriend(alice, bob);
    for (let i = 0; i < 4; i += 1) await addEvent(bob, { ago: (i + 1) * 60 });
    const first = await feed(alice, "all", 2);
    expect(first.next).not.toBeNull();
    const second = await feed(alice, "all", 2, first.next);
    expect(second.items).toHaveLength(2);
    expect(second.next).toBeNull();
  });

  it("skips what the viewer may not see without leaving a hole in a page", async () => {
    await befriend(alice, bob);
    await befriend(alice, carol);
    await privacy(carol, { activity: "nobody" });
    const keep: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      await addEvent(carol, { ago: i * 60 + 5 }); // hidden from alice, interleaved
      keep.push(await addEvent(bob, { ago: i * 60 + 30 }));
    }
    const page = await feed(alice, "all", 3);
    expect(page.items.map((item) => item.id)).toEqual(keep.slice(0, 3));
    const rest = await feed(alice, "all", 3, page.next);
    expect(rest.items.map((item) => item.id)).toEqual(keep.slice(3));
    expect(rest.next).toBeNull();
  });

  it("clamps the page size and requires a whole cursor", async () => {
    await befriend(alice, bob);
    for (let i = 0; i < 32; i += 1) await addEvent(bob, { ago: (i + 1) * 60 });
    expect((await feed(alice, "all", 0)).items).toHaveLength(1);
    expect((await feed(alice, "all", -5)).items).toHaveLength(1);
    const big = await feed(alice, "all", 1000);
    expect(big.items).toHaveLength(30);
    expect(big.next).not.toBeNull();
    expect(await asUser(alice, () => errorMessage(() => db.query(`select public.get_feed('all', 5, 100::bigint, null)`)))).toContain("invalid_cursor");
    expect(await asUser(alice, () => errorMessage(() => db.query(`select public.get_feed('all', 5, null, '00000000-0000-4000-8000-00000000fff0')`)))).toContain("invalid_cursor");
    expect((await asUser(alice, async () => (await db.query<{ get_feed: Feed }>(`select public.get_feed('all', null, null, null)`)).rows[0]!.get_feed)).items).toHaveLength(20);
  });

  it("is empty, not an error, for someone with no connections and no activity", async () => {
    expect(await feed(alice)).toEqual({ items: [], next: null });
  });

  it("limits how often the feed can be read", async () => {
    for (let i = 0; i < 120; i += 1) await feed(alice, "all", 1);
    expect(await errorCode(() => feed(alice, "all", 1))).toBe("54000");
    expect(await feed(bob, "all", 1)).toEqual({ items: [], next: null });
  });

  it("shows reaction counts and which are yours, leaving out people you have blocked", async () => {
    await befriend(alice, bob);
    await befriend(alice, carol);
    await befriend(alice, dave);
    const event = await addEvent(bob);
    await db.query(`insert into public.activity_reactions (event_id, user_id, emoji) values ($1, $2, '❤️'), ($1, $3, '❤️'), ($1, $3, '🔥'), ($1, $4, '🔥')`, [event, alice, carol, dave]);
    let item = (await feed(alice)).items.find((entry) => entry.id === event)!;
    expect(item.reactions).toEqual({ "❤️": 2, "🔥": 2 });
    expect(item.mine).toEqual(["❤️"]);
    await db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [alice, dave]);
    item = (await feed(alice)).items.find((entry) => entry.id === event)!;
    expect(item.reactions).toEqual({ "❤️": 2, "🔥": 1 });
  });
});

// ---------------------------------------------------------------- listening now
describe("listening now", () => {
  async function liveListener(user: string, room: string) {
    await beat(user, room, newSession());
  }

  it("shows a friend who is playing in a public room right now, naming the room and nothing about the song", async () => {
    await befriend(alice, bob);
    const room = await createRoom(carol, "spotify");
    await join(room, bob);
    expect(await listeningNow(alice)).toEqual([]);
    await liveListener(bob, room);
    const now = await listeningNow(alice);
    expect(now).toHaveLength(1);
    expect(now[0]).toMatchObject({ relationship: "friend", user: { id: bob }, room: { id: room, category: "Music", music_source: "spotify", member_count: 2 } });
    expect(Object.keys(now[0]!).sort()).toEqual(["relationship", "room", "since", "user"]);
    expect(Object.keys(now[0]!.room).sort()).toEqual(["category", "id", "member_count", "music_source", "name"]);
  });

  it("shows a person you follow only when their activity is open to you", async () => {
    await follow(alice, carol);
    const room = await createRoom(bob, "spotify");
    await join(room, carol);
    await liveListener(carol, room);
    expect(await listeningNow(alice)).toEqual([]);
    await privacy(carol, { activity: "everyone" });
    const now = await listeningNow(alice);
    expect(now.map((entry) => [entry.user.id, entry.relationship])).toEqual([[carol, "following"]]);
  });

  it("does not show strangers, yourself, or anyone whose beat is old or not good", async () => {
    const room = await createRoom(carol, "spotify");
    for (const user of [alice, bob, dave]) await join(room, user);
    await befriend(alice, bob);
    await openUp(dave); // everyone, but alice neither follows nor befriends dave
    await liveListener(alice, room);
    await liveListener(bob, room);
    await liveListener(dave, room);
    expect((await listeningNow(alice)).map((entry) => entry.user.id)).toEqual([bob]);
    await ageBeat(bob, 74);
    expect((await listeningNow(alice)).map((entry) => entry.user.id)).toEqual([bob]);
    await ageBeat(bob, 2);
    expect(await listeningNow(alice)).toEqual([]);
    await ageBeat(bob, -200);
    expect((await listeningNow(alice)).map((entry) => entry.user.id)).toEqual([bob]);
    await beat(bob, room, (await db.query<{ client_session_id: string }>(`select client_session_id from public.listening_sessions where user_id = $1`, [bob])).rows[0]!.client_session_id, false);
    expect(await listeningNow(alice)).toEqual([]);
  });

  it("never shows a private room, a closed room, a hidden person or a blocked one", async () => {
    await befriend(alice, bob);
    await befriend(alice, carol);
    const spotify = await createRoom(dave, "spotify");
    for (const user of [bob, carol]) await join(spotify, user);
    await liveListener(bob, spotify);
    await liveListener(carol, spotify);
    expect((await listeningNow(alice)).map((entry) => entry.user.id).sort()).toEqual([bob, carol].sort());
    await privacy(carol, { activity: "nobody" });
    expect((await listeningNow(alice)).map((entry) => entry.user.id)).toEqual([bob]);
    await db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [alice, bob]);
    expect(await listeningNow(alice)).toEqual([]);
    await db.query(`delete from public.user_blocks`);
    await db.query(`update public.rooms set is_private = true where id = $1`, [spotify]);
    expect(await listeningNow(alice)).toEqual([]);
    await db.query(`update public.rooms set is_private = false where id = $1`, [spotify]);
    expect((await listeningNow(alice)).map((entry) => entry.user.id)).toEqual([bob]);
    await asUser(dave, () => db.query(`select public.close_room($1)`, [spotify]));
    expect(await listeningNow(alice)).toEqual([]);
  });

  it("never shows a private YouTube room's listeners", async () => {
    await befriend(alice, bob);
    const room = await createRoom(carol, "youtube");
    await join(room, bob);
    await db.query(`insert into public.listening_sessions (user_id, client_session_id, room_id, source, last_ok, last_beat_at) values ($1, $2, $3, 'youtube', true, now())`, [bob, newSession(), room]);
    expect(await listeningNow(alice)).toEqual([]);
  });

  it("lists at most 20 people, most recent first", async () => {
    const room = await createRoom(dave, "spotify");
    const crowd: string[] = [];
    for (let i = 0; i < 22; i += 1) {
      const person = await signUp(`Listener ${i}`);
      await befriend(alice, person);
      await join(room, person);
      await liveListener(person, room);
      crowd.push(person);
    }
    await db.query(`update public.listening_sessions set last_beat_at = now() - interval '5 seconds' where user_id = $1`, [crowd[0]!]);
    const now = await listeningNow(alice);
    expect(now).toHaveLength(20);
    expect(new Set(now.map((entry) => entry.user.id)).size).toBe(20);
    expect(now.map((entry) => entry.user.id)).not.toContain(crowd[0]); // the oldest beat is the one left out... it is not among the 20 newest
  });

  it("is limited in how often it can be asked", async () => {
    for (let i = 0; i < 60; i += 1) await listeningNow(alice);
    expect(await errorCode(() => listeningNow(alice))).toBe("54000");
  });
});

// ---------------------------------------------------------------- reactions
describe("reacting to feed items", () => {
  it("adds a reaction, takes it away on the second press, and keeps each emoji separate", async () => {
    await befriend(alice, bob);
    const event = await addEvent(bob);
    expect(await toggle(alice, event, "❤️")).toEqual({ id: event, reactions: { "❤️": 1 }, mine: ["❤️"] });
    expect(await toggle(alice, event, "🔥")).toMatchObject({ reactions: { "❤️": 1, "🔥": 1 }, mine: ["❤️", "🔥"].sort() });
    expect(await toggle(alice, event, "❤️")).toMatchObject({ reactions: { "🔥": 1 }, mine: ["🔥"] });
    expect(await toggle(alice, event, "🔥")).toEqual({ id: event, reactions: {}, mine: [] });
    expect((await db.query(`select 1 from public.activity_reactions`)).rows).toHaveLength(0);
  });

  it("lets you react to your own item and to a friend's, and counts each person once per emoji", async () => {
    await befriend(alice, bob);
    await befriend(alice, carol);
    const event = await addEvent(alice);
    await toggle(alice, event, "👍");
    await toggle(bob, event, "👍");
    await toggle(carol, event, "👍");
    expect((await toggle(carol, event, "🎉")).reactions).toEqual({ "👍": 3, "🎉": 1 });
  });

  it("accepts the eight chat emoji and nothing else", async () => {
    await befriend(alice, bob);
    const event = await addEvent(bob);
    for (const emoji of ["👍", "❤️", "😂", "🎉", "😮", "😢", "🔥", "👀"]) expect((await toggle(alice, event, emoji)).mine).toContain(emoji);
    for (const bad of ["💩", "", "like", "👍👍", " "]) expect(await asUser(alice, () => errorMessage(() => db.query(`select public.toggle_activity_reaction($1, $2)`, [event, bad]))), bad).toContain("invalid_emoji");
    expect(await asUser(alice, () => errorMessage(() => db.query(`select public.toggle_activity_reaction($1, null)`, [event])))).toContain("invalid_emoji");
  });

  it("says 'not found' for anything the person cannot see, the same as for something that does not exist", async () => {
    const stranger = await addEvent(dave); // alice is not connected to dave
    await openUp(dave);
    const message = async (event: string) => asUser(alice, () => errorMessage(() => db.query(`select public.toggle_activity_reaction($1, '❤️')`, [event])));
    expect(await message(stranger)).toContain("event_not_found");
    expect(await message("00000000-0000-4000-8000-00000000fff0")).toContain("event_not_found");
    await befriend(alice, bob);
    const hidden = await addEvent(bob);
    await db.query(`update public.activity_events set hidden_at = now() where id = $1`, [hidden]);
    expect(await message(hidden)).toContain("event_not_found");
    const secret = await addEvent(bob);
    await privacy(bob, { activity: "nobody" });
    expect(await message(secret)).toContain("event_not_found");
    await privacy(bob, { activity: "friends" });
    await db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [bob, alice]);
    expect(await message(secret)).toContain("event_not_found");
    expect((await db.query(`select 1 from public.activity_reactions`)).rows).toHaveLength(0);
  });

  it("lets someone who only follows react to the followed person's visible items", async () => {
    await openUp(carol);
    await follow(alice, carol);
    const event = await addEvent(carol);
    expect((await toggle(alice, event, "🎉")).mine).toEqual(["🎉"]);
    await privacy(carol, { activity: "friends" });
    expect(await asUser(alice, () => errorMessage(() => db.query(`select public.toggle_activity_reaction($1, '🎉')`, [event])))).toContain("event_not_found");
  });

  it("limits how often a person can remove items", async () => {
    const events: string[] = [];
    for (let i = 0; i < 61; i += 1) events.push(await addEvent(alice, { ago: i }));
    for (const event of events.slice(0, 60)) await asUser(alice, () => db.query(`select public.hide_my_activity($1)`, [event]));
    expect(await asUser(alice, () => errorCode(() => db.query(`select public.hide_my_activity($1)`, [events[60]!])))).toBe("54000");
  });

  it("is limited in how often a person can react", async () => {
    await befriend(alice, bob);
    const event = await addEvent(bob);
    for (let i = 0; i < 120; i += 1) await toggle(alice, event, "👍");
    expect(await asUser(alice, () => errorCode(() => db.query(`select public.toggle_activity_reaction($1, '👍')`, [event])))).toBe("54000");
  });
});

// ---------------------------------------------------------------- Community Star
describe("Community Star counts feed reactions too", () => {
  const stars = (user: string) => db.query<{ p: number }>(`select public.achievement_progress($1, 'reactions_received') as p`, [user]).then((r) => r.rows[0]!.p);
  const react = (event: string, user: string, emoji = "👍") => db.query(`insert into public.activity_reactions (event_id, user_id, emoji) values ($1, $2, $3)`, [event, user, emoji]);

  it("says what it counts now", async () => {
    const description = (await db.query<{ description: string }>(`select description from public.achievement_definitions where code = 'community_star'`)).rows[0]!.description;
    expect(description).toContain("messages and feed posts");
  });

  it("counts a reaction on your feed item, once per person and item, never your own, never from a blocked person", async () => {
    const event = await addEvent(alice);
    await react(event, bob);
    await react(event, bob, "🔥");
    expect(await stars(alice)).toBe(1);
    await react(event, alice);
    expect(await stars(alice)).toBe(1);
    await react(event, carol);
    expect(await stars(alice)).toBe(2);
    await db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [alice, carol]);
    expect(await stars(alice)).toBe(1);
  });

  it("does not count a reaction on an item you removed from your feed", async () => {
    const event = await addEvent(alice);
    await react(event, bob);
    expect(await stars(alice)).toBe(1);
    await db.query(`update public.activity_events set hidden_at = now() where id = $1`, [event]);
    expect(await stars(alice)).toBe(0);
  });

  it("adds messages and feed items together under the ten-per-person cap", async () => {
    const room = await createRoom(alice, "spotify");
    for (let i = 0; i < 6; i += 1) {
      const message = (await db.query<{ id: string }>(`insert into public.messages (room_id, sender_id, body) values ($1, $2, 'hi') returning id`, [room, alice])).rows[0]!.id;
      await db.query(`insert into public.message_reactions (message_id, user_id, emoji) values ($1, $2, '👍')`, [message, bob]);
      await react(await addEvent(alice), bob);
    }
    expect(await stars(alice)).toBe(10); // twelve items from bob, ten counted
    await react(await addEvent(alice), carol);
    expect(await stars(alice)).toBe(11);
  });

  it("unlocks Community Star through real reactions on the feed, from five different people", async () => {
    const reactors: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      const person = await signUp(`Fan ${i}`);
      await befriend(alice, person);
      reactors.push(person);
    }
    const events: string[] = [];
    for (let i = 0; i < 10; i += 1) events.push(await addEvent(alice));
    for (const person of reactors.slice(0, 4)) for (const event of events) await toggle(person, event, "❤️");
    expect(await stars(alice)).toBe(40);
    expect(await earned(alice)).not.toContain("community_star");
    for (const event of events.slice(0, 9)) await toggle(reactors[4]!, event, "❤️");
    expect(await earned(alice)).not.toContain("community_star");
    await toggle(reactors[4]!, events[9]!, "❤️");
    expect(await stars(alice)).toBe(50);
    expect(await earned(alice)).toContain("community_star");
    await clearSent();
  });

  it("never lets a fault in the achievement check stop a reaction", async () => {
    await befriend(alice, bob);
    const event = await addEvent(alice);
    await db.exec(`create or replace function public.evaluate_achievements(p_user uuid, p_rules text[] default null) returns integer language plpgsql as $$ begin raise exception 'boom'; end $$;`);
    try {
      expect((await toggle(bob, event, "🔥")).reactions).toEqual({ "🔥": 1 });
    } finally {
      await db.exec(MIGRATIONS.achievements);
      await db.exec(MIGRATIONS.socialFeed);
    }
  });

  it("still counts message reactions exactly as before", async () => {
    const room = await createRoom(alice, "spotify");
    const message = (await db.query<{ id: string }>(`insert into public.messages (room_id, sender_id, body) values ($1, $2, 'hi') returning id`, [room, alice])).rows[0]!.id;
    await db.query(`insert into public.message_reactions (message_id, user_id, emoji) values ($1, $2, '👍'), ($1, $3, '👍')`, [message, bob, alice]);
    expect(await stars(alice)).toBe(1);
    await db.query(`update public.messages set deleted_at = now() where id = $1`, [message]);
    expect(await stars(alice)).toBe(0);
  });
});

// ---------------------------------------------------------------- live pings
describe("live pings", () => {
  it("tells each person who may see a new event, on their own channel, and nobody else", async () => {
    await befriend(alice, bob);
    await openUp(carol);
    await follow(dave, alice);
    await openUp(alice);
    await follow(carol, alice);
    await clearSent();
    await createRoom(alice, "spotify");
    const topics = (await db.query<{ topic: string }>(`select distinct topic from realtime.sent where topic like 'feed:%' order by topic`)).rows.map((row) => row.topic);
    expect(topics).toEqual([`feed:${bob}`, `feed:${carol}`, `feed:${dave}`].sort());
    expect(await sent(`feed:${alice}`)).toEqual([]);
    const ping = (await sent(`feed:${bob}`))[0]!;
    expect(ping.event).toBe("feed");
    expect(ping.new_row).toEqual({ kind: "feed" });
  });

  it("does not tell people who may not see it", async () => {
    await befriend(alice, bob);
    await befriend(alice, carol);
    await db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [carol, alice]);
    await clearSent();
    await createRoom(alice, "spotify");
    expect((await sent(`feed:${bob}`)).length).toBeGreaterThan(0);
    expect(await sent(`feed:${carol}`)).toEqual([]);
    await privacy(alice, { activity: "nobody" });
    await clearSent();
    await createRoom(alice, "spotify");
    expect((await db.query(`select 1 from realtime.sent where topic like 'feed:%'`)).rows).toEqual([]);
  });

  it("sends nothing for a private room, and nothing again for something already recorded", async () => {
    await befriend(alice, bob);
    await db.query(`insert into public.user_achievements (user_id, code) values ($1, 'room_creator')`, [alice]); // so the first room unlocks nothing new
    await clearSent();
    const room = await createRoom(alice, "youtube");
    await join(room, bob);
    expect((await db.query(`select 1 from realtime.sent where topic like 'feed:%'`)).rows).toEqual([]);
    const pub = await createRoom(alice, "spotify");
    await clearSent();
    await db.query(`update public.rooms set is_private = true where id = $1`, [pub]);
    await db.query(`update public.rooms set is_private = false where id = $1`, [pub]);
    expect((await db.query(`select 1 from realtime.sent where topic like 'feed:%'`)).rows).toEqual([]);
  });

  it("pokes at most 100 people for one event", async () => {
    await openUp(alice);
    const crowd = (await db.query<{ id: string }>(
      `insert into auth.users (email) select 'crowd' || g || '@example.com' from generate_series(1, 105) g returning id`,
    )).rows.map((row) => row.id);
    await db.query(`insert into public.user_follows (follower_id, followee_id) select u, $2 from unnest($1::uuid[]) u`, [crowd, alice]);
    await clearSent();
    await createRoom(alice, "spotify");
    const n = (await db.query<{ n: number }>(`select count(distinct topic)::int as n from realtime.sent where topic like 'feed:%'`)).rows[0]!.n;
    expect(n).toBe(100);
  });

  it("lets a person receive only their own feed channel, and no browser send on it", async () => {
    async function receivable(userId: string, topic: string, extension = "broadcast") {
      await db.query(`insert into realtime.messages (topic, extension) values ($1, $2)`, [topic, extension]);
      return asUser(userId, async () => {
        await db.exec(`select set_config('realtime.topic', '${topic}', false);`);
        try {
          return (await db.query(`select 1 from realtime.messages where topic = '${topic}' and extension = '${extension}'`)).rows.length > 0;
        } finally {
          await db.exec(`select set_config('realtime.topic', '', false);`);
        }
      });
    }
    expect(await receivable(alice, `feed:${alice}`)).toBe(true);
    expect(await receivable(bob, `feed:${alice}`)).toBe(false);
    expect(await receivable(alice, `feed:${alice}`, "presence")).toBe(false);
    for (const topic of [`feed:${alice}:x`, `feed:`, `feed:not-a-uuid`, `FEED:${alice}`, `feed:${alice.toUpperCase()}`, `inbox:${bob}`, ` feed:${alice}`]) {
      expect(await receivable(alice, topic), topic).toBe(false);
    }
    expect(await asUser(alice, () => errorCode(() => db.query(`insert into realtime.messages (topic, extension) values ($1, 'broadcast')`, [`feed:${bob}`])))).toBe("42501");
    expect((await db.query<{ id: string | null }>(`select public.feed_id_from_topic($1) as id`, [`feed:${alice}`])).rows[0]!.id).toBe(alice);
    expect((await db.query<{ id: string | null }>(`select public.feed_id_from_topic($1) as id`, [`feed:${alice}x`])).rows[0]!.id).toBeNull();
  });
});
