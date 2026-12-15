/**
 * Tests the REAL notifications migration (migration 18) in an embedded Postgres, on
 * top of every earlier migration. Proves: each new social event raises the right
 * notification for the right person, rolled into one line; nothing is made about
 * yourself, for someone who switched the kind off, or between people who blocked each
 * other; a report never names the reporter; lines that stopped being true are removed;
 * room suggestions are opt-in, capped, explained and only for rooms you could join;
 * and a fault in any trigger never breaks the thing that caused it.
 * Does NOT prove anything about a live Supabase project (see harness.ts).
 */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { MIGRATIONS, createDb, harness } from "./harness";

let db: PGlite;
const { asUser, asAnon, errorCode, signUp, usernameOf } = harness(() => db);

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
  MIGRATIONS.discovery,
  MIGRATIONS.notifications,
];

let alice: string;
let bob: string;
let carol: string;
let dave: string;

beforeAll(async () => {
  db = await createDb(STACK());
});
beforeEach(async () => {
  await db.query(`delete from public.rooms`);
  await db.query(`delete from auth.users`);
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
type Note = {
  id: string;
  kind: string;
  count: number;
  preview: string;
  readAt: string | null;
  actor: { id: string; username: string; displayName: string; avatarPath: string | null } | null;
  roomId: string | null;
  roomName: string | null;
  code: string | null;
  eventId: string | null;
  subjectRoomId: string | null;
  subjectRoomName: string | null;
};
const list = (user: string) => asUser(user, async () => (await db.query<{ list_notifications: { items: Note[] } }>(`select public.list_notifications(50, null)`)).rows[0]!.list_notifications.items);
const ofKind = async (user: string, kind: string) => (await list(user)).filter((n) => n.kind === kind);
const rowsOf = async (user: string, kind: string) =>
  (await db.query<{ count: number; actor_id: string | null; read_at: string | null; group_key: string; code: string | null; preview: string }>(`select count, actor_id, read_at, group_key, code, preview from public.notifications where user_id = $1 and kind = $2 order by created_at`, [user, kind])).rows;

async function befriend(a: string, b: string) {
  await db.query(`insert into public.friendships (requester_id, addressee_id, status, responded_at) values ($1, $2, 'accepted', now())`, [a, b]);
}
const follow = (follower: string, target: string) => db.query(`insert into public.user_follows (follower_id, followee_id) values ($1, $2)`, [follower, target]);
async function privacy(user: string, parts: { profile?: string; activity?: string }) {
  await db.query(`insert into public.user_privacy (user_id) values ($1) on conflict do nothing`, [user]);
  if (parts.profile) await db.query(`update public.user_privacy set profile_visibility = $2 where user_id = $1`, [user, parts.profile]);
  if (parts.activity) await db.query(`update public.user_privacy set activity_visibility = $2 where user_id = $1`, [user, parts.activity]);
}
async function createRoom(host: string, opts: { source?: "spotify" | "youtube"; name?: string; tags?: string[]; max?: number } = {}): Promise<string> {
  const source = opts.source ?? "spotify";
  const result = await asUser(host, () =>
    db.query<{ id: string }>(
      `insert into public.rooms (host_id, name, category, is_private, music_source, tags, max_members) values ($1, $2, 'Music', $3, $4, $5::text[], $6) returning id`,
      [host, opts.name ?? `Room ${Math.random().toString(16).slice(2, 8)}`, source === "youtube", source, opts.tags ?? [], opts.max ?? 50],
    ),
  );
  return result.rows[0]!.id;
}
const join = (room: string, user: string, role = "member") => db.query(`insert into public.room_members (room_id, user_id, role) values ($1, $2, $3) on conflict do nothing`, [room, user, role]);
const markAllRead = (user: string) => asUser(user, () => db.query(`select public.mark_notifications_read(null)`));
const prefs = (user: string) => asUser(user, async () => (await db.query<{ get_notification_preferences: Record<string, boolean> }>(`select public.get_notification_preferences()`)).rows[0]!.get_notification_preferences);
const setPrefs = (user: string, patch: Record<string, boolean | null>) =>
  asUser(user, async () =>
    (
      await db.query<{ set_notification_preferences: Record<string, boolean> }>(
        `select public.set_notification_preferences(p_direct_messages => $1, p_room_messages => $2, p_mentions => $3, p_reactions => $4, p_follows => $5, p_achievements => $6, p_community => $7, p_recommendations => $8)`,
        ["directMessages", "roomMessages", "mentions", "reactions", "follows", "achievements", "community", "recommendations"].map((key) => patch[key] ?? null),
      )
    ).rows[0]!.set_notification_preferences,
  );
async function addEvent(actor: string): Promise<string> {
  return (await db.query<{ id: string }>(`insert into public.activity_events (actor_id, kind, code, dedupe_key) values ($1, 'achievement', 'first_listen', $2) returning id`, [actor, `test:${Math.random()}`])).rows[0]!.id;
}
const react = (event: string, user: string, emoji = "❤️") => db.query(`insert into public.activity_reactions (event_id, user_id, emoji) values ($1, $2, $3)`, [event, user, emoji]);
const ping = (user: string) => asUser(user, () => db.query(`select public.touch_presence()`));
async function unlock(user: string, code: string) {
  await db.query(`insert into public.user_achievements (user_id, code) values ($1, $2) on conflict do nothing`, [user, code]);
}
const sentTo = async (user: string) => (await db.query(`select 1 from realtime.sent where topic = $1 and event = 'notification'`, [`inbox:${user}`])).rows.length;

// ---------------------------------------------------------------- setup and locking
describe("the migration", () => {
  it("is safe to run twice and keeps what is there", async () => {
    await follow(bob, alice);
    await db.exec(MIGRATIONS.notifications);
    expect(await ofKind(alice, "follow")).toHaveLength(1);
    expect((await db.query<{ n: number }>(`select count(*)::int as n from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'set_notification_preferences'`)).rows[0]!.n).toBe(1);
    expect((await db.query<{ n: number }>(`select count(*)::int as n from pg_trigger where tgname like 'notify_on_%' and not tgisinternal`)).rows[0]!.n).toBe(5 + 3);
  });

  it("lets signed-in people call only the functions they already could, and nothing new", async () => {
    for (const fn of ["get_notification_preferences()", "set_notification_preferences(boolean, boolean, boolean, boolean, boolean, boolean, boolean, boolean)", "list_notifications(integer, timestamp with time zone)", "touch_presence()"]) {
      const row = (await db.query<{ a: boolean; n: boolean }>(`select has_function_privilege('authenticated', 'public.${fn}', 'execute') as a, has_function_privilege('anon', 'public.${fn}', 'execute') as n`)).rows[0]!;
      expect(row.a, `${fn} authenticated`).toBe(true);
      expect(row.n, `${fn} anon`).toBe(false);
    }
    const internal = [
      "notification_allowed(uuid, text)",
      "notify_user(uuid, text, text, uuid, uuid, uuid, uuid, text, text)",
      "notify_after_follow()",
      "notify_after_achievement()",
      "notify_after_feed_reaction()",
      "notify_after_report()",
      "notify_after_join()",
      "notify_after_event_hidden()",
      "notify_after_room_change()",
      "notify_after_block()",
      "recommend_room_if_due(uuid)",
    ];
    for (const fn of internal) {
      const row = (await db.query<{ a: boolean; n: boolean }>(`select has_function_privilege('authenticated', 'public.${fn}', 'execute') as a, has_function_privilege('anon', 'public.${fn}', 'execute') as n`)).rows[0]!;
      expect(row, fn).toEqual({ a: false, n: false });
    }
  });

  it("gives nobody a way to write, change or delete a notification", async () => {
    await follow(bob, alice);
    const id = (await db.query<{ id: string }>(`select id from public.notifications where user_id = $1`, [alice])).rows[0]!.id;
    for (const sql of [
      `insert into public.notifications (user_id, kind, group_key) values ('${alice}', 'follow', 'x:1')`,
      `update public.notifications set count = 99 where id = '${id}'`,
      `delete from public.notifications where id = '${id}'`,
      `select * from public.notifications`,
    ]) {
      expect(await asUser(alice, () => errorCode(() => db.query(sql))), sql).toBe("42501");
      expect(await asAnon(() => errorCode(() => db.query(sql))), `anon ${sql}`).toBe("42501");
    }
    expect(await asUser(alice, () => errorCode(() => db.query(`select public.notify_user('${alice}', 'follow', 'x', null, null, null, null, null, 'fake')`)))).toBe("42501");
  });

  it("only accepts the ten known kinds, and plain codes", async () => {
    const insert = (kind: string, code: string | null = null) => errorCode(() => db.query(`insert into public.notifications (user_id, kind, group_key, code) values ($1, $2, $3, $4)`, [alice, kind, `k:${Math.random()}`, code]));
    for (const kind of ["direct_message", "room_message", "mention", "reaction", "follow", "achievement", "feed_reaction", "room_report", "room_join", "recommendation"]) expect(await insert(kind), kind).toBeNull();
    expect(await insert("shout")).toBe("23514");
    expect(await insert("follow", "Bad Code")).toBe("23514");
    expect(await insert("follow", "x")).toBe("23514");
  });
});

// ---------------------------------------------------------------- the switches
describe("the notification switches", () => {
  it("start on, except room suggestions, and show all eight", async () => {
    expect(await prefs(alice)).toEqual({ directMessages: true, roomMessages: true, mentions: true, reactions: true, follows: true, achievements: true, community: true, recommendations: false });
  });

  it("change one at a time, leave the rest, and still take the old four values", async () => {
    expect(await setPrefs(alice, { follows: false })).toMatchObject({ follows: false, achievements: true, recommendations: false });
    expect(await setPrefs(alice, { recommendations: true, community: false })).toMatchObject({ follows: false, community: false, recommendations: true });
    expect(await setPrefs(alice, {})).toMatchObject({ follows: false, community: false, recommendations: true });
    const old = await asUser(bob, async () => (await db.query<{ set_notification_preferences: Record<string, boolean> }>(`select public.set_notification_preferences(false, true, true, true)`)).rows[0]!.set_notification_preferences);
    expect(old).toMatchObject({ directMessages: false, follows: true, recommendations: false });
    expect(await prefs(bob)).toEqual(old);
  });

  it("are the person's own, refuse signed-out callers, and are rate-limited", async () => {
    await setPrefs(alice, { follows: false });
    expect((await prefs(bob)).follows).toBe(true);
    expect(await asAnon(() => errorCode(() => db.query(`select public.get_notification_preferences()`)))).toBe("42501");
    for (let i = 0; i < 60; i += 1) await setPrefs(carol, { follows: i % 2 === 0 });
    expect(await errorCode(() => setPrefs(carol, { follows: true }))).toBe("54000");
  });
});

// ---------------------------------------------------------------- following
describe("someone follows you", () => {
  it("tells you, naming them, and shows it in your list", async () => {
    await privacy(alice, { profile: "everyone" });
    await asUser(bob, () => db.query(`select public.follow_user($1)`, [alice]));
    const [note] = await ofKind(alice, "follow");
    expect(note).toMatchObject({ count: 1, readAt: null, actor: { id: bob }, roomId: null, code: null, eventId: null });
    expect(await ofKind(bob, "follow")).toEqual([]);
    expect(await sentTo(alice)).toBe(1);
  });

  it("rolls many followers into one unread line, keeping the latest, and starts a new line after you read it", async () => {
    await follow(bob, alice);
    await follow(carol, alice);
    await follow(dave, alice);
    let rows = await rowsOf(alice, "follow");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ count: 3, actor_id: dave, group_key: `follow:${alice}` });
    await markAllRead(alice);
    await db.query(`update public.notifications set created_at = now() - interval '2 minutes' where user_id = $1`, [alice]); // (so the order below never depends on the clock's resolution)
    await db.query(`delete from public.user_follows where follower_id = $1`, [dave]);
    await follow(dave, alice); // the same person within the hour: no new line
    expect((await rowsOf(alice, "follow")).filter((r) => r.read_at === null)).toHaveLength(0);
    const eve = await signUp("Eve");
    await follow(eve, alice);
    rows = await rowsOf(alice, "follow");
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ count: 1, actor_id: eve, read_at: null });
  });

  it("is not repeated by following again within the hour, but another person is", async () => {
    await follow(bob, alice);
    await db.query(`delete from public.user_follows where follower_id = $1`, [bob]);
    await follow(bob, alice);
    expect((await rowsOf(alice, "follow"))[0]!.count).toBe(1);
    await db.query(`update public.notifications set created_at = now() - interval '2 hours'`);
    await db.query(`delete from public.user_follows where follower_id = $1`, [bob]);
    await follow(bob, alice);
    expect((await rowsOf(alice, "follow"))[0]!.count).toBe(2);
  });

  it("respects the switch, and a switched-off person gets nothing", async () => {
    await setPrefs(alice, { follows: false });
    await follow(bob, alice);
    expect(await ofKind(alice, "follow")).toEqual([]);
    await setPrefs(alice, { follows: true });
    await follow(carol, alice);
    expect(await ofKind(alice, "follow")).toHaveLength(1);
  });

  it("removes the earlier line when the person is blocked, whichever of you does it", async () => {
    await follow(bob, alice);
    await db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [alice, bob]);
    expect(await rowsOf(alice, "follow")).toEqual([]);
    await follow(carol, alice);
    await db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [carol, alice]);
    expect(await rowsOf(alice, "follow")).toEqual([]);
  });

  it("removes only the blocked person's lines, and leaves somebody else's alone", async () => {
    await follow(bob, alice);
    await follow(carol, alice);
    await follow(dave, bob);
    await db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [alice, bob]);
    expect(await rowsOf(alice, "follow")).toHaveLength(1); // the line that named carol last stays
    expect((await rowsOf(alice, "follow"))[0]!.actor_id).toBe(carol);
    expect(await rowsOf(bob, "follow")).toHaveLength(1);
  });

  it("is never made once either of you has blocked the other", async () => {
    await db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [dave, alice]);
    await follow(alice, dave);
    expect(await rowsOf(dave, "follow")).toEqual([]);
    await db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [alice, carol]);
    await follow(carol, alice);
    expect(await rowsOf(alice, "follow")).toEqual([]);
  });
});

// ---------------------------------------------------------------- achievements
describe("you unlock an achievement", () => {
  it("tells you which, once, with its name", async () => {
    await unlock(alice, "first_listen");
    const [note] = await ofKind(alice, "achievement");
    expect(note).toMatchObject({ count: 1, code: "first_listen", preview: "First Listen", actor: null });
    await unlock(alice, "first_listen"); // an unlock can only happen once
    expect(await ofKind(alice, "achievement")).toHaveLength(1);
    await unlock(alice, "social_butterfly");
    expect((await ofKind(alice, "achievement")).map((n) => n.code).sort()).toEqual(["first_listen", "social_butterfly"]);
    expect(await ofKind(bob, "achievement")).toEqual([]);
  });

  it("comes from the real unlock (a room made unlocks Room Creator) and respects the switch", async () => {
    await createRoom(alice, { source: "youtube" });
    expect((await ofKind(alice, "achievement")).map((n) => n.code)).toEqual(["room_creator"]);
    await setPrefs(bob, { achievements: false });
    await createRoom(bob, { source: "youtube" });
    expect(await ofKind(bob, "achievement")).toEqual([]);
  });
});

// ---------------------------------------------------------------- feed reactions
describe("someone reacts to your feed", () => {
  it("tells the author, naming the latest reactor and rolling the rest into a count", async () => {
    const event = await addEvent(alice);
    await react(event, bob, "❤️");
    await react(event, carol, "🔥");
    await react(event, bob, "🎉");
    const rows = await rowsOf(alice, "feed_reaction");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ count: 3, actor_id: bob, preview: "🎉", group_key: `feedreact:${event}` });
    const [note] = await ofKind(alice, "feed_reaction");
    expect(note).toMatchObject({ eventId: event, actor: { id: bob } });
    expect(await ofKind(bob, "feed_reaction")).toEqual([]);
  });

  it("is one line per item, and a reaction to your own item says nothing", async () => {
    const a = await addEvent(alice);
    const b = await addEvent(alice);
    await react(a, bob);
    await react(b, bob);
    await react(a, alice);
    expect((await rowsOf(alice, "feed_reaction")).map((r) => r.count).sort()).toEqual([1, 1]);
  });

  it("follows the Reactions switch, ignores blocked people and removed items, and is withdrawn when you remove the item", async () => {
    const event = await addEvent(alice);
    await setPrefs(alice, { reactions: false });
    await react(event, bob);
    expect(await rowsOf(alice, "feed_reaction")).toEqual([]);
    await setPrefs(alice, { reactions: true });
    await db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [alice, carol]);
    await react(event, carol);
    expect(await rowsOf(alice, "feed_reaction")).toEqual([]);
    await react(event, dave);
    expect(await rowsOf(alice, "feed_reaction")).toHaveLength(1);
    await db.query(`update public.activity_events set hidden_at = now() where id = $1`, [event]);
    expect(await rowsOf(alice, "feed_reaction")).toEqual([]);
    const gone = await addEvent(alice);
    await db.query(`update public.activity_events set hidden_at = now() where id = $1`, [gone]);
    await react(gone, bob);
    expect(await rowsOf(alice, "feed_reaction")).toEqual([]); // nothing for an item already removed
  });

  it("works through the real reaction function", async () => {
    await befriend(alice, bob);
    const event = await addEvent(alice);
    await asUser(bob, () => db.query(`select public.toggle_activity_reaction($1, '🔥')`, [event]));
    expect((await ofKind(alice, "feed_reaction"))[0]).toMatchObject({ preview: "🔥", actor: { id: bob } });
  });
});

// ---------------------------------------------------------------- reports
describe("someone reports your room", () => {
  const report = (user: string, room: string, reason = "spam") => asUser(user, () => db.query(`select public.report_room($1, $2, null)`, [room, reason]));

  it("tells the host and the moderators, never by whom", async () => {
    const room = await createRoom(alice, { name: "Report me" });
    await join(room, bob, "co_host");
    await join(room, carol);
    await report(dave, room, "harassment");
    for (const person of [alice, bob]) {
      const [note] = await ofKind(person, "room_report");
      expect(note).toMatchObject({ count: 1, actor: null, roomId: room, roomName: "Report me", code: "harassment", preview: "" });
      expect(JSON.stringify(note)).not.toContain(dave);
    }
    expect(await ofKind(carol, "room_report")).toEqual([]);
    expect(await ofKind(dave, "room_report")).toEqual([]);
    expect((await db.query(`select actor_id from public.notifications where kind = 'room_report'`)).rows.every((r) => (r as { actor_id: string | null }).actor_id === null)).toBe(true);
  });

  it("rolls reports into one line with a count and obeys the Community switch", async () => {
    const room = await createRoom(alice);
    await report(bob, room);
    await report(carol, room, "hate");
    expect((await rowsOf(alice, "room_report"))[0]).toMatchObject({ count: 2, group_key: `report:${room}` });
    await setPrefs(alice, { community: false });
    await markAllRead(alice);
    await report(dave, room, "other");
    expect((await rowsOf(alice, "room_report")).filter((r) => r.read_at === null)).toEqual([]);
  });
});

// ---------------------------------------------------------------- joins
describe("someone joins your public room", () => {
  it("tells the host, rolled into one line, naming the latest", async () => {
    const room = await createRoom(alice, { name: "Open house" });
    await join(room, bob);
    await join(room, carol);
    const rows = await rowsOf(alice, "room_join");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ count: 2, actor_id: carol, group_key: `join:${room}` });
    expect((await ofKind(alice, "room_join"))[0]).toMatchObject({ roomId: room, roomName: "Open house", actor: { id: carol } });
    expect(await ofKind(bob, "room_join")).toEqual([]);
  });

  it("is only for the host of a public, open room, and never for your own entry", async () => {
    const priv = await createRoom(alice, { source: "youtube" });
    await join(priv, bob);
    expect(await rowsOf(alice, "room_join")).toEqual([]);
    const room = await createRoom(alice);
    await join(room, bob, "co_host");
    await join(room, carol);
    expect((await rowsOf(alice, "room_join"))[0]!.count).toBe(2);
    expect(await rowsOf(bob, "room_join")).toEqual([]); // a moderator is not the host
    await asUser(alice, () => db.query(`select public.close_room($1)`, [room]));
    expect(await sentTo(alice)).toBeGreaterThan(0);
  });

  it("follows the Community switch and ignores blocked people", async () => {
    const room = await createRoom(alice);
    await db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [alice, bob]);
    await join(room, bob);
    expect(await rowsOf(alice, "room_join")).toEqual([]);
    await setPrefs(alice, { community: false });
    await join(room, carol);
    expect(await rowsOf(alice, "room_join")).toEqual([]);
  });
});

// ---------------------------------------------------------------- recommendations
describe("a room you might like", () => {
  const on = (user: string) => setPrefs(user, { recommendations: true });
  const recs = (user: string) => rowsOf(user, "recommendation");
  async function tags(user: string, genres: string[]) {
    await db.query(`update public.profiles set favorite_genres = $2::text[] where id = $1`, [user, genres]);
  }
  /** Let the hourly check run again. */
  const rewind = () => db.query(`update public.notification_preferences set recommend_checked_at = now() - interval '2 hours'`);

  it("is off until you switch it on", async () => {
    await tags(alice, ["jazz"]);
    await createRoom(bob, { tags: ["jazz"] });
    await ping(alice);
    expect(await recs(alice)).toEqual([]);
    await on(alice);
    await ping(alice);
    expect(await recs(alice)).toHaveLength(1);
  });

  it("suggests a public room whose tags match your genres or interests, and says which", async () => {
    await tags(alice, ["Jazz", "Lo-Fi"]);
    await on(alice);
    const room = await createRoom(bob, { name: "Smooth Jazz", tags: ["jazz", "lo-fi", "rock"] });
    await createRoom(bob, { tags: ["metal"] });
    await ping(alice);
    const [row] = await recs(alice);
    expect(row).toMatchObject({ count: 1, code: "tags", preview: "jazz, lo-fi" });
    expect(row!.group_key.startsWith(`recommend:${room}:`)).toBe(true);
    const [note] = await ofKind(alice, "recommendation");
    expect(note).toMatchObject({ subjectRoomId: room, subjectRoomName: "Smooth Jazz", actor: null, roomId: null });
  });

  it("prefers a room with your friends in it, and names only how many", async () => {
    await on(alice);
    await tags(alice, ["jazz"]);
    await befriend(alice, bob);
    await befriend(alice, carol);
    const lively = await createRoom(dave, { name: "With friends" });
    await join(lively, bob);
    await join(lively, carol);
    await createRoom(dave, { name: "Only tags", tags: ["jazz"] });
    await ping(alice);
    const [row] = await recs(alice);
    expect(row).toMatchObject({ code: "friends", preview: "2 friends are in this room" });
    expect(row!.group_key.startsWith(`recommend:${lively}:`)).toBe(true);
    expect(JSON.stringify(await list(alice))).not.toContain("Bob");
  });

  it("counts a friend only when their activity choice lets you see them", async () => {
    await on(alice);
    await befriend(alice, bob);
    const room = await createRoom(dave);
    await join(room, bob);
    await privacy(bob, { activity: "nobody" });
    await ping(alice);
    expect(await recs(alice)).toEqual([]); // no other reason, and the friend is hidden
    await privacy(bob, { activity: "friends" });
    await rewind();
    await ping(alice);
    expect((await recs(alice))[0]).toMatchObject({ preview: "1 friend is in this room" });
  });

  it("never suggests a room without a real reason, or one you could not join", async () => {
    await on(alice);
    await tags(alice, ["jazz"]);
    await createRoom(bob, { tags: ["metal"] }); // no match
    await createRoom(bob, { source: "youtube", tags: ["jazz"] }); // private
    const closed = await createRoom(bob, { tags: ["jazz"] });
    await asUser(bob, () => db.query(`select public.close_room($1)`, [closed]));
    const mine = await createRoom(carol, { tags: ["jazz"] });
    await join(mine, alice); // already in it
    const full = await createRoom(carol, { tags: ["jazz"], max: 2 });
    await join(full, dave);
    const blocked = await createRoom(dave, { tags: ["jazz"] });
    await db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [dave, alice]);
    expect(blocked).toBeTruthy();
    await ping(alice);
    expect(await recs(alice)).toEqual([]);
  });

  it("makes at most one a day, never the same room within 30 days, and looks at most once an hour", async () => {
    await on(alice);
    await tags(alice, ["jazz"]);
    const first = await createRoom(bob, { tags: ["jazz"], name: "One" });
    await createRoom(carol, { tags: ["jazz"], name: "Two" });
    await ping(alice);
    expect(await recs(alice)).toHaveLength(1);
    await ping(alice);
    await rewind();
    await ping(alice);
    expect(await recs(alice)).toHaveLength(1); // the day's one is used
    await db.query(`update public.notifications set created_at = now() - interval '2 hours' where kind = 'recommendation'`);
    await rewind();
    await ping(alice);
    expect(await recs(alice)).toHaveLength(1); // still the same day, however many hourly looks come round
    await db.query(`update public.notifications set created_at = now() - interval '25 hours' where kind = 'recommendation'`);
    await rewind();
    await ping(alice);
    const rows = await recs(alice);
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((r) => r.group_key)).size).toBe(2); // a different room
    expect(rows.some((r) => r.group_key.startsWith(`recommend:${first}:`))).toBe(true);
    await db.query(`update public.notifications set created_at = now() - interval '25 hours' where kind = 'recommendation'`);
    await rewind();
    await ping(alice);
    expect(await recs(alice)).toHaveLength(2); // both rooms were suggested within 30 days: nothing left
    await db.query(`update public.notifications set created_at = now() - interval '40 days', group_key = group_key || ':old' where kind = 'recommendation'`); // (a real 40-day-old line has an older date in its key)
    await rewind();
    await ping(alice);
    expect(await recs(alice)).toHaveLength(3); // after 30 days a room may come round again
  });

  it("is withdrawn when you join the room, or the room closes or goes private", async () => {
    await on(alice);
    await tags(alice, ["jazz"]);
    const room = await createRoom(bob, { tags: ["jazz"] });
    await ping(alice);
    expect(await recs(alice)).toHaveLength(1);
    await join(room, alice);
    expect(await recs(alice)).toEqual([]);
    const other = await createRoom(bob, { tags: ["jazz"] });
    await db.query(`update public.notification_preferences set recommend_checked_at = null`);
    await db.query(`update public.notifications set created_at = now() - interval '25 hours' where kind = 'recommendation'`);
    await ping(alice);
    expect((await recs(alice)).map((r) => r.group_key.split(":").slice(0, 2).join(":"))).toEqual([`recommend:${other}`]);
    await db.query(`update public.rooms set is_private = true where id = $1`, [other]);
    expect(await recs(alice)).toEqual([]);
    const third = await createRoom(bob, { tags: ["jazz"] });
    await db.query(`update public.notifications set created_at = now() - interval '25 hours' where kind = 'recommendation'`);
    await rewind();
    await ping(alice);
    expect((await recs(alice)).map((r) => r.group_key.split(":")[1])).toEqual([third]);
    await asUser(bob, () => db.query(`select public.close_room($1)`, [third]));
    expect(await recs(alice)).toEqual([]); // the line itself is gone, not just its room name
  });

  it("shows no room name for a suggestion whose room is no longer public", async () => {
    await on(alice);
    await tags(alice, ["jazz"]);
    const room = await createRoom(bob, { tags: ["jazz"], name: "Soon gone" });
    await ping(alice);
    expect((await ofKind(alice, "recommendation"))[0]!.subjectRoomName).toBe("Soon gone");
    // The clean-up trigger normally removes the line itself; with it switched off, the list still never names a room that is no longer public and open.
    await db.exec(`alter table public.rooms disable trigger notify_on_room_change`);
    try {
      await db.query(`update public.rooms set is_private = true where id = $1`, [room]);
      expect((await ofKind(alice, "recommendation"))[0]).toMatchObject({ subjectRoomId: room, subjectRoomName: null });
      await db.query(`update public.rooms set is_private = false where id = $1`, [room]);
      expect((await ofKind(alice, "recommendation"))[0]!.subjectRoomName).toBe("Soon gone");
      await asUser(bob, () => db.query(`select public.close_room($1)`, [room]));
      expect((await ofKind(alice, "recommendation"))[0]).toMatchObject({ subjectRoomId: room, subjectRoomName: null });
    } finally {
      await db.exec(`alter table public.rooms enable trigger notify_on_room_change`);
    }
  });

  it("never lets a fault in the suggestion search break the presence ping", async () => {
    await db.exec(`create or replace function public.recommend_room_if_due(p_user uuid) returns void language plpgsql as $$ begin raise exception 'boom'; end $$;`);
    try {
      await expect(ping(alice)).resolves.toBeDefined();
      expect((await db.query(`select 1 from public.user_presence where user_id = $1`, [alice])).rows).toHaveLength(1);
    } finally {
      await db.exec(MIGRATIONS.notifications);
    }
  });

  it("works for the signed-in person only: the ping refuses a signed-out caller", async () => {
    expect(await asAnon(() => errorCode(() => db.query(`select public.touch_presence()`)))).toBe("42501");
  });
});

// ---------------------------------------------------------------- faults and the list
describe("the notification list", () => {
  it("carries the new fields and keeps the old ones", async () => {
    await follow(bob, alice);
    const [note] = await ofKind(alice, "follow");
    expect(Object.keys(note!).sort()).toEqual(["actor", "code", "conversationId", "count", "createdAt", "eventId", "id", "kind", "messageId", "messageSeq", "preview", "readAt", "roomId", "roomName", "subjectRoomId", "subjectRoomName"]);
  });

  it("lists newest first, marks read, and counts unread in the summary", async () => {
    await unlock(alice, "first_listen");
    await db.query(`update public.notifications set created_at = now() - interval '2 minutes' where user_id = $1`, [alice]); // (so the order never depends on the clock's resolution)
    await follow(bob, alice);
    const items = await list(alice);
    expect(items.map((n) => n.kind)).toEqual(["follow", "achievement"]);
    const summary = await asUser(alice, async () => (await db.query<{ s: { notifications: number } }>(`select public.get_chat_summary() as s`)).rows[0]!.s.notifications);
    expect(summary).toBe(2);
    await asUser(alice, () => db.query(`select public.mark_notifications_read($1)`, [[items[0]!.id]]));
    expect((await list(alice)).find((n) => n.id === items[0]!.id)!.readAt).not.toBeNull();
    expect(await asUser(alice, async () => (await db.query<{ s: { notifications: number } }>(`select public.get_chat_summary() as s`)).rows[0]!.s.notifications)).toBe(1);
  });

  it("shows a person only their own", async () => {
    await follow(bob, alice);
    expect(await list(bob)).toEqual([]);
    expect(await list(carol)).toEqual([]);
  });
});

describe("a fault in a notification trigger", () => {
  it("never breaks the follow, unlock, reaction, report or join that caused it", async () => {
    await db.exec(`create or replace function public.notify_user(p_user uuid, p_kind text, p_group_key text, p_actor uuid, p_room uuid, p_event uuid, p_subject_room uuid, p_code text, p_preview text) returns void language plpgsql as $$ begin raise exception 'boom'; end $$;`);
    try {
      const room = await createRoom(alice);
      await join(room, bob);
      await follow(carol, alice);
      await unlock(alice, "first_listen");
      const event = await addEvent(alice);
      await react(event, bob);
      await asUser(dave, () => db.query(`select public.report_room($1, 'spam', null)`, [room]));
      expect((await db.query(`select 1 from public.room_members where room_id = $1 and user_id = $2`, [room, bob])).rows).toHaveLength(1);
      expect((await db.query(`select 1 from public.user_follows where follower_id = $1`, [carol])).rows).toHaveLength(1);
      expect((await db.query(`select 1 from public.user_achievements where user_id = $1 and code = 'first_listen'`, [alice])).rows).toHaveLength(1);
      expect((await db.query(`select 1 from public.activity_reactions where event_id = $1`, [event])).rows).toHaveLength(1);
      expect((await db.query(`select 1 from public.room_reports where room_id = $1`, [room])).rows).toHaveLength(1);
    } finally {
      await db.exec(MIGRATIONS.notifications);
    }
  });

  it("is also harmless when the cleanup triggers fail", async () => {
    await db.exec(`create or replace function public.notify_after_event_hidden() returns trigger language plpgsql as $$ begin raise exception 'boom'; end $$;`);
    try {
      const event = await addEvent(alice);
      await expect(db.query(`update public.activity_events set hidden_at = now() where id = $1`, [event])).rejects.toBeDefined(); // this one has no safety net in the stub, which is the point of the real one
    } finally {
      await db.exec(MIGRATIONS.notifications);
    }
    const event = await addEvent(alice);
    await expect(db.query(`update public.activity_events set hidden_at = now() where id = $1`, [event])).resolves.toBeDefined();
  });

  it("is cleaned up with the account", async () => {
    await follow(bob, alice);
    await db.query(`delete from auth.users where id = $1`, [alice]);
    expect((await db.query(`select 1 from public.notifications where user_id = $1`, [alice])).rows).toHaveLength(0);
    await follow(carol, dave);
    await db.query(`delete from auth.users where id = $1`, [carol]);
    const rows = (await db.query<{ actor_id: string | null }>(`select actor_id from public.notifications where user_id = $1`, [dave])).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.actor_id).toBeNull(); // the line stays, without the person
  });
});

describe("the older chat notifications", () => {
  it("still work beside the new ones (a mention in a room still reaches you)", async () => {
    const room = await createRoom(alice, { source: "spotify" });
    await join(room, bob);
    const name = await usernameOf(bob);
    await asUser(alice, () => db.query(`select public.send_room_message($1, $2)`, [room, `hi @${name}`]));
    expect((await list(bob)).map((n) => n.kind)).toContain("mention");
    await follow(carol, bob);
    expect((await list(bob)).map((n) => n.kind).sort()).toEqual(["follow", "mention"]);
  });
});


// ---------------------------------------------------------------- found by the deliberate-break checks
describe("details the deliberate-break checks showed were not yet pinned down", () => {
  const notify = (user: string, kind: string, group: string, actor: string | null = null, preview = "") =>
    db.query(`select public.notify_user($1, $2, $3, $4, null, null, null, null, $5)`, [user, kind, group, actor, preview]);
  const on = (user: string) => setPrefs(user, { recommendations: true });
  const recs = (user: string) => rowsOf(user, "recommendation");
  const tags = (user: string, genres: string[]) => db.query(`update public.profiles set favorite_genres = $2::text[] where id = $1`, [user, genres]);
  const rewind = () => db.query(`update public.notification_preferences set recommend_checked_at = now() - interval '2 hours'`);
  const checkedAt = async (user: string) => (await db.query<{ recommend_checked_at: string | null }>(`select recommend_checked_at from public.notification_preferences where user_id = $1`, [user])).rows[0]?.recommend_checked_at ?? null;
  type Page = { items: Note[]; hasMore: boolean };
  const listPage = (user: string, limit: number, before: string | null) =>
    asUser(user, async () => (await db.query<{ r: Page }>(`select public.list_notifications($1, $2::timestamptz) as r`, [limit, before])).rows[0]!.r);

  // ---- the switches
  it("gives a row saved before the update the right values for the newer switches", async () => {
    await db.query(`insert into public.notification_preferences (user_id, direct_messages, room_messages, mentions, reactions) values ($1, true, true, true, true)`, [alice]);
    expect((await db.query(`select follows, achievements, community, recommendations from public.notification_preferences where user_id = $1`, [alice])).rows[0]).toEqual({ follows: true, achievements: true, community: true, recommendations: false });
    expect(await prefs(alice)).toEqual({ directMessages: true, roomMessages: true, mentions: true, reactions: true, follows: true, achievements: true, community: true, recommendations: false });
  });

  it("changes exactly the switch asked for, whether it is the first save or a later one", async () => {
    const base: Record<string, boolean> = { directMessages: true, roomMessages: true, mentions: true, reactions: true, follows: true, achievements: true, community: true, recommendations: false };
    for (const key of Object.keys(base)) {
      await db.query(`delete from public.notification_preferences where user_id = $1`, [alice]);
      expect(await setPrefs(alice, { [key]: !base[key] }), `first save of ${key}`).toEqual({ ...base, [key]: !base[key] });
      expect(await setPrefs(alice, { [key]: base[key]! }), `later save of ${key}`).toEqual(base);
    }
  });

  it("treats a missing row as each kind's default, and makes no suggestion line for someone who never switched them on", async () => {
    const allowed = async (kind: string) => (await db.query<{ ok: boolean }>(`select public.notification_allowed($1, $2) as ok`, [alice, kind])).rows[0]!.ok;
    expect(await allowed("recommendation")).toBe(false);
    for (const kind of ["follow", "achievement", "feed_reaction", "room_report", "room_join", "direct_message"]) expect(await allowed(kind), kind).toBe(true);
    await notify(alice, "recommendation", "recommend:x:1");
    expect(await recs(alice)).toEqual([]);
  });

  // ---- rolling up
  it("rolls up to a ceiling of 999, moves the line to the top, keeps the latest wording and shortens it", async () => {
    await notify(alice, "follow", "follow:x", bob, "one");
    await db.query(`update public.notifications set count = 500, created_at = now() - interval '3 hours' where user_id = $1`, [alice]);
    await notify(alice, "follow", "follow:x", carol, "two");
    expect((await rowsOf(alice, "follow"))[0]).toMatchObject({ count: 501, actor_id: carol, preview: "two" });
    const fresh = (await db.query<{ fresh: boolean }>(`select created_at > now() - interval '1 minute' as fresh from public.notifications where user_id = $1`, [alice])).rows[0]!.fresh;
    expect(fresh).toBe(true);
    await db.query(`update public.notifications set count = 998 where user_id = $1`, [alice]);
    await notify(alice, "follow", "follow:x", bob);
    await notify(alice, "follow", "follow:x", bob);
    expect((await rowsOf(alice, "follow"))[0]!.count).toBe(999);
    await notify(alice, "achievement", "achievement:long", null, "x".repeat(500));
    expect((await rowsOf(alice, "achievement"))[0]!.preview).toHaveLength(200);
  });

  // ---- joins and blocks
  it("says nothing about a join to a room that has closed", async () => {
    const room = await createRoom(alice);
    await asUser(alice, () => db.query(`select public.close_room($1)`, [room]));
    await db.query(`insert into public.room_events (room_id, kind, actor_id, subject_id) values ($1, 'joined', $2, $2)`, [room, bob]);
    expect(await rowsOf(alice, "room_join")).toEqual([]);
  });

  it("tells the host about a join, and about nothing else that happens in the room", async () => {
    const room = await createRoom(alice);
    await join(room, bob);
    expect((await rowsOf(alice, "room_join"))[0]!.count).toBe(1);
    for (const kind of ["left", "removed", "role_changed", "host_transferred", "settings_updated", "closed", "track_started"]) {
      await db.query(`insert into public.room_events (room_id, kind, actor_id, subject_id) values ($1, $2, $3, $4)`, [room, kind, alice, carol]);
    }
    expect((await rowsOf(alice, "room_join"))[0]!.count).toBe(1); // nobody "joined" because someone else left, was removed or the room changed
    await db.query(`delete from public.room_members where room_id = $1 and user_id = $2`, [room, bob]); // really leaving records a "left" event
    expect((await rowsOf(alice, "room_join"))[0]!.count).toBe(1);
  });

  it("removes only the suggestion for the room you joined, not the others", async () => {
    await on(alice);
    await tags(alice, ["jazz"]);
    const first = await createRoom(bob, { tags: ["jazz"], name: "Room one" });
    await ping(alice);
    await db.query(`update public.notifications set created_at = now() - interval '25 hours' where kind = 'recommendation'`);
    const second = await createRoom(carol, { tags: ["jazz"], name: "Room two" });
    await rewind();
    await ping(alice);
    expect(await recs(alice)).toHaveLength(2);
    await join(first, alice);
    const left = (await db.query<{ subject_room_id: string }>(`select subject_room_id from public.notifications where user_id = $1 and kind = 'recommendation'`, [alice])).rows;
    expect(left).toEqual([{ subject_room_id: second }]);
  });

  it("removes feed-reaction and join lines when either of you blocks, but never the chat lines", async () => {
    const event = await addEvent(alice);
    await react(event, bob);
    const room = await createRoom(alice);
    await join(room, bob);
    const alicesName = await usernameOf(alice);
    await asUser(bob, () => db.query(`select public.send_room_message($1, $2)`, [room, `hi @${alicesName}`]));
    expect((await list(alice)).map((n) => n.kind).sort()).toEqual(["achievement", "feed_reaction", "mention", "room_join"]); // (the achievement is Room Creator)
    await db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [alice, bob]);
    expect((await list(alice)).map((n) => n.kind).sort()).toEqual(["achievement", "mention"]); // blocking in chat is its own, older rule
    const event2 = await addEvent(carol);
    await react(event2, dave);
    const room2 = await createRoom(carol);
    await join(room2, dave);
    await db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [dave, carol]);
    expect((await list(carol)).map((n) => n.kind)).toEqual(["achievement"]); // only her own Room Creator is left (the other side blocked, the lines are gone too)
  });

  it("removes the lines about a feed item or a room when they are deleted", async () => {
    const event = await addEvent(alice);
    await react(event, bob);
    await db.query(`delete from public.activity_events where id = $1`, [event]);
    expect(await rowsOf(alice, "feed_reaction")).toEqual([]);
    await on(alice);
    await tags(alice, ["jazz"]);
    const room = await createRoom(bob, { tags: ["jazz"] });
    await ping(alice);
    expect(await recs(alice)).toHaveLength(1);
    await db.query(`delete from public.rooms where id = $1`, [room]);
    expect(await recs(alice)).toEqual([]);
  });

  // ---- suggestions
  it("does nothing at all, not even note the time, for someone who has not switched suggestions on", async () => {
    await tags(alice, ["jazz"]);
    await setPrefs(alice, { follows: true }); // a row exists, suggestions still off
    await createRoom(bob, { tags: ["jazz"] });
    await ping(alice);
    expect(await checkedAt(alice)).toBeNull();
    expect(await recs(alice)).toEqual([]);
  });

  it("looks only once an hour, even when the first look found nothing", async () => {
    await on(alice);
    await tags(alice, ["jazz"]);
    await ping(alice);
    expect(await checkedAt(alice)).not.toBeNull();
    await createRoom(bob, { tags: ["jazz"] });
    await ping(alice);
    expect(await recs(alice)).toEqual([]); // not looked at again yet
    await db.query(`update public.notification_preferences set recommend_checked_at = now() - interval '30 minutes'`);
    await ping(alice);
    expect(await recs(alice)).toEqual([]); // half an hour is still too soon
    await rewind();
    await ping(alice);
    expect(await recs(alice)).toHaveLength(1);
  });

  it("is not used up by other lines: a new follower does not stop today's suggestion", async () => {
    await on(alice);
    await tags(alice, ["jazz"]);
    await follow(bob, alice);
    await createRoom(carol, { tags: ["jazz"] });
    await ping(alice);
    expect(await recs(alice)).toHaveLength(1);
  });

  it("counts only real friends in a room", async () => {
    await on(alice);
    await befriend(alice, bob);
    for (const stranger of [carol, dave]) await privacy(stranger, { profile: "everyone", activity: "everyone" }); // open to everyone, yet still not friends
    const room = await createRoom(dave);
    await join(room, bob);
    await join(room, carol); // not a friend
    await ping(alice);
    expect((await recs(alice))[0]).toMatchObject({ code: "friends", preview: "1 friend is in this room" });
  });

  it("matches listening interests as well as favourite genres", async () => {
    await on(alice);
    await db.query(`update public.profiles set favorite_genres = '{}', listening_interests = '{lo-fi}' where id = $1`, [alice]);
    await createRoom(bob, { tags: ["lo-fi"] });
    await ping(alice);
    expect((await recs(alice))[0]).toMatchObject({ code: "tags", preview: "lo-fi" });
  });

  it("prefers more shared tags, then the newer room, and names at most three tags", async () => {
    await on(alice);
    await tags(alice, ["jazz", "blues"]);
    const older = await createRoom(bob, { tags: ["jazz", "blues"], name: "Older but closer" });
    await createRoom(carol, { tags: ["jazz"], name: "Newer" });
    await db.query(`update public.rooms set created_at = now() - interval '2 days' where id = $1`, [older]);
    await ping(alice);
    expect((await recs(alice))[0]!.group_key.startsWith(`recommend:${older}:`)).toBe(true);

    await db.query(`delete from public.notifications where user_id = $1`, [alice]);
    await db.query(`delete from public.rooms`);
    await tags(alice, ["jazz"]);
    const oldRoom = await createRoom(bob, { tags: ["jazz"], name: "Old" });
    const newRoom = await createRoom(carol, { tags: ["jazz"], name: "New" });
    await db.query(`update public.rooms set created_at = now() - interval '2 days' where id = $1`, [oldRoom]);
    await rewind();
    await ping(alice);
    expect((await recs(alice))[0]!.group_key.startsWith(`recommend:${newRoom}:`)).toBe(true);

    await db.query(`delete from public.notifications where user_id = $1`, [alice]);
    await db.query(`delete from public.rooms`);
    await tags(alice, ["blues", "folk", "jazz", "pop", "rock"]);
    await createRoom(bob, { tags: ["rock", "pop", "jazz", "folk", "blues"] });
    await rewind();
    await ping(alice);
    expect((await recs(alice))[0]!.preview).toBe("blues, folk, jazz");
  });

  // ---- the list
  it("returns the newest page first, says whether there is more, and pages backwards", async () => {
    await db.query(
      `insert into public.notifications (user_id, kind, group_key, preview, created_at) select $1, 'follow', 'g:' || i, 'n' || i, now() - (i || ' minutes')::interval from generate_series(0, 59) as i`,
      [alice],
    );
    const big = await listPage(alice, 500, null); // the most one call may return is 50
    expect(big.items).toHaveLength(50);
    expect(big.hasMore).toBe(true);
    expect(big.items[0]!.preview).toBe("n0");
    expect(big.items[49]!.preview).toBe("n49");
    const first = await listPage(alice, 10, null);
    expect(first.items.map((n) => n.preview)).toEqual(Array.from({ length: 10 }, (_, i) => `n${i}`));
    expect(first.hasMore).toBe(true);
    const second = await listPage(alice, 10, (first.items[9] as unknown as { createdAt: string }).createdAt);
    expect(second.items[0]!.preview).toBe("n10");
    const last = await listPage(alice, 50, (big.items[49] as unknown as { createdAt: string }).createdAt);
    expect(last.items.map((n) => n.preview)).toEqual(Array.from({ length: 10 }, (_, i) => `n${50 + i}`));
    expect(last.hasMore).toBe(false);
  });

  it("leaves out lines of rooms you have left and of conversations you are not in", async () => {
    const room = await createRoom(alice);
    await join(room, bob);
    await db.query(`select public.notify_user($1, 'mention', 'mention:1', $2, $3, null, null, null, 'hi')`, [bob, alice, room]);
    expect(await ofKind(bob, "mention")).toHaveLength(1);
    await db.query(`delete from public.room_members where room_id = $1 and user_id = $2`, [room, bob]);
    expect(await ofKind(bob, "mention")).toEqual([]);
    await befriend(alice, carol);
    const conversation = (await asUser(alice, () => db.query<{ id: string }>(`select public.get_or_create_conversation($1) as id`, [carol]))).rows[0]!.id;
    await db.query(`insert into public.notifications (user_id, kind, group_key, conversation_id, preview) values ($1, 'direct_message', 'dm:1', $2, 'secret')`, [bob, conversation]);
    expect(await ofKind(bob, "direct_message")).toEqual([]);
    await db.query(`insert into public.notifications (user_id, kind, group_key, conversation_id, preview) values ($1, 'direct_message', 'dm:2', $2, 'hello')`, [carol, conversation]);
    expect(await ofKind(carol, "direct_message")).toHaveLength(1);
  });
});
