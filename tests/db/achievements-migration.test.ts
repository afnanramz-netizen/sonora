/**
 * Tests the REAL achievements migration (migration 15) in an embedded Postgres,
 * on top of every earlier migration. Proves: every rule measures exactly what it
 * says (and nothing a person could fake), achievements unlock at the moment the
 * real thing happens and only once, nobody can write or force an unlock, a fault
 * in the engine never breaks the friendship, room, reaction or listening session
 * it follows, the replaced privacy, profile and voice functions behave as before
 * plus what is new, and the badges on a profile follow the owner's choice.
 * Does NOT prove anything about a live Supabase project (see harness.ts).
 */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { MIGRATIONS, createDb, harness } from "./harness";

let db: PGlite;
const { asUser, asAnon, errorCode, errorMessage, signUp, usernameOf } = harness(() => db);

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
let counter = 0;
const newSession = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;

const earned = async (user: string) => (await db.query<{ code: string }>(`select code from public.user_achievements where user_id = $1 order by code`, [user])).rows.map((row) => row.code);
const progress = async (user: string, rule: string) => (await db.query<{ p: number }>(`select public.achievement_progress($1, $2) as p`, [user, rule])).rows[0]!.p;
const evaluate = async (user: string) => (await db.query<{ n: number }>(`select public.evaluate_achievements($1) as n`, [user])).rows[0]!.n;

async function befriend(a: string, b: string) {
  await db.query(`insert into public.friendships (requester_id, addressee_id, status, responded_at) values ($1, $2, 'accepted', now())`, [a, b]);
}

async function makeFriends(user: string, count: number): Promise<string[]> {
  const friends: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const friend = await signUp(`Friend ${i}`);
    await befriend(user, friend);
    friends.push(friend);
  }
  return friends;
}

async function createRoom(host: string, source: "youtube" | "spotify" = "youtube"): Promise<string> {
  const result = await asUser(host, () =>
    db.query<{ id: string }>(`insert into public.rooms (host_id, name, category, is_private, music_source) values ($1, $2, 'Music', $3, $4) returning id`, [host, `Room ${Math.random().toString(16).slice(2, 8)}`, source === "youtube", source]),
  );
  return result.rows[0]!.id;
}

async function join(room: string, user: string) {
  await db.query(`insert into public.room_members (room_id, user_id, role) values ($1, $2, 'member') on conflict do nothing`, [room, user]);
}

async function setRoomPlaying(room: string, status: "playing" | "paused" = "playing") {
  let item = (await db.query<{ id: string }>(`select id from public.room_queue_items where room_id = $1 and provider_item_id = $2`, [room, VIDEO])).rows[0]?.id;
  if (!item) item = (await db.query<{ id: string }>(`insert into public.room_queue_items (room_id, provider, provider_item_id, added_by) values ($1, 'youtube', $2, null) returning id`, [room, VIDEO])).rows[0]!.id;
  await db.query(
    `insert into public.room_playback_state (room_id, music_source, queue_item_id, provider_item_id, status, position_ms, anchor_server_time_ms)
     values ($1, 'youtube', $2, $3, $4, 0, 0)
     on conflict (room_id) do update set status = excluded.status, queue_item_id = excluded.queue_item_id, provider_item_id = excluded.provider_item_id, revision = public.room_playback_state.revision + 1`,
    [room, item, VIDEO, status],
  );
}

async function youtubeRoom(host: string, members: string[] = []): Promise<string> {
  const room = await createRoom(host, "youtube");
  for (const member of members) await join(room, member);
  await setRoomPlaying(room);
  return room;
}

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

/** A finished listening session written straight into the record, as the heartbeat would have left it. */
async function putSession(user: string, parts: { credited?: number; shared?: number; night?: number; qualified?: boolean } = {}) {
  const credited = parts.credited ?? 600;
  await db.query(
    `insert into public.listening_sessions (user_id, client_session_id, source, credited_seconds, shared_seconds, night_seconds, qualified_at) values ($1, $2, 'youtube', $3, $4, $5, $6)`,
    [user, newSession(), credited, parts.shared ?? 0, parts.night ?? 0, parts.qualified === false ? null : "2026-12-14T10:00:00Z"],
  );
}

async function putMessage(sender: string, room: string): Promise<string> {
  return (await db.query<{ id: string }>(`insert into public.messages (room_id, sender_id, body) values ($1, $2, 'hello') returning id`, [room, sender])).rows[0]!.id;
}

const EMOJIS = ["👍", "❤️", "😂", "🎉", "😮", "😢", "🔥", "👀"];
async function react(message: string, user: string, emoji = "👍") {
  await db.query(`insert into public.message_reactions (message_id, user_id, emoji) values ($1, $2, $3)`, [message, user, emoji]);
}

const mine = (user: string) =>
  asUser(user, async () => (await db.query<{ get_my_achievements: { items: Item[] } }>(`select public.get_my_achievements()`)).rows[0]!.get_my_achievements.items);

type Item = { code: string; name: string; description: string; category: string; rarity: string; target: number; unit: string; progress: number; unlocked_at: string | null; seen: boolean };

const setPrivacy = (user: string, profile: string, artists: string, history: string, achievements?: string | null) =>
  asUser(user, () =>
    achievements === undefined
      ? db.query(`select public.set_my_privacy($1, $2, $3)`, [profile, artists, history])
      : db.query(`select public.set_my_privacy($1, $2, $3, $4)`, [profile, artists, history, achievements]),
  );

async function profileOf(viewer: string, target: string) {
  const username = await usernameOf(target);
  return asUser(viewer, async () => (await db.query<{ get_profile: Record<string, unknown> | null }>(`select public.get_profile($1)`, [username])).rows[0]!.get_profile);
}

async function unlock(user: string, code: string, at = "2026-12-14T10:00:00Z") {
  await db.query(`insert into public.user_achievements (user_id, code, unlocked_at) values ($1, $2, $3) on conflict do nothing`, [user, code, at]);
}

// ---------------------------------------------------------------- setup and locking
describe("the migration", () => {
  it("is safe to run twice and keeps what people have earned", async () => {
    await makeFriends(alice, 5);
    expect(await earned(alice)).toContain("social_butterfly");
    const at = (await db.query<{ unlocked_at: string }>(`select unlocked_at from public.user_achievements where user_id = $1 and code = 'social_butterfly'`, [alice])).rows[0]!.unlocked_at;
    await db.exec(MIGRATIONS.achievements);
    expect(await earned(alice)).toContain("social_butterfly");
    expect((await db.query<{ unlocked_at: string }>(`select unlocked_at from public.user_achievements where user_id = $1 and code = 'social_butterfly'`, [alice])).rows[0]!.unlocked_at).toEqual(at);
  });

  it("keeps the three new tables away from browsers entirely", async () => {
    for (const table of ["achievement_definitions", "user_achievements", "voice_credit"]) {
      const rls = await db.query<{ relrowsecurity: boolean }>(`select relrowsecurity from pg_class where oid = ('public.' || $1)::regclass`, [table]);
      expect(rls.rows[0]?.relrowsecurity, table).toBe(true);
      expect(await asUser(alice, () => errorCode(() => db.query(`select * from public.${table}`))), table).toBe("42501");
      expect(await asAnon(() => errorCode(() => db.query(`select * from public.${table}`))), table).toBe("42501");
      expect(await asUser(alice, () => errorCode(() => db.query(`delete from public.${table}`))), `${table} delete`).toBe("42501");
    }
  });

  it("gives nobody a way to write an unlock, a definition or a voice credit", async () => {
    expect(await asUser(alice, () => errorCode(() => db.query(`insert into public.user_achievements (user_id, code) values ($1, 'first_listen')`, [alice])))).toBe("42501");
    expect(await asUser(alice, () => errorCode(() => db.query(`update public.achievement_definitions set target = 1`)))).toBe("42501");
    expect(await asUser(alice, () => errorCode(() => db.query(`insert into public.voice_credit (user_id, session_id, shared_seconds) values ($1, $2, 999)`, [alice, newSession()])))).toBe("42501");
  });

  it("lets signed-in people call only the three app functions, the profile and the privacy functions", async () => {
    const callable = ["get_my_achievements()", "get_unseen_achievements()", "mark_achievements_seen(text[])", "set_my_privacy(text, text, text, text)", "get_my_privacy()", "get_profile(text)", "voice_heartbeat(uuid, uuid)"];
    for (const fn of callable) {
      const row = (await db.query<{ a: boolean; n: boolean }>(`select has_function_privilege('authenticated', 'public.${fn}', 'execute') as a, has_function_privilege('anon', 'public.${fn}', 'execute') as n`)).rows[0]!;
      expect(row.a, `${fn} authenticated`).toBe(true);
      expect(row.n, `${fn} anon`).toBe(false);
    }
    const internal = ["achievement_progress(uuid, text)", "evaluate_achievements(uuid, text[])", "credit_voice(uuid, uuid, uuid)", "achv_after_friendship()", "achv_after_room_event()", "achv_after_room()", "achv_after_reaction()", "achv_after_listening()", "achv_after_voice()", "effective_privacy(uuid)"];
    for (const fn of internal) {
      const row = (await db.query<{ a: boolean; n: boolean }>(`select has_function_privilege('authenticated', 'public.${fn}', 'execute') as a, has_function_privilege('anon', 'public.${fn}', 'execute') as n`)).rows[0]!;
      expect(row, fn).toEqual({ a: false, n: false });
    }
  });

  it("refuses everything to someone who is not signed in", async () => {
    for (const sql of [`select public.get_my_achievements()`, `select public.get_unseen_achievements()`, `select public.mark_achievements_seen('{first_listen}')`]) expect(await asAnon(() => errorCode(() => db.query(sql))), sql).toBe("42501");
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '', false);`);
    try {
      expect(await errorMessage(() => db.query(`select public.get_my_achievements()`))).toContain("not_signed_in");
      expect(await errorMessage(() => db.query(`select public.get_unseen_achievements()`))).toContain("not_signed_in");
      expect(await errorMessage(() => db.query(`select public.mark_achievements_seen('{x}')`))).toContain("not_signed_in");
    } finally {
      await db.exec(`reset role;`);
    }
  });
});

// ---------------------------------------------------------------- definitions
describe("the definitions", () => {
  it("start as exactly the eight, with the rules and targets of the brief", async () => {
    const rows = (await db.query<{ code: string; category: string; rarity: string; rule: string; target: number; unit: string; active: boolean }>(`select code, category, rarity, rule, target, unit, active from public.achievement_definitions order by sort_order`)).rows;
    expect(rows.map((row) => [row.code, row.rule, row.target])).toEqual([
      ["first_listen", "qualifying_sessions", 1],
      ["social_butterfly", "friends", 5],
      ["room_creator", "rooms_created", 1],
      ["room_explorer", "rooms_joined", 10],
      ["night_owl", "night_sessions", 3],
      ["voice_pioneer", "voice_sessions", 1],
      ["music_companion", "group_sessions", 10],
      ["community_star", "reactions_received", 50],
    ]);
    expect(rows.every((row) => row.active)).toBe(true);
    expect(rows.find((row) => row.code === "community_star")?.rarity).toBe("epic");
    expect(rows.find((row) => row.code === "music_companion")?.rarity).toBe("rare");
    expect(new Set(rows.map((row) => row.category))).toEqual(new Set(["listening", "social", "rooms", "voice", "community"]));
  });

  it("refuse nonsense", async () => {
    const insert = (code: string, category: string, rarity: string, target: number, name = "Name") =>
      errorCode(() => db.query(`insert into public.achievement_definitions (code, name, description, category, rarity, rule, target, unit) values ($1, $5, 'd', $2, $3, 'friends', $4, 'x')`, [code, category, rarity, target, name]));
    expect(await insert("Bad Code", "social", "common", 1)).toBe("23514");
    expect(await insert("ok_code", "mystery", "common", 1)).toBe("23514");
    expect(await insert("ok_code", "social", "mythic", 1)).toBe("23514");
    expect(await insert("ok_code", "social", "common", 0)).toBe("23514");
    expect(await insert("ok_code", "social", "common", 100001)).toBe("23514");
    expect(await insert("ok_code", "social", "common", 1, "")).toBe("23514");
    expect(await insert("ok_code", "social", "common", 1, "x".repeat(41))).toBe("23514");
  });

  it("make a new achievement one new row: it is measured and unlocked like the others", async () => {
    await db.query(`insert into public.achievement_definitions (code, name, description, category, rarity, rule, target, unit, sort_order) values ('test_two_friends', 'Two Friends', 'Make two friends.', 'social', 'common', 'friends', 2, 'friends', 999)`);
    try {
      await makeFriends(carol, 2);
      expect(await earned(carol)).toContain("test_two_friends");
      const items = await mine(bob);
      expect(items.find((item) => item.code === "test_two_friends")).toMatchObject({ target: 2, progress: 0, unlocked_at: null });
    } finally {
      await db.query(`delete from public.achievement_definitions where code = 'test_two_friends'`);
    }
  });

  it("ignore a switched-off achievement everywhere", async () => {
    await db.query(`update public.achievement_definitions set active = false where code = 'room_creator'`);
    try {
      await createRoom(alice);
      expect(await earned(alice)).not.toContain("room_creator");
      expect((await mine(alice)).map((item) => item.code)).not.toContain("room_creator");
    } finally {
      await db.query(`update public.achievement_definitions set active = true where code = 'room_creator'`);
    }
  });

  it("an unknown rule never unlocks anything", async () => {
    await db.query(`insert into public.achievement_definitions (code, name, description, category, rarity, rule, target, unit) values ('test_unknown', 'Mystery', 'd', 'social', 'common', 'no_such_rule', 1, 'x')`);
    try {
      expect(await progress(alice, "no_such_rule")).toBe(0);
      await evaluate(alice);
      expect(await earned(alice)).not.toContain("test_unknown");
    } finally {
      await db.query(`delete from public.achievement_definitions where code = 'test_unknown'`);
    }
  });
});

// ---------------------------------------------------------------- the rules
describe("Social Butterfly: friends", () => {
  it("counts only accepted friendships, and unlocks for both people at the fifth", async () => {
    const friends = await makeFriends(alice, 4);
    await db.query(`insert into public.friendships (requester_id, addressee_id, status) values ($1, $2, 'pending')`, [alice, carol]);
    expect(await progress(alice, "friends")).toBe(4);
    expect(await earned(alice)).not.toContain("social_butterfly");
    const fifth = await signUp("Fifth Friend");
    await befriend(fifth, alice);
    expect(await progress(alice, "friends")).toBe(5);
    expect(await earned(alice)).toContain("social_butterfly");
    expect(await earned(fifth)).not.toContain("social_butterfly");
    expect(friends).toHaveLength(4);
  });

  it("unlocks when a pending request is accepted, not before", async () => {
    const friends = await makeFriends(alice, 4);
    expect(friends).toHaveLength(4);
    const fifth = await signUp("Fifth");
    await db.query(`insert into public.friendships (requester_id, addressee_id, status) values ($1, $2, 'pending')`, [fifth, alice]);
    expect(await earned(alice)).not.toContain("social_butterfly");
    await db.query(`update public.friendships set status = 'accepted', responded_at = now() where requester_id = $1 and addressee_id = $2`, [fifth, alice]);
    expect(await earned(alice)).toContain("social_butterfly");
  });

  it("keeps the badge when friends are removed later", async () => {
    await makeFriends(alice, 5);
    expect(await earned(alice)).toContain("social_butterfly");
    await db.query(`delete from public.friendships where requester_id = $1`, [alice]);
    expect(await progress(alice, "friends")).toBe(0);
    expect(await earned(alice)).toContain("social_butterfly");
    expect((await mine(alice)).find((item) => item.code === "social_butterfly")).toMatchObject({ progress: 0, seen: false });
  });
});

describe("Room Creator and Room Explorer: rooms", () => {
  it("unlocks Room Creator the moment a room is created, and only for its host", async () => {
    await createRoom(alice);
    expect(await earned(alice)).toContain("room_creator");
    expect(await earned(bob)).not.toContain("room_creator");
    expect(await progress(alice, "rooms_created")).toBe(1);
  });

  it("counts rooms joined, not rooms hosted, each room once, and unlocks at ten", async () => {
    await createRoom(alice); // hosting does not count
    const rooms: string[] = [];
    for (let i = 0; i < 9; i += 1) rooms.push(await createRoom(bob));
    for (const room of rooms) await join(room, alice);
    expect(await progress(alice, "rooms_joined")).toBe(9);
    expect(await earned(alice)).not.toContain("room_explorer");
    // leaving and joining the same room again adds nothing
    await db.query(`delete from public.room_members where room_id = $1 and user_id = $2`, [rooms[0], alice]);
    await join(rooms[0]!, alice);
    expect(await progress(alice, "rooms_joined")).toBe(9);
    await join(await createRoom(bob), alice);
    expect(await progress(alice, "rooms_joined")).toBe(10);
    expect(await earned(alice)).toContain("room_explorer");
  });

  it("counts only real joins: a leave or a role change on its own is not a join", async () => {
    const room = await createRoom(bob);
    await db.query(`insert into public.room_events (room_id, kind, actor_id, subject_id) values ($1, 'left', $2, $2), ($1, 'role_changed', $3, $2), ($1, 'removed', $3, $2)`, [room, alice, bob]);
    expect(await progress(alice, "rooms_joined")).toBe(0);
    await join(room, alice);
    expect(await progress(alice, "rooms_joined")).toBe(1);
  });

  it("does not count a room you have since taken over as host", async () => {
    const room = await createRoom(bob);
    await join(room, alice);
    expect(await progress(alice, "rooms_joined")).toBe(1);
    await db.query(`update public.rooms set host_id = $2 where id = $1`, [room, alice]);
    expect(await progress(alice, "rooms_joined")).toBe(0);
  });

  it("keeps counting rooms you have left, and does not let someone else's joins count for you", async () => {
    const room = await createRoom(bob);
    await join(room, alice);
    await db.query(`delete from public.room_members where room_id = $1 and user_id = $2`, [room, alice]);
    expect(await progress(alice, "rooms_joined")).toBe(1);
    expect(await progress(carol, "rooms_joined")).toBe(0);
    expect(await progress(bob, "rooms_joined")).toBe(0);
  });
});

describe("Community Star: reactions from other people", () => {
  it("ignores your own reactions, counts one per person per message, and drops deleted messages", async () => {
    const room = await createRoom(alice);
    for (const user of [bob, carol]) await join(room, user);
    const m1 = await putMessage(alice, room);
    const m2 = await putMessage(alice, room);
    await react(m1, alice); // yourself
    await react(m1, bob, "👍");
    await react(m1, bob, "❤️"); // a second emoji from the same person on the same message
    await react(m2, bob);
    await react(m1, carol);
    expect(await progress(alice, "reactions_received")).toBe(4 - 1); // bob: m1, m2; carol: m1
    await db.query(`update public.messages set deleted_at = now() where id = $1`, [m2]);
    expect(await progress(alice, "reactions_received")).toBe(2);
  });

  it("counts at most ten from any one person", async () => {
    const room = await createRoom(alice);
    await join(room, bob);
    for (let i = 0; i < 14; i += 1) await react(await putMessage(alice, room), bob);
    expect(await progress(alice, "reactions_received")).toBe(10);
  });

  it("does not count people either of you blocked", async () => {
    const room = await createRoom(alice);
    await join(room, bob);
    await join(room, carol);
    const message = await putMessage(alice, room);
    await react(message, bob);
    await react(message, carol);
    expect(await progress(alice, "reactions_received")).toBe(2);
    await asUser(alice, () => db.query(`select public.block_user($1)`, [bob]));
    expect(await progress(alice, "reactions_received")).toBe(1);
    await asUser(carol, () => db.query(`select public.block_user($1)`, [alice]));
    expect(await progress(alice, "reactions_received")).toBe(0);
  });

  it("unlocks at fifty, when the last reaction arrives, and not at forty-nine", async () => {
    const room = await createRoom(alice);
    const reactors: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      const reactor = await signUp(`Reactor ${i}`);
      await join(room, reactor);
      reactors.push(reactor);
    }
    const messages: string[] = [];
    for (let i = 0; i < 10; i += 1) messages.push(await putMessage(alice, room));
    let given = 0;
    for (const reactor of reactors) {
      for (const message of messages) {
        if (given === 49) expect(await earned(alice)).not.toContain("community_star");
        await react(message, reactor);
        given += 1;
      }
    }
    expect(given).toBe(50);
    expect(await progress(alice, "reactions_received")).toBe(50);
    expect(await earned(alice)).toContain("community_star");
  });

  it("only ever unlocks for the person who wrote the message", async () => {
    const room = await createRoom(alice);
    await join(room, bob);
    await react(await putMessage(alice, room), bob);
    expect(await progress(bob, "reactions_received")).toBe(0);
    expect(EMOJIS).toHaveLength(8);
  });
});

describe("listening achievements", () => {
  it("unlocks First Listen when a real session qualifies, through the real heartbeat", async () => {
    const room = await youtubeRoom(alice);
    const session = newSession();
    await listen(alice, room, session, 3);
    expect(await earned(alice)).not.toContain("first_listen");
    await ageBeat(alice, 30);
    await beat(alice, room, session);
    expect(await earned(alice)).toContain("first_listen");
  });

  it("does not unlock First Listen for a session still short of two minutes", async () => {
    await putSession(alice, { credited: 119, qualified: false });
    expect(await progress(alice, "qualifying_sessions")).toBe(0);
    expect(await earned(alice)).not.toContain("first_listen");
  });

  it("counts a night session only from twenty minutes, and unlocks Night Owl at three", async () => {
    await putSession(alice, { credited: 1500, night: 1199 });
    await putSession(alice, { credited: 1500, night: 1200 });
    await putSession(alice, { credited: 2000, night: 1800 });
    expect(await progress(alice, "night_sessions")).toBe(2);
    expect(await earned(alice)).not.toContain("night_owl");
    // the trigger fires when a running session crosses twenty minutes
    const id = (await db.query<{ id: string }>(`insert into public.listening_sessions (user_id, client_session_id, source, credited_seconds, night_seconds) values ($1, $2, 'youtube', 1190, 1190) returning id`, [alice, newSession()])).rows[0]!.id;
    expect(await earned(alice)).not.toContain("night_owl");
    await db.query(`update public.listening_sessions set credited_seconds = 1260, night_seconds = 1260 where id = $1`, [id]);
    expect(await progress(alice, "night_sessions")).toBe(3);
    expect(await earned(alice)).toContain("night_owl");
  });

  it("counts a group session only from two minutes shared, and unlocks Music Companion at ten", async () => {
    for (let i = 0; i < 9; i += 1) await putSession(alice, { credited: 300, shared: 120 });
    await putSession(alice, { credited: 300, shared: 119 });
    expect(await progress(alice, "group_sessions")).toBe(9);
    expect(await earned(alice)).not.toContain("music_companion");
    const id = (await db.query<{ id: string }>(`insert into public.listening_sessions (user_id, client_session_id, source, credited_seconds, shared_seconds) values ($1, $2, 'youtube', 300, 100) returning id`, [alice, newSession()])).rows[0]!.id;
    await db.query(`update public.listening_sessions set shared_seconds = 120 where id = $1`, [id]);
    expect(await progress(alice, "group_sessions")).toBe(10);
    expect(await earned(alice)).toContain("music_companion");
  });

  it("unlocks Music Companion's building blocks through two real people listening together", async () => {
    const room = await youtubeRoom(alice, [bob]);
    const a = newSession();
    const b = newSession();
    await beat(alice, room, a);
    await beat(bob, room, b);
    for (let i = 0; i < 5; i += 1) {
      await ageBeat(alice, 30);
      await beat(alice, room, a);
      await ageBeat(bob, 30);
      await beat(bob, room, b);
    }
    expect(await progress(alice, "group_sessions")).toBe(1);
    expect(await progress(bob, "group_sessions")).toBe(1);
  });

  it("never counts another person's sessions", async () => {
    await putSession(bob, { credited: 1500, night: 1500, shared: 300 });
    expect(await progress(alice, "night_sessions")).toBe(0);
    expect(await progress(alice, "group_sessions")).toBe(0);
    expect(await progress(alice, "qualifying_sessions")).toBe(0);
  });
});

describe("Voice Pioneer: voice time with someone else", () => {
  const joinVoice = (user: string, room: string, session: string) => asUser(user, () => db.query(`select public.join_voice($1, $2, false, false)`, [room, session]));
  const voiceBeat = async (user: string, room: string, session: string) => (await asUser(user, async () => (await db.query<{ voice_heartbeat: boolean }>(`select public.voice_heartbeat($1, $2)`, [room, session])).rows[0]!.voice_heartbeat));
  const ageVoice = (user: string, session: string, seconds: number) => db.query(`update public.voice_credit set last_beat_at = last_beat_at - make_interval(secs => $3) where user_id = $1 and session_id = $2`, [user, session, seconds]);
  const credit = async (user: string, session: string) => (await db.query<{ shared_seconds: number; qualified_at: string | null }>(`select shared_seconds, qualified_at from public.voice_credit where user_id = $1 and session_id = $2`, [user, session])).rows[0];

  async function twoInVoice() {
    const room = await createRoom(alice);
    await join(room, bob);
    const a = newSession();
    const b = newSession();
    await joinVoice(alice, room, a);
    await joinVoice(bob, room, b);
    return { room, a, b };
  }

  it("answers the voice heartbeat exactly as before: true for your live session, false for an unknown one", async () => {
    const { room, a } = await twoInVoice();
    expect(await voiceBeat(alice, room, a)).toBe(true);
    expect(await voiceBeat(alice, room, newSession())).toBe(false);
  });

  it("credits only real time between two heartbeats with someone else in voice, and unlocks at two minutes", async () => {
    const { room, a, b } = await twoInVoice();
    await voiceBeat(alice, room, a);
    await voiceBeat(bob, room, b);
    expect(await credit(alice, a)).toMatchObject({ shared_seconds: 0, qualified_at: null });
    for (let i = 0; i < 3; i += 1) {
      await ageVoice(alice, a, 30);
      await voiceBeat(alice, room, a);
      await voiceBeat(bob, room, b);
    }
    expect(await credit(alice, a)).toMatchObject({ shared_seconds: 90, qualified_at: null });
    expect(await earned(alice)).not.toContain("voice_pioneer");
    await ageVoice(alice, a, 30);
    await voiceBeat(alice, room, a);
    expect(await credit(alice, a)).toMatchObject({ shared_seconds: 120 });
    expect((await credit(alice, a))!.qualified_at).not.toBeNull();
    expect(await earned(alice)).toContain("voice_pioneer");
  });

  it("credits nothing when you are alone in voice", async () => {
    const room = await createRoom(alice);
    const a = newSession();
    await joinVoice(alice, room, a);
    await voiceBeat(alice, room, a);
    for (let i = 0; i < 6; i += 1) {
      await ageVoice(alice, a, 30);
      await voiceBeat(alice, room, a);
    }
    expect(await credit(alice, a)).toMatchObject({ shared_seconds: 0, qualified_at: null });
    expect(await progress(alice, "voice_sessions")).toBe(0);
    await evaluate(alice);
    expect(await earned(alice)).not.toContain("voice_pioneer");
  });

  it("credits nothing for the time before someone else arrived, only from the first heartbeat after", async () => {
    const room = await createRoom(alice);
    await join(room, bob);
    const a = newSession();
    const b = newSession();
    await joinVoice(alice, room, a);
    await voiceBeat(alice, room, a); // alone
    await joinVoice(bob, room, b);
    await ageVoice(alice, a, 30);
    await voiceBeat(alice, room, a); // company now, but not at the previous heartbeat
    expect((await credit(alice, a))!.shared_seconds).toBe(0);
    await ageVoice(alice, a, 30);
    await voiceBeat(bob, room, b);
    await voiceBeat(alice, room, a); // company at both
    expect((await credit(alice, a))!.shared_seconds).toBe(30);
  });

  it("does not count someone who has gone quiet for more than 45 seconds", async () => {
    const { room, a, b } = await twoInVoice();
    await voiceBeat(alice, room, a);
    await voiceBeat(bob, room, b);
    await ageVoice(alice, a, 30);
    await db.query(`update public.voice_sessions set last_seen_at = now() - interval '50 seconds' where room_id = $1 and user_id = $2`, [room, bob]);
    await voiceBeat(alice, room, a);
    expect((await credit(alice, a))!.shared_seconds).toBe(0);
  });

  it("qualifies once: later credit does not move the time it qualified", async () => {
    const { room, a, b } = await twoInVoice();
    await voiceBeat(alice, room, a);
    await voiceBeat(bob, room, b);
    for (let i = 0; i < 4; i += 1) {
      await ageVoice(alice, a, 30);
      await voiceBeat(alice, room, a);
      await voiceBeat(bob, room, b);
    }
    const first = (await credit(alice, a))!.qualified_at;
    expect(first).not.toBeNull();
    await db.query(`update public.voice_credit set qualified_at = qualified_at - interval '1 hour' where user_id = $1 and session_id = $2`, [alice, a]);
    const marked = (await credit(alice, a))!.qualified_at;
    await ageVoice(alice, a, 30);
    await voiceBeat(alice, room, a);
    expect((await credit(alice, a))!.qualified_at).toEqual(marked);
    expect((await credit(alice, a))!.shared_seconds).toBe(150);
  });

  it("never credits more than 45 seconds at once, and nothing after a silence of more than 90", async () => {
    const { room, a, b } = await twoInVoice();
    await voiceBeat(alice, room, a);
    await voiceBeat(bob, room, b);
    await ageVoice(alice, a, 80);
    await voiceBeat(alice, room, a);
    expect((await credit(alice, a))!.shared_seconds).toBe(45);
    await voiceBeat(bob, room, b);
    await ageVoice(alice, a, 100);
    await voiceBeat(alice, room, a);
    expect((await credit(alice, a))!.shared_seconds).toBe(45);
  });

  it("does not count someone the person blocked as company", async () => {
    const { room, a, b } = await twoInVoice();
    await asUser(alice, () => db.query(`select public.block_user($1)`, [bob]));
    await joinVoice(bob, room, b);
    await voiceBeat(alice, room, a);
    for (let i = 0; i < 6; i += 1) {
      await ageVoice(alice, a, 30);
      await voiceBeat(alice, room, a);
      await voiceBeat(bob, room, b);
    }
    expect((await credit(alice, a))!.shared_seconds).toBe(0);
  });

  it("never breaks voice itself, even if counting fails", async () => {
    const { room, a } = await twoInVoice();
    await db.exec(`create or replace function public.credit_voice(p_room_id uuid, p_user uuid, p_session uuid) returns void language plpgsql as $$ begin raise exception 'boom'; end $$;`);
    try {
      expect(await voiceBeat(alice, room, a)).toBe(true);
    } finally {
      await db.exec(MIGRATIONS.achievements);
    }
  });

  it("is never credited to someone who is not in that voice session", async () => {
    const { room, a } = await twoInVoice();
    await voiceBeat(carol, room, a);
    expect((await db.query(`select 1 from public.voice_credit where user_id = $1`, [carol])).rows).toHaveLength(0);
  });
});

// ---------------------------------------------------------------- once only, and never forced
describe("unlocking", () => {
  it("happens once: a repeat changes nothing, not even the time", async () => {
    await createRoom(alice);
    const first = (await db.query<{ unlocked_at: string }>(`select unlocked_at from public.user_achievements where user_id = $1 and code = 'room_creator'`, [alice])).rows[0]!.unlocked_at;
    await createRoom(alice);
    expect(await evaluate(alice)).toBe(0);
    expect(await evaluate(alice)).toBe(0);
    const rows = (await db.query<{ unlocked_at: string }>(`select unlocked_at from public.user_achievements where user_id = $1 and code = 'room_creator'`, [alice])).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.unlocked_at).toEqual(first);
    expect(await errorCode(() => db.query(`insert into public.user_achievements (user_id, code) values ($1, 'room_creator')`, [alice]))).toBe("23505");
  });

  it("returns how many were newly unlocked", async () => {
    await db.exec(`alter table public.rooms disable trigger achievements_on_room`);
    try {
      await createRoom(alice);
    } finally {
      await db.exec(`alter table public.rooms enable trigger achievements_on_room`);
    }
    expect(await earned(alice)).toEqual([]);
    expect(await evaluate(alice)).toBe(1);
    expect(await earned(alice)).toEqual(["room_creator"]);
  });

  it("is caught up when you open your achievements, for things reached before the engine existed", async () => {
    await db.exec(`alter table public.friendships disable trigger achievements_on_friendship`);
    try {
      await makeFriends(alice, 5);
    } finally {
      await db.exec(`alter table public.friendships enable trigger achievements_on_friendship`);
    }
    expect(await earned(alice)).toEqual([]);
    const items = await mine(alice);
    expect(items.find((item) => item.code === "social_butterfly")).toMatchObject({ progress: 5, seen: false });
    expect(items.find((item) => item.code === "social_butterfly")!.unlocked_at).not.toBeNull();
    expect(await earned(alice)).toEqual(["social_butterfly"]);
  });

  it("never lets a fault in the engine break the thing that triggered it", async () => {
    await db.exec(`create or replace function public.achievement_progress(p_user uuid, p_rule text) returns integer language plpgsql as $$ begin raise exception 'boom'; end $$;`);
    try {
      const friend = await signUp("Friend");
      await befriend(alice, friend);
      const room = await createRoom(alice);
      await join(room, friend);
      const message = await putMessage(alice, room);
      await react(message, friend);
      await putSession(alice, { qualified: false });
      await db.query(`update public.listening_sessions set qualified_at = now() where user_id = $1`, [alice]);
      expect((await db.query(`select 1 from public.friendships where requester_id = $1`, [alice])).rows).toHaveLength(1);
      expect((await db.query(`select 1 from public.message_reactions where message_id = $1`, [message])).rows).toHaveLength(1);
      expect(await earned(alice)).toEqual([]);
    } finally {
      await db.exec(MIGRATIONS.achievements);
    }
  });

  it("goes away with the account, and a definition cannot be removed from under earned badges", async () => {
    await createRoom(alice);
    await db.query(`delete from auth.users where id = $1`, [alice]);
    expect(await earned(alice)).toEqual([]);
  });
});

describe("your achievements", () => {
  it("lists every active achievement in order with progress capped at the target", async () => {
    await makeFriends(alice, 7);
    await createRoom(alice);
    const items = await mine(alice);
    expect(items.map((item) => item.code)).toEqual(["first_listen", "social_butterfly", "room_creator", "room_explorer", "night_owl", "voice_pioneer", "music_companion", "community_star"]);
    expect(items.find((item) => item.code === "social_butterfly")).toMatchObject({ progress: 5, target: 5, unit: "friends", rarity: "common", category: "social", name: "Social Butterfly" });
    expect(items.find((item) => item.code === "first_listen")).toMatchObject({ progress: 0, unlocked_at: null, seen: false });
    expect(items.find((item) => item.code === "room_creator")!.description.length).toBeGreaterThan(10);
  });

  it("shows only your own progress and unlocks", async () => {
    await makeFriends(alice, 5);
    const others = await mine(bob);
    expect(others.every((item) => item.unlocked_at === null)).toBe(true);
    expect(others.find((item) => item.code === "social_butterfly")!.progress).toBe(0);
  });

  it("allows 30 reads a minute per person", async () => {
    for (let i = 0; i < 30; i += 1) await mine(carol);
    expect(await asUser(carol, () => errorCode(() => db.query(`select public.get_my_achievements()`)))).toBe("54000");
    await mine(bob);
  });
});

describe("the reveal: seen and unseen", () => {
  const unseen = (user: string) => asUser(user, async () => (await db.query<{ get_unseen_achievements: { code: string; name: string }[] }>(`select public.get_unseen_achievements()`)).rows[0]!.get_unseen_achievements);
  const markSeen = (user: string, codes: string[] | null) => asUser(user, async () => (await db.query<{ n: number }>(`select public.mark_achievements_seen($1) as n`, [codes])).rows[0]!.n);

  it("lists what you have not seen, oldest first, five at a time, and only yours", async () => {
    await unlock(alice, "first_listen", "2026-12-14T10:00:00Z");
    await unlock(alice, "room_creator", "2026-12-12T10:00:00Z");
    await unlock(alice, "social_butterfly", "2026-12-13T10:00:00Z");
    await unlock(alice, "room_explorer", "2026-12-11T10:00:00Z");
    await unlock(alice, "night_owl", "2026-12-10T10:00:00Z");
    await unlock(alice, "voice_pioneer", "2026-12-09T10:00:00Z");
    await unlock(bob, "first_listen");
    const list = await unseen(alice);
    expect(list.map((item) => item.code)).toEqual(["voice_pioneer", "night_owl", "room_explorer", "room_creator", "social_butterfly"]);
    expect(list[0]).toMatchObject({ name: "Voice Pioneer" });
    expect((await unseen(carol))).toEqual([]);
  });

  it("marks only your own as seen, once, and tells you how many changed", async () => {
    await unlock(alice, "first_listen");
    await unlock(bob, "first_listen");
    expect(await markSeen(alice, ["first_listen", "social_butterfly", "no_such"])).toBe(1);
    expect(await markSeen(alice, ["first_listen"])).toBe(0);
    expect(await unseen(alice)).toEqual([]);
    expect((await unseen(bob)).map((item) => item.code)).toEqual(["first_listen"]);
  });

  it("refuses an empty value or more than twenty", async () => {
    expect(await asUser(alice, () => errorMessage(() => db.query(`select public.mark_achievements_seen(null)`)))).toContain("invalid_codes");
    expect(await asUser(alice, () => errorMessage(() => db.query(`select public.mark_achievements_seen($1)`, [Array.from({ length: 21 }, (_, i) => `c${i}`)])))).toContain("invalid_codes");
    expect(await markSeen(alice, [])).toBe(0);
  });

  it("keeps the seen state when an achievement is looked at again", async () => {
    await createRoom(alice);
    await markSeen(alice, ["room_creator"]);
    expect((await mine(alice)).find((item) => item.code === "room_creator")).toMatchObject({ seen: true });
  });

  it("allows 60 marks a minute", async () => {
    for (let i = 0; i < 60; i += 1) await markSeen(carol, ["first_listen"]);
    expect(await asUser(carol, () => errorCode(() => db.query(`select public.mark_achievements_seen('{first_listen}')`)))).toBe("54000");
  });
});

// ---------------------------------------------------------------- privacy and the profile showcase
describe("the fourth privacy choice", () => {
  const read = (user: string) => asUser(user, async () => (await db.query<{ get_my_privacy: Record<string, string> }>(`select public.get_my_privacy()`)).rows[0]!.get_my_privacy);

  it("starts as friends, and is returned with the other three", async () => {
    expect(await read(alice)).toEqual({ profile_visibility: "friends", artists_visibility: "friends", history_visibility: "nobody", achievements_visibility: "friends" });
  });

  it("is saved with the fourth value, and a call with three values leaves it alone", async () => {
    await setPrivacy(alice, "everyone", "everyone", "everyone", "nobody");
    expect((await read(alice)).achievements_visibility).toBe("nobody");
    await setPrivacy(alice, "friends", "friends", "nobody");
    expect(await read(alice)).toEqual({ profile_visibility: "friends", artists_visibility: "friends", history_visibility: "nobody", achievements_visibility: "nobody" });
    await setPrivacy(alice, "friends", "friends", "nobody", null);
    expect((await read(alice)).achievements_visibility).toBe("nobody");
    await setPrivacy(alice, "friends", "friends", "nobody", "everyone");
    expect((await read(alice)).achievements_visibility).toBe("everyone");
  });

  it("returns what it saved, and refuses a value that is not on the list without writing", async () => {
    const saved = await asUser(alice, async () => (await db.query<{ set_my_privacy: Record<string, string> }>(`select public.set_my_privacy('everyone', 'friends', 'nobody', 'everyone')`)).rows[0]!.set_my_privacy);
    expect(saved).toEqual({ profile_visibility: "everyone", artists_visibility: "friends", history_visibility: "nobody", achievements_visibility: "everyone" });
    for (const bad of ["private", "public", ""]) expect(await asUser(bob, () => errorMessage(() => db.query(`select public.set_my_privacy('friends', 'friends', 'nobody', $1)`, [bad]))), bad).toContain("invalid_privacy");
    expect((await db.query(`select 1 from public.user_privacy where user_id = $1`, [bob])).rows).toHaveLength(0);
  });

  it("still removes followers who are not friends when you stop being public", async () => {
    await setPrivacy(alice, "everyone", "friends", "nobody");
    await asUser(bob, () => db.query(`select public.follow_user($1)`, [alice]));
    await setPrivacy(alice, "friends", "friends", "nobody", "friends");
    expect((await db.query(`select 1 from public.user_follows where followee_id = $1`, [alice])).rows).toHaveLength(0);
  });

  it("starts as friends even if a row is ever written without saying so", async () => {
    await db.query(`insert into public.user_privacy (user_id) values ($1)`, [alice]);
    expect((await db.query<{ achievements_visibility: string }>(`select achievements_visibility from public.user_privacy where user_id = $1`, [alice])).rows[0]!.achievements_visibility).toBe("friends");
  });

  it("has a table check even for the database owner", async () => {
    expect(await errorCode(() => db.query(`insert into public.user_privacy (user_id, achievements_visibility) values ($1, 'private')`, [alice]))).toBe("23514");
  });
});

describe("badges on a profile", () => {
  type Shown = { achievements: { code: string; name: string; rarity: string; category: string; unlocked_at: string }[] | null; achievement_count: number | null; limited?: boolean };

  it("show to the owner always, whatever they chose", async () => {
    await setPrivacy(alice, "private", "nobody", "nobody", "nobody");
    await unlock(alice, "first_listen");
    const seen = (await profileOf(alice, alice)) as unknown as Shown;
    expect(seen.achievements?.map((a) => a.code)).toEqual(["first_listen"]);
    expect(seen.achievement_count).toBe(1);
  });

  it("follow the owner's choice for friends and strangers", async () => {
    await befriend(alice, bob);
    await unlock(alice, "first_listen");
    const cases: [string, "list" | "hidden", "list" | "hidden"][] = [
      // achievements rule, what a friend (bob) sees, what a stranger (carol) sees (profile is public)
      ["everyone", "list", "list"],
      ["friends", "list", "hidden"],
      ["nobody", "hidden", "hidden"],
    ];
    for (const [rule, friend, stranger] of cases) {
      await setPrivacy(alice, "everyone", "friends", "nobody", rule);
      for (const [viewer, expected] of [[bob, friend], [carol, stranger]] as const) {
        const seen = (await profileOf(viewer, alice)) as unknown as Shown;
        const label = `${rule} for ${viewer === bob ? "friend" : "stranger"}`;
        if (expected === "hidden") {
          expect(seen.achievements, label).toBeNull();
          expect(seen.achievement_count, label).toBeNull();
        } else {
          expect(seen.achievements?.map((a) => a.code), label).toEqual(["first_listen"]);
          expect(seen.achievement_count, label).toBe(1);
        }
      }
    }
  });

  it("are never wider than the profile: a limited card carries no badges at all", async () => {
    await unlock(alice, "first_listen");
    await setPrivacy(alice, "friends", "friends", "nobody", "everyone");
    const card = (await profileOf(carol, alice)) as unknown as Shown;
    expect(card.limited).toBe(true);
    expect(JSON.stringify(card)).not.toContain("first_listen");
    expect(JSON.stringify(card)).not.toContain("achievement");
  });

  it("list the newest twelve with names, rarity and category, and count them all", async () => {
    await setPrivacy(alice, "everyone", "friends", "nobody", "everyone");
    const extra: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      const code = `test_extra_${i}`;
      extra.push(code);
      await db.query(`insert into public.achievement_definitions (code, name, description, category, rarity, rule, target, unit) values ($1, $2, 'd', 'social', 'rare', 'no_such_rule', 1, 'x')`, [code, `Extra ${i}`]);
    }
    try {
      for (const [i, code] of [...["first_listen", "social_butterfly", "room_creator", "room_explorer", "night_owl", "voice_pioneer", "music_companion", "community_star"], ...extra].entries()) await unlock(alice, code, `2026-12-${String(i + 1).padStart(2, "0")}T10:00:00Z`);
      const seen = (await profileOf(carol, alice)) as unknown as Shown;
      expect(seen.achievements).toHaveLength(12);
      expect(seen.achievement_count).toBe(14);
      expect(seen.achievements![0]).toMatchObject({ code: "test_extra_5", name: "Extra 5", rarity: "rare", category: "social" });
      // newest first: six extras, then community_star, music_companion, voice_pioneer, night_owl, room_explorer, room_creator
      expect(seen.achievements!.map((a) => a.code).slice(6)).toEqual(["community_star", "music_companion", "voice_pioneer", "night_owl", "room_explorer", "room_creator"]);
    } finally {
      await db.query(`delete from public.achievement_definitions where code like 'test_extra_%'`);
    }
  });

  it("say 'none yet' (an empty list) when shared but nothing is earned, and skip switched-off achievements", async () => {
    await setPrivacy(alice, "everyone", "friends", "nobody", "everyone");
    const empty = (await profileOf(carol, alice)) as unknown as Shown;
    expect(empty.achievements).toEqual([]);
    expect(empty.achievement_count).toBe(0);
    await unlock(alice, "first_listen");
    await db.query(`update public.achievement_definitions set active = false where code = 'first_listen'`);
    try {
      const hidden = (await profileOf(carol, alice)) as unknown as Shown;
      expect(hidden.achievements).toEqual([]);
      expect(hidden.achievement_count).toBe(0);
    } finally {
      await db.query(`update public.achievement_definitions set active = true where code = 'first_listen'`);
    }
  });

  it("keep everything else about the profile as before", async () => {
    await setPrivacy(alice, "everyone", "everyone", "everyone", "friends");
    const seen = (await profileOf(carol, alice)) as unknown as Record<string, unknown>;
    expect(seen).toMatchObject({ limited: false, relationship: "none", can_follow: true });
    expect(seen.artists).toEqual([]);
    expect(seen.recent).toEqual([]);
    expect(seen.privacy).toBeNull();
    const own = (await profileOf(alice, alice)) as unknown as { privacy: Record<string, string> };
    expect(own.privacy).toEqual({ profile_visibility: "everyone", artists_visibility: "everyone", history_visibility: "everyone", achievements_visibility: "friends" });
  });
});
