/**
 * Tests the REAL discovery migration (migration 17) in an embedded Postgres, on top
 * of every earlier migration. Proves: room tags obey their rules and only the host
 * can set them; public-room discovery lists only public, open rooms and filters,
 * sorts and describes them as documented (moderators, how many are listening,
 * who joined today, which of YOUR friends are in); reporting works once per person
 * and never reveals who reported; people suggestions come only from people who chose
 * to be discoverable, are never blocked, always carry a real reason, and never reveal
 * more than that person's own privacy allows.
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
  MIGRATIONS.discovery,
];

let alice: string;
let bob: string;
let carol: string;
let dave: string;

beforeAll(async () => {
  db = await createDb(STACK());
});
beforeEach(async () => {
  // Every test starts with nobody and no rooms, so suggestions and listings only ever see this test's people.
  await db.query(`delete from public.rooms`);
  await db.query(`delete from auth.users`);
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

async function befriend(a: string, b: string) {
  await db.query(`insert into public.friendships (requester_id, addressee_id, status, responded_at) values ($1, $2, 'accepted', now())`, [a, b]);
}

async function privacy(user: string, parts: { profile?: string; activity?: string; artists?: string }) {
  await db.query(`insert into public.user_privacy (user_id) values ($1) on conflict do nothing`, [user]);
  if (parts.profile) await db.query(`update public.user_privacy set profile_visibility = $2 where user_id = $1`, [user, parts.profile]);
  if (parts.activity) await db.query(`update public.user_privacy set activity_visibility = $2 where user_id = $1`, [user, parts.activity]);
  if (parts.artists) await db.query(`update public.user_privacy set artists_visibility = $2 where user_id = $1`, [user, parts.artists]);
}
const open = (user: string) => privacy(user, { profile: "everyone" });

async function tagsOf(user: string, genres: string[], interests: string[] = []) {
  await db.query(`update public.profiles set favorite_genres = $2::text[], listening_interests = $3::text[] where id = $1`, [user, genres, interests]);
}

type RoomOpts = { source?: "spotify" | "youtube"; name?: string; category?: string; description?: string | null; tags?: string[]; max?: number };
async function createRoom(host: string, opts: RoomOpts = {}): Promise<string> {
  const source = opts.source ?? "spotify";
  const result = await asUser(host, () =>
    db.query<{ id: string }>(
      `insert into public.rooms (host_id, name, category, is_private, music_source, description, tags, max_members)
       values ($1, $2, $3, $4, $5, $6, $7::text[], $8) returning id`,
      [host, opts.name ?? `Room ${Math.random().toString(16).slice(2, 8)}`, opts.category ?? "Music", source === "youtube", source, opts.description ?? null, opts.tags ?? [], opts.max ?? 50],
    ),
  );
  return result.rows[0]!.id;
}
const join = (room: string, user: string, role = "member") => db.query(`insert into public.room_members (room_id, user_id, role) values ($1, $2, $3) on conflict do nothing`, [room, user, role]);

type Row = {
  id: string;
  name: string;
  description: string | null;
  category: string;
  music_source: string;
  host_id: string;
  host_username: string;
  member_count: number | string;
  max_members: number;
  has_space: boolean;
  is_member: boolean;
  total_count: number | string;
  tags: string[];
  moderators: { id: string; username: string; display_name: string; avatar_path: string | null; role: string }[];
  listening_now: number | string;
  joined_24h: number | string;
  friends_here: { count: number; people: { id: string; username: string; display_name: string; avatar_path: string | null }[] };
};
type Filters = { q?: string | null; source?: string | null; sort?: string; limit?: number; offset?: number; category?: string | null; tag?: string | null };
const discover = (viewer: string, f: Filters = {}) =>
  asUser(viewer, async () =>
    (
      await db.query<Row>(`select * from public.discover_rooms($1::text, $2::text, $3::text, $4::int, $5::int, $6::text, $7::text)`, [
        f.q ?? null,
        f.source ?? null,
        f.sort ?? "newest",
        f.limit ?? 12,
        f.offset ?? 0,
        f.category ?? null,
        f.tag ?? null,
      ])
    ).rows,
  );
const names = async (viewer: string, f: Filters = {}) => (await discover(viewer, f)).map((row) => row.name);

async function beatIn(user: string, room: string, ageSeconds = 0, ok = true) {
  await db.query(
    `insert into public.listening_sessions (user_id, client_session_id, room_id, source, last_ok, last_beat_at) values ($1, $2, $3, 'spotify', $4, now() - make_interval(secs => $5))`,
    [user, newSession(), room, ok, ageSeconds],
  );
}
async function joinedAgo(room: string, user: string, hours: number) {
  await join(room, user);
  await db.query(`update public.room_events set created_at = now() - make_interval(hours => $3) where room_id = $1 and subject_id = $2 and kind = 'joined'`, [room, user, hours]);
}

type Person = {
  id: string;
  username: string;
  display_name: string;
  avatar_path: string | null;
  bio: string | null;
  relationship: string;
  following: boolean;
  can_follow: boolean;
  score: number;
  reasons: { mutual: { count: number; people: { id: string; username: string; display_name: string; avatar_path: string | null }[] }; tags: string[]; rooms: string[]; artists: number; follows_you: boolean };
};
type People = { total: number; items: Person[] };
const people = (viewer: string, q: string | null = null, genre: string | null = null, limit = 12, offset = 0) =>
  asUser(viewer, async () => (await db.query<{ discover_people: People }>(`select public.discover_people($1::text, $2::text, $3::int, $4::int)`, [q, genre, limit, offset])).rows[0]!.discover_people);
const ids = async (viewer: string, q: string | null = null, genre: string | null = null) => (await people(viewer, q, genre)).items.map((item) => item.id);

// ---------------------------------------------------------------- setup and locking
describe("the migration", () => {
  it("is safe to run twice and keeps what is there", async () => {
    const room = await createRoom(alice, { tags: ["jazz"] });
    await asUser(bob, () => db.query(`select public.report_room($1, 'spam', null)`, [room]));
    await db.exec(MIGRATIONS.discovery);
    expect((await db.query<{ tags: string[] }>(`select tags from public.rooms where id = $1`, [room])).rows[0]!.tags).toEqual(["jazz"]);
    expect((await db.query(`select 1 from public.room_reports`)).rows).toHaveLength(1);
    expect((await db.query<{ n: number }>(`select count(*)::int as n from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'discover_rooms'`)).rows[0]!.n).toBe(1);
    expect((await discover(carol)).map((row) => row.id)).toEqual([room]);
  });

  it("only accepts report rows of a sensible shape, whoever writes them", async () => {
    const room = await createRoom(alice);
    const insert = (reason: string, status: string, details: string | null) =>
      errorCode(() => db.query(`insert into public.room_reports (room_id, reporter_id, reason, status, details) values ($1, $2, $3, $4, $5)`, [room, bob, reason, status, details]));
    expect(await insert("boring", "open", null)).toBe("23514");
    expect(await insert("spam", "pending", null)).toBe("23514");
    expect(await insert("spam", "open", "x".repeat(501))).toBe("23514");
    expect(await insert("spam", "open", "bad\u0007text")).toBe("23514");
    expect(await insert("spam", "open", "")).toBe("23514");
    expect(await insert("spam", "open", "two\nlines")).toBeNull();
  });

  it("keeps the reports table away from browsers entirely", async () => {
    const rls = await db.query<{ relrowsecurity: boolean }>(`select relrowsecurity from pg_class where oid = 'public.room_reports'::regclass`);
    expect(rls.rows[0]?.relrowsecurity).toBe(true);
    expect((await db.query(`select 1 from pg_policies where schemaname = 'public' and tablename = 'room_reports'`)).rows).toHaveLength(0);
    for (const sql of [`select * from public.room_reports`, `delete from public.room_reports`, `update public.room_reports set status = 'reviewed'`, `insert into public.room_reports (room_id, reporter_id, reason) values ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', 'spam')`]) {
      expect(await asUser(alice, () => errorCode(() => db.query(sql))), sql).toBe("42501");
      expect(await asAnon(() => errorCode(() => db.query(sql))), `anon ${sql}`).toBe("42501");
    }
  });

  it("lets signed-in people call only the six app functions", async () => {
    const callable = ["discover_rooms(text, text, text, integer, integer, text, text)", "list_room_tags(integer)", "get_room_community(uuid)", "report_room(uuid, text, text)", "list_room_reports(uuid)", "discover_people(text, text, integer, integer)"];
    for (const fn of callable) {
      const row = (await db.query<{ a: boolean; n: boolean }>(`select has_function_privilege('authenticated', 'public.${fn}', 'execute') as a, has_function_privilege('anon', 'public.${fn}', 'execute') as n`)).rows[0]!;
      expect(row.a, `${fn} authenticated`).toBe(true);
      expect(row.n, `${fn} anon`).toBe(false);
    }
    for (const fn of ["room_moderators_json(uuid, uuid)", "room_listening_now(uuid)", "room_joined_24h(uuid)", "room_friends_here_json(uuid, uuid)"]) {
      const row = (await db.query<{ a: boolean; n: boolean }>(`select has_function_privilege('authenticated', 'public.${fn}', 'execute') as a, has_function_privilege('anon', 'public.${fn}', 'execute') as n`)).rows[0]!;
      expect(row, fn).toEqual({ a: false, n: false });
    }
  });

  it("refuses everything to someone who is not signed in", async () => {
    const room = await createRoom(alice, { tags: ["jazz"] });
    const sqls = [
      `select * from public.discover_rooms()`,
      `select * from public.list_room_tags()`,
      `select public.get_room_community('${room}')`,
      `select public.report_room('${room}', 'spam', null)`,
      `select public.list_room_reports('${room}')`,
      `select public.discover_people()`,
    ];
    for (const sql of sqls) expect(await asAnon(() => errorCode(() => db.query(sql))), sql).toBe("42501");
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '', false);`);
    try {
      expect(await db.query(`select * from public.discover_rooms()`).then((r) => r.rows)).toEqual([]); // no signed-in person: nothing listed
      expect(await db.query(`select * from public.list_room_tags()`).then((r) => r.rows)).toEqual([]);
      for (const sql of sqls.slice(2)) expect(await errorMessage(() => db.query(sql)), sql).toContain("not_signed_in");
    } finally {
      await db.exec(`reset role;`);
    }
  });
});

// ---------------------------------------------------------------- tags
describe("room tags", () => {
  const setTags = (user: string, room: string, tags: string[]) => asUser(user, () => db.query(`update public.rooms set tags = $2::text[] where id = $1 returning id`, [room, tags]));
  const read = async (room: string) => (await db.query<{ tags: string[] }>(`select tags from public.rooms where id = $1`, [room])).rows[0]!.tags;

  it("start empty, and the host can set up to five", async () => {
    const room = await createRoom(alice);
    expect(await read(room)).toEqual([]);
    expect((await setTags(alice, room, ["jazz", "lo-fi", "late night", "r&b", "k-pop"])).rows).toHaveLength(1);
    expect(await read(room)).toEqual(["jazz", "lo-fi", "late night", "r&b", "k-pop"]);
    expect((await setTags(alice, room, [])).rows).toHaveLength(1);
    expect(await read(room)).toEqual([]);
  });

  it("are empty when a room is made without saying anything about them", async () => {
    const room = (await asUser(alice, () => db.query<{ id: string }>(`insert into public.rooms (host_id, name, category, is_private, music_source) values ($1, 'No tags here', 'Music', false, 'spotify') returning id`, [alice]))).rows[0]!.id;
    expect(await read(room)).toEqual([]);
  });

  it("can be chosen when the room is made", async () => {
    const room = await createRoom(alice, { tags: ["synthwave", "retro"] });
    expect(await read(room)).toEqual(["synthwave", "retro"]);
  });

  it("must be short, lower-case, tidy and without repeats", async () => {
    const room = await createRoom(alice);
    const bad: [string, string[]][] = [
      ["six tags", ["a1", "b2", "c3", "d4", "e5", "f6"]],
      ["upper case", ["Jazz"]],
      ["spaces at the ends", [" jazz"]],
      ["one character", ["j"]],
      ["25 characters", ["x".repeat(25)]],
      ["empty", [""]],
      ["a repeat", ["jazz", "jazz"]],
      ["markup", ["<b>jazz</b>"]],
      ["a quote", ['ja"zz']],
      ["a slash", ["jazz/blues"]],
      ["a backslash", ["jazz\\blues"]],
      ["two spaces in a row", ["late  night"]],
      ["a control character", ["jazz\u0007"]],
      ["a line break", ["jazz\nblues"]],
    ];
    for (const [label, tags] of bad) expect(await errorCode(() => setTags(alice, room, tags)), label).toBe("23514");
    expect(await errorCode(() => db.query(`update public.rooms set tags = array[null]::text[] where id = $1`, [room]))).toBe("23514");
    expect(await errorCode(() => db.query(`update public.rooms set tags = null where id = $1`, [room]))).toBe("23502");
    expect(await read(room)).toEqual([]);
    expect((await setTags(alice, room, ["x".repeat(24), "ab"])).rows).toHaveLength(1); // the limits themselves are fine
  });

  it("can only be changed by the host", async () => {
    const room = await createRoom(alice, { tags: ["jazz"] });
    await join(room, bob, "co_host");
    await join(room, carol);
    expect((await setTags(bob, room, ["rock"])).rows).toHaveLength(0); // a moderator cannot
    expect((await setTags(carol, room, ["rock"])).rows).toHaveLength(0);
    expect((await setTags(dave, room, ["rock"])).rows).toHaveLength(0);
    expect(await read(room)).toEqual(["jazz"]);
    expect(await asAnon(() => errorCode(() => db.query(`update public.rooms set tags = '{x1}' where id = $1`, [room])))).toBe("42501");
  });

  it("lists at most 40 tags, however many are asked for", async () => {
    for (let r = 0; r < 10; r += 1) await createRoom(alice, { tags: [`tag${r}a`, `tag${r}b`, `tag${r}c`, `tag${r}d`, `tag${r}e`] });
    expect((await asUser(bob, () => db.query(`select * from public.list_room_tags(1000)`))).rows).toHaveLength(40);
    expect((await asUser(bob, () => db.query(`select * from public.list_room_tags(40)`))).rows).toHaveLength(40);
    expect((await asUser(bob, () => db.query(`select * from public.list_room_tags(7)`))).rows).toHaveLength(7);
    expect((await asUser(bob, () => db.query(`select * from public.list_room_tags(null)`))).rows).toHaveLength(20);
  });

  it("lists the most used among public, open rooms only", async () => {
    await createRoom(alice, { tags: ["jazz", "chill"] });
    await createRoom(bob, { tags: ["jazz", "rock"] });
    await createRoom(carol, { tags: ["jazz"] });
    const hidden = await createRoom(dave, { tags: ["secret", "chill"] });
    await db.query(`update public.rooms set is_private = true where id = $1`, [hidden]);
    await createRoom(alice, { source: "youtube", tags: ["secret"] }); // private
    const tags = (await asUser(alice, () => db.query<{ tag: string; room_count: number | string }>(`select * from public.list_room_tags()`))).rows.map((row) => [row.tag, Number(row.room_count)]);
    expect(tags).toEqual([["jazz", 3], ["chill", 1], ["rock", 1]]);
    const two = (await asUser(alice, () => db.query<{ tag: string }>(`select * from public.list_room_tags(2)`))).rows.map((row) => row.tag);
    expect(two).toEqual(["jazz", "chill"]);
    expect((await asUser(alice, () => db.query(`select * from public.list_room_tags(0)`))).rows).toHaveLength(1);
    expect((await asUser(alice, () => db.query(`select * from public.list_room_tags(1000)`))).rows.length).toBeLessThanOrEqual(40);
    const closed = await createRoom(bob, { tags: ["gone"] });
    await asUser(bob, () => db.query(`select public.close_room($1)`, [closed]));
    expect((await asUser(alice, () => db.query<{ tag: string }>(`select * from public.list_room_tags()`))).rows.map((row) => row.tag)).not.toContain("gone");
  });
});

// ---------------------------------------------------------------- public room discovery
describe("discovering public rooms", () => {
  it("lists public, open rooms and never a private or closed one", async () => {
    const pub = await createRoom(alice, { name: "Public One" });
    await createRoom(alice, { source: "youtube", name: "Private YouTube" });
    const turned = await createRoom(bob, { name: "Turned Private" });
    await db.query(`update public.rooms set is_private = true where id = $1`, [turned]);
    const closed = await createRoom(bob, { name: "Closed One" });
    await asUser(bob, () => db.query(`select public.close_room($1)`, [closed]));
    expect(await names(carol)).toEqual(["Public One"]);
    expect((await discover(carol))[0]!.id).toBe(pub);
    expect(await names(alice)).toEqual(["Public One"]); // not even the host's own private room is listed here
  });

  it("filters by music source, category and one tag", async () => {
    await createRoom(alice, { name: "Jazz Night", category: "Chill", tags: ["jazz", "late night"] });
    await createRoom(bob, { name: "Study Beats", category: "Focus", tags: ["lo-fi"] });
    await createRoom(carol, { name: "Party Time", category: "Party", tags: ["jazz"] });
    expect((await names(dave, { source: "spotify" })).length).toBe(3);
    expect(await names(dave, { source: "youtube" })).toEqual([]);
    expect(await names(dave, { category: "Focus" })).toEqual(["Study Beats"]);
    expect((await names(dave, { tag: "jazz" })).sort()).toEqual(["Jazz Night", "Party Time"]);
    expect(await names(dave, { tag: "  JAZZ " })).toHaveLength(2); // tidied before it is compared
    expect(await names(dave, { tag: "late night" })).toEqual(["Jazz Night"]);
    expect(await names(dave, { tag: "jaz" })).toEqual([]); // a tag filter is exact
    expect(await names(dave, { category: "Chill", tag: "jazz" })).toEqual(["Jazz Night"]);
    expect(await names(dave, { category: "Gaming" })).toEqual([]);
    expect((await names(dave, { source: "", category: "", tag: "" })).length).toBe(3); // empty means no filter
  });

  it("searches names, descriptions and tags, treating % and _ as plain characters", async () => {
    await createRoom(alice, { name: "Midnight Radio", description: "Slow synthwave until dawn", tags: ["ambient"] });
    await createRoom(bob, { name: "100% Rock", description: "loud", tags: ["rock"] });
    await createRoom(carol, { name: "Under_score", description: null, tags: ["indie"] });
    expect(await names(dave, { q: "midnight" })).toEqual(["Midnight Radio"]);
    expect(await names(dave, { q: "SYNTH" })).toEqual(["Midnight Radio"]); // a description
    expect(await names(dave, { q: "ambi" })).toEqual(["Midnight Radio"]); // a tag
    expect(await names(dave, { q: "%" })).toEqual(["100% Rock"]);
    expect(await names(dave, { q: "_" })).toEqual(["Under_score"]);
    expect(await names(dave, { q: "\\" })).toEqual([]);
    expect((await names(dave, { q: "   " })).length).toBe(3);
    expect(await names(dave, { q: "nothing like this" })).toEqual([]);
    expect(await names(dave, { q: "' or 1=1 --" })).toEqual([]);
  });

  it("sorts newest first, then by most people, trending and listening now; an unknown sort means newest", async () => {
    const old = await createRoom(alice, { name: "Old Big" });
    const mid = await createRoom(bob, { name: "Middle Busy" });
    const fresh = await createRoom(carol, { name: "Fresh Quiet" });
    await db.query(`update public.rooms set created_at = now() - interval '3 days' where id = $1`, [old]);
    await db.query(`update public.rooms set created_at = now() - interval '2 days' where id = $1`, [mid]);
    for (let i = 0; i < 3; i += 1) await joinedAgo(old, await signUp(`Old fan ${i}`), 72); // 4 people, none today
    for (let i = 0; i < 2; i += 1) await joinedAgo(mid, await signUp(`Mid fan ${i}`), 1); // 3 people, 2 today
    const listener = await signUp("Listener");
    await join(fresh, listener);
    await beatIn(listener, fresh); // 2 people, 1 today, 1 listening
    expect(await names(dave)).toEqual(["Fresh Quiet", "Middle Busy", "Old Big"]);
    expect(await names(dave, { sort: "active" })).toEqual(["Old Big", "Middle Busy", "Fresh Quiet"]);
    expect(await names(dave, { sort: "trending" })).toEqual(["Middle Busy", "Fresh Quiet", "Old Big"]);
    expect(await names(dave, { sort: "listening" })).toEqual(["Fresh Quiet", "Old Big", "Middle Busy"]);
    expect(await names(dave, { sort: "bogus" })).toEqual(["Fresh Quiet", "Middle Busy", "Old Big"]);
    expect(await names(dave, { sort: "" })).toEqual(["Fresh Quiet", "Middle Busy", "Old Big"]);
  });

  it("breaks ties in trending by listening now, then by people", async () => {
    const a = await createRoom(alice, { name: "Alpha" });
    const b = await createRoom(bob, { name: "Beta" });
    const c = await createRoom(carol, { name: "Gamma" });
    for (const room of [a, b, c]) await joinedAgo(room, await signUp("Joiner"), 1); // all: one joined today
    const l = await signUp("L");
    await join(b, l);
    await beatIn(l, b); // beta: listening now (and one more member, too)
    await join(c, await signUp("Extra"));
    expect((await names(dave, { sort: "trending" }))[0]).toBe("Beta"); // 2 joined today (the listener too) beats the rest
    const only = await names(dave, { sort: "listening" });
    expect(only[0]).toBe("Beta");
    expect(only.slice(1)).toEqual(["Gamma", "Alpha"]); // no one listening: the one with more people first
  });

  it("pages with a total, caps a page at 24 and clamps odd values", async () => {
    for (let i = 0; i < 5; i += 1) {
      const host = await signUp(`Host ${i}`);
      const room = await createRoom(host, { name: `Room ${i}` });
      await db.query(`update public.rooms set created_at = now() - make_interval(mins => $2) where id = $1`, [room, i]);
    }
    const first = await discover(dave, { limit: 2 });
    expect(first.map((row) => row.name)).toEqual(["Room 0", "Room 1"]);
    expect(Number(first[0]!.total_count)).toBe(5);
    expect((await discover(dave, { limit: 2, offset: 2 })).map((row) => row.name)).toEqual(["Room 2", "Room 3"]);
    expect((await discover(dave, { limit: 2, offset: 4 })).map((row) => row.name)).toEqual(["Room 4"]);
    expect(await discover(dave, { limit: 2, offset: 6 })).toEqual([]);
    expect(await discover(dave, { limit: 0 })).toHaveLength(1);
    expect(await discover(dave, { limit: -3 })).toHaveLength(1);
    expect(await discover(dave, { limit: 1000 })).toHaveLength(5);
    expect(await discover(dave, { offset: -5 })).toHaveLength(5);
    expect((await asUser(dave, () => db.query(`select * from public.discover_rooms(null, null, 'newest', null, null)`))).rows).toHaveLength(5);
  });

  it("never returns more than 24 rooms to a page", async () => {
    for (let h = 0; h < 3; h += 1) {
      const host = await signUp(`Host ${h}`);
      for (let i = 0; i < 9; i += 1) await createRoom(host, { name: `Room ${h}-${i}` });
    }
    const all = await discover(dave, { limit: 1000 });
    expect(all).toHaveLength(24);
    expect(Number(all[0]!.total_count)).toBe(27);
    expect(await discover(dave, { limit: 1000, offset: 24 })).toHaveLength(3);
  });

  it("still answers the older five-value call", async () => {
    await createRoom(alice, { name: "Old Style" });
    const rows = (await asUser(bob, () => db.query<Row>(`select * from public.discover_rooms('old', null, 'active', 12, 0)`))).rows;
    expect(rows.map((row) => row.name)).toEqual(["Old Style"]);
    expect(Object.keys(rows[0]!).sort()).toEqual(
      ["category", "created_at", "description", "friends_here", "has_space", "host_avatar_path", "host_display_name", "host_id", "host_username", "id", "is_member", "joined_24h", "listening_now", "max_members", "member_count", "moderators", "music_source", "name", "cover_path", "tags", "total_count"].sort(),
    );
  });

  it("says who is in it, how full it is and whether you are a member", async () => {
    const room = await createRoom(alice, { name: "Little", max: 2 });
    let row = (await discover(bob))[0]!;
    expect(row).toMatchObject({ id: room, host_id: alice, is_member: false, has_space: true, max_members: 2 });
    expect(Number(row.member_count)).toBe(1);
    await join(room, bob);
    row = (await discover(bob))[0]!;
    expect(row).toMatchObject({ is_member: true, has_space: false });
    expect(Number(row.member_count)).toBe(2);
    expect((await discover(alice))[0]!.is_member).toBe(true);
    expect((await discover(carol))[0]!.is_member).toBe(false);
  });

  it("shows the host and up to three moderators, leaving out anyone blocked with the viewer", async () => {
    const room = await createRoom(alice, { name: "Crew" });
    const mods: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      const m = await signUp(`Mod ${i}`);
      await join(room, m, "co_host");
      mods.push(m);
    }
    await join(room, carol); // an ordinary member is never listed
    let row = (await discover(dave))[0]!;
    expect(row.moderators).toHaveLength(4); // the host and three moderators
    expect(row.moderators[0]).toMatchObject({ id: alice, role: "host" });
    expect(row.moderators.slice(1).every((m) => m.role === "co_host")).toBe(true);
    expect(row.moderators.map((m) => m.id)).not.toContain(carol);
    expect(Object.keys(row.moderators[0]!).sort()).toEqual(["avatar_path", "display_name", "id", "role", "username"]);
    await db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [dave, mods[0]]);
    row = (await discover(dave))[0]!;
    expect(row.moderators.map((m) => m.id)).not.toContain(mods[0]);
    expect(row.moderators).toHaveLength(4); // the fourth moderator takes the place
    await db.query(`delete from public.user_blocks`);
    await db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [mods[1], dave]);
    expect((await discover(dave))[0]!.moderators.map((m) => m.id)).not.toContain(mods[1]);
  });

  it("counts how many are listening now and how many joined today, never naming them", async () => {
    const room = await createRoom(alice, { name: "Busy" });
    const fans: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const f = await signUp(`Fan ${i}`);
      await join(room, f);
      fans.push(f);
    }
    await db.query(`update public.room_events set created_at = now() - interval '30 hours' where room_id = $1 and subject_id = $2`, [room, fans[2]]);
    await beatIn(fans[0]!, room); // listening
    await beatIn(fans[1]!, room, 100); // too old
    await beatIn(fans[2]!, room, 0, false); // not playing
    const row = (await discover(dave))[0]!;
    expect(Number(row.listening_now)).toBe(1);
    expect(Number(row.joined_24h)).toBe(2);
    await beatIn(fans[0]!, room); // the same person twice is one person
    expect(Number((await discover(dave))[0]!.listening_now)).toBe(1);
    expect(JSON.stringify(row)).not.toContain(fans[0]!);
  });

  it("counts only joins, and a person who joins twice in a day once", async () => {
    const room = await createRoom(alice, { name: "Revolving door" });
    const fan = await signUp("Fan");
    const old = await signUp("Old timer");
    await joinedAgo(room, old, 30);
    await asUser(alice, () => db.query(`select public.set_member_role($1, $2, 'co_host')`, [room, old])); // a promotion today is not a join
    await join(room, fan);
    await db.query(`delete from public.room_members where room_id = $1 and user_id = $2`, [room, fan]); // leaves (not a join)
    await join(room, fan); // and joins again
    expect(Number((await discover(dave))[0]!.joined_24h)).toBe(1);
  });

  it("shows your friends who are in a room, and only those whose activity choice lets you see them", async () => {
    const room = await createRoom(dave, { name: "Hangout" });
    const friends: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      const f = await signUp(`Friend ${i}`);
      await befriend(alice, f);
      await join(room, f);
      friends.push(f);
    }
    await join(room, carol); // not a friend
    await privacy(carol, { profile: "everyone", activity: "everyone" }); // even someone anybody may see is not a FRIEND
    let here = (await discover(alice))[0]!.friends_here;
    expect(here.count).toBe(4);
    expect(here.people).toHaveLength(3);
    expect(new Set(here.people.map((p) => p.id)).size).toBe(3);
    expect(here.people.map((p) => p.id)).not.toContain(carol);
    expect(Object.keys(here.people[0]!).sort()).toEqual(["avatar_path", "display_name", "id", "username"]);
    await privacy(friends[0]!, { activity: "nobody" });
    here = (await discover(alice))[0]!.friends_here;
    expect(here.count).toBe(3);
    expect(here.people.map((p) => p.id)).not.toContain(friends[0]);
    await db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [alice, friends[1]]); // a block ends nothing but the visibility
    expect((await discover(alice))[0]!.friends_here.count).toBe(2);
    expect((await discover(carol))[0]!.friends_here).toEqual({ count: 0, people: [] }); // carol has no friends in there
    expect((await discover(dave))[0]!.friends_here.count).toBe(0); // the host is nobody's friend here, and never counts herself
    await befriend(dave, friends[2]!);
    expect((await discover(dave))[0]!.friends_here.count).toBe(1); // her own friend in her own room
  });
});

// ---------------------------------------------------------------- one room's community
describe("one room's community details", () => {
  const community = (viewer: string, room: string) =>
    asUser(viewer, async () => (await db.query<{ get_room_community: Record<string, unknown> | null }>(`select public.get_room_community($1)`, [room])).rows[0]!.get_room_community);

  it("describes a public room to anyone signed in", async () => {
    const room = await createRoom(alice, { tags: ["jazz", "chill"] });
    await join(room, bob, "co_host");
    const c = await community(carol, room);
    expect(c).toMatchObject({ tags: ["jazz", "chill"], listening_now: 0, joined_24h: 1, friends_here: { count: 0, people: [] } });
    expect((c!.moderators as { id: string }[]).map((m) => m.id)).toEqual([alice, bob]);
    expect(Object.keys(c!).sort()).toEqual(["friends_here", "joined_24h", "listening_now", "moderators", "tags"]);
  });

  it("says nothing about a private room to someone who is not in it, the same as for a room that does not exist", async () => {
    const room = await createRoom(alice, { source: "youtube", tags: ["secret"] });
    expect(await community(bob, room)).toBeNull();
    expect(await community(bob, "00000000-0000-4000-8000-00000000fff0")).toBeNull();
    await join(room, bob);
    expect(await community(bob, room)).toMatchObject({ tags: ["secret"] }); // a member may
  });

  it("says nothing about a closed room to someone who is not in it", async () => {
    const room = await createRoom(alice);
    await join(room, bob);
    await asUser(alice, () => db.query(`select public.close_room($1)`, [room]));
    expect(await community(carol, room)).toBeNull();
    expect(await community(bob, room)).not.toBeNull();
  });
});

// ---------------------------------------------------------------- reporting
describe("reporting a room", () => {
  const report = (user: string, room: string, reason = "spam", details: string | null = null) =>
    asUser(user, () => db.query(`select public.report_room($1, $2, $3)`, [room, reason, details]));
  const reports = async (room: string) => (await db.query<{ reporter_id: string; reason: string; details: string | null; status: string }>(`select reporter_id, reason, details, status from public.room_reports where room_id = $1 order by created_at`, [room])).rows;
  const listed = (user: string, room: string) => asUser(user, async () => (await db.query<{ list_room_reports: { open_count: number; items: { id: string; reason: string; details: string | null; status: string; created_at: string }[] } }>(`select public.list_room_reports($1)`, [room])).rows[0]!.list_room_reports);

  it("records a report with its reason and words", async () => {
    const room = await createRoom(alice);
    await report(bob, room, "harassment", "  Keeps targeting one member.  ");
    expect(await reports(room)).toEqual([{ reporter_id: bob, reason: "harassment", details: "Keeps targeting one member.", status: "open" }]);
    await report(carol, room, "other", "   ");
    expect((await reports(room))[1]).toMatchObject({ reporter_id: carol, details: null });
  });

  it("accepts only the listed reasons and short, plain words", async () => {
    const room = await createRoom(alice);
    for (const reason of ["spam", "inappropriate", "harassment", "hate", "illegal", "other"]) {
      const person = await signUp(`R ${reason}`);
      await report(person, room, reason);
    }
    for (const bad of ["boring", "", "SPAM", "spam;drop"]) expect(await asUser(bob, () => errorMessage(() => db.query(`select public.report_room($1, $2, null)`, [room, bad]))), bad).toContain("invalid_reason");
    expect(await asUser(bob, () => errorMessage(() => db.query(`select public.report_room($1, null, null)`, [room])))).toContain("invalid_reason");
    expect(await asUser(bob, () => errorMessage(() => db.query(`select public.report_room($1, 'spam', $2)`, [room, "x".repeat(501)])))).toContain("invalid_details");
    expect(await asUser(bob, () => errorMessage(() => db.query(`select public.report_room($1, 'spam', $2)`, [room, "bad\u0007text"])))).toContain("invalid_details");
    await report(bob, room, "spam", "x".repeat(500)); // the limit itself is fine
    await report(carol, room, "spam", "two\nlines");
    expect((await reports(room)).find((r) => r.reporter_id === carol)?.details).toBe("two\nlines");
  });

  it("allows one open report per person and room, and another person may report too", async () => {
    const room = await createRoom(alice);
    await report(bob, room);
    expect(await asUser(bob, () => errorMessage(() => db.query(`select public.report_room($1, 'hate', null)`, [room])))).toContain("already_reported");
    await report(carol, room);
    expect(await reports(room)).toHaveLength(2);
    await db.query(`update public.room_reports set status = 'dismissed' where reporter_id = $1`, [bob]);
    await report(bob, room, "hate"); // the old one is closed: a new one may be made
    expect(await reports(room)).toHaveLength(3);
  });

  it("cannot be made about your own room, a room that is not there, or one you may not see", async () => {
    const room = await createRoom(alice);
    expect(await asUser(alice, () => errorMessage(() => db.query(`select public.report_room($1, 'spam', null)`, [room])))).toContain("cannot_report_own_room");
    const msg = (r: string) => asUser(bob, () => errorMessage(() => db.query(`select public.report_room($1, 'spam', null)`, [r])));
    expect(await msg("00000000-0000-4000-8000-00000000fff0")).toContain("room_not_found");
    const priv = await createRoom(alice, { source: "youtube" });
    expect(await msg(priv)).toContain("room_not_found"); // looks the same as a room that does not exist
    const closed = await createRoom(carol);
    await asUser(carol, () => db.query(`select public.close_room($1)`, [closed]));
    expect(await msg(closed)).toContain("room_not_found");
    await join(priv, bob); // a member of a private room may report it
    await report(bob, priv);
    expect(await reports(priv)).toHaveLength(1);
    expect(await reports(closed)).toHaveLength(0);
  });

  it("is limited to 10 reports an hour", async () => {
    const reporter = await signUp("Busy reporter");
    for (let i = 0; i < 10; i += 1) {
      const host = await signUp(`Host ${i}`);
      await report(reporter, await createRoom(host, { name: `Room ${i}` }));
    }
    const host = await signUp("Host extra");
    const last = await createRoom(host, { name: "Last" });
    expect(await errorCode(() => report(reporter, last))).toBe("54000");
    expect(await errorCode(() => report(bob, last))).toBeNull(); // somebody else is not held back
  });

  it("lets the host and moderators read what was reported, never by whom", async () => {
    const room = await createRoom(alice);
    await join(room, bob, "co_host");
    await join(room, carol);
    await report(dave, room, "spam", "Posting links.");
    await report(carol, room, "other");
    for (const reader of [alice, bob]) {
      const seen = await listed(reader, room);
      expect(seen.open_count).toBe(2);
      expect(seen.items).toHaveLength(2);
      expect(seen.items.map((i) => i.reason).sort()).toEqual(["other", "spam"]);
      expect(Object.keys(seen.items[0]!).sort()).toEqual(["created_at", "details", "id", "reason", "status"]);
      expect(JSON.stringify(seen)).not.toContain(dave);
      expect(JSON.stringify(seen)).not.toContain(carol);
    }
    await db.query(`update public.room_reports set status = 'reviewed' where reason = 'other'`);
    const after = await listed(alice, room);
    expect(after.open_count).toBe(1);
    expect(after.items).toHaveLength(2);
  });

  it("limits how often a room's reports can be read", async () => {
    const room = await createRoom(alice);
    for (let i = 0; i < 60; i += 1) await listed(alice, room);
    expect(await asUser(alice, () => errorCode(() => db.query(`select public.list_room_reports($1)`, [room])))).toBe("54000");
  });

  it("keeps the reports from anyone else", async () => {
    const room = await createRoom(alice);
    await join(room, carol);
    await report(dave, room);
    for (const user of [carol, bob, dave]) expect(await asUser(user, () => errorMessage(() => db.query(`select public.list_room_reports($1)`, [room]))), "not a moderator").toContain("not_allowed");
    expect(await asUser(alice, () => errorMessage(() => db.query(`select public.list_room_reports('00000000-0000-4000-8000-00000000fff0')`)))).toContain("not_allowed");
  });

  it("goes away with the room and with the reporter, and shows the newest 50 at most", async () => {
    const room = await createRoom(alice);
    for (let i = 0; i < 52; i += 1) {
      const person = await signUp(`P ${i}`);
      await db.query(`insert into public.room_reports (room_id, reporter_id, reason, created_at) values ($1, $2, 'spam', now() - make_interval(secs => $3))`, [room, person, i]);
    }
    const seen = await listed(alice, room);
    expect(seen.open_count).toBe(52);
    expect(seen.items).toHaveLength(50);
    const times = seen.items.map((item) => Date.parse(item.created_at));
    expect([...times].sort((a, b) => b - a)).toEqual(times); // newest first
    const newest = Number((await db.query<{ ms: string }>(`select (extract(epoch from max(created_at)) * 1000)::bigint as ms from public.room_reports where room_id = $1`, [room])).rows[0]!.ms);
    expect(Math.abs(times[0]! - newest)).toBeLessThan(2); // the very newest report is in the list
    await report(bob, room);
    await db.query(`delete from auth.users where id = $1`, [bob]);
    expect((await reports(room)).some((r) => r.reporter_id === bob)).toBe(false);
    await db.query(`delete from public.rooms where id = $1`, [room]);
    expect((await db.query(`select 1 from public.room_reports`)).rows).toHaveLength(0);
  });
});

// ---------------------------------------------------------------- people you may like
describe("discovering people", () => {
  it("suggests nobody when there is no real reason", async () => {
    await open(bob);
    await open(carol);
    expect(await people(alice)).toEqual({ total: 0, items: [] });
  });

  it("suggests people who share a favourite genre or interest, ignoring case and showing at most three", async () => {
    await tagsOf(alice, ["Jazz", "Lo-Fi"], ["Rock", "indie", "folk"]);
    await open(bob);
    await tagsOf(bob, ["jazz", "FOLK"], ["rock", "metal"]);
    await open(carol);
    await tagsOf(carol, ["Classical"]);
    const result = await people(alice);
    expect(result.items.map((item) => item.id)).toEqual([bob]);
    expect(result.items[0]!.reasons.tags).toEqual(["FOLK", "jazz", "rock"]);
    expect(result.total).toBe(1);
    await tagsOf(bob, ["jazz", "folk", "rock", "indie"]);
    expect((await people(alice)).items[0]!.reasons.tags).toHaveLength(3);
  });

  it("suggests people with friends in common, with their names, and orders by the strength of the reasons", async () => {
    const mutuals: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      const m = await signUp(`Mutual ${i}`);
      await befriend(alice, m);
      mutuals.push(m);
    }
    await open(bob);
    await open(carol);
    await open(dave);
    for (const m of mutuals) await befriend(bob, m); // 4 in common
    await befriend(carol, mutuals[0]!); // 1 in common
    await tagsOf(alice, ["jazz"]);
    await tagsOf(dave, ["jazz"]); // only a shared genre: 2 points
    const result = await people(alice);
    expect(result.items.map((item) => item.id)).toEqual([bob, carol, dave]);
    expect(result.items.map((item) => item.score)).toEqual([12, 3, 2]);
    expect(result.items[0]!.reasons.mutual.count).toBe(4);
    expect(result.items[0]!.reasons.mutual.people).toHaveLength(3);
    expect(result.items[1]!.reasons.mutual.people.map((p) => p.id)).toEqual([mutuals[0]]);
    expect(result.items[2]!.reasons.mutual).toEqual({ count: 0, people: [] });
  });

  it("caps each reason's weight so one strong reason cannot swamp the rest", async () => {
    const mutuals: string[] = [];
    for (let i = 0; i < 7; i += 1) {
      const m = await signUp(`M ${i}`);
      await befriend(alice, m);
      await befriend(bob, m);
      mutuals.push(m);
    }
    await open(bob);
    await tagsOf(alice, ["a1", "b2", "c3", "d4", "e5", "f6"]);
    await tagsOf(bob, ["a1", "b2", "c3", "d4", "e5", "f6"]);
    const room = await createRoom(carol);
    await join(room, alice);
    await join(room, bob);
    await db.query(`insert into public.user_follows (follower_id, followee_id) values ($1, $2)`, [bob, alice]);
    for (let i = 0; i < 5; i += 1) {
      const artist = `A${String(i).padStart(21, "0")}`;
      await db.query(`insert into public.user_followed_artists (user_id, provider, provider_artist_id) values ($1, 'spotify', $3), ($2, 'spotify', $3)`, [alice, bob, artist]);
    }
    await privacy(bob, { artists: "everyone" });
    const item = (await people(alice)).items[0]!;
    // 5 mutual (cap) x 3 + 4 tags (cap) x 2 + shared room 2 + 3 artists (cap) + follows you 1
    expect(item.score).toBe(15 + 8 + 2 + 3 + 1);
    expect(item.reasons.mutual.count).toBe(7);
    expect(item.reasons.tags).toHaveLength(3);
    expect(item.reasons.artists).toBe(5);
  });

  it("shows a room you are both in, by name, even a private one, but never a closed one", async () => {
    await open(bob);
    const pub = await createRoom(carol, { name: "Open Room" });
    const priv = await createRoom(carol, { source: "youtube", name: "Secret Room" });
    const closed = await createRoom(carol, { name: "Closed Room" });
    for (const room of [pub, priv, closed]) {
      await join(room, alice);
      await join(room, bob);
    }
    await asUser(carol, () => db.query(`select public.close_room($1)`, [closed]));
    const item = (await people(alice)).items.find((i) => i.id === bob)!;
    expect(item.reasons.rooms.sort()).toEqual(["Open Room", "Secret Room"]);
    expect(item.score).toBe(2);
    const third = await createRoom(carol, { name: "Third Room" });
    await join(third, alice);
    await join(third, bob);
    expect((await people(alice)).items.find((i) => i.id === bob)!.reasons.rooms).toHaveLength(2); // never more than two names
    // a room only the OTHER person is in is never shown
    const solo = await createRoom(carol, { source: "youtube", name: "Not Yours" });
    await join(solo, bob);
    expect((await people(alice)).items.find((i) => i.id === bob)!.reasons.rooms).not.toContain("Not Yours");
  });

  it("counts shared favourite artists only when their owner lets you see their artists", async () => {
    await open(bob);
    const artist = "1".repeat(22);
    await db.query(`insert into public.user_followed_artists (user_id, provider, provider_artist_id) values ($1, 'spotify', $3), ($2, 'spotify', $3)`, [alice, bob, artist]);
    expect(await ids(alice)).toEqual([]); // bob's artists are friends-only by default: no reason to show
    await privacy(bob, { artists: "nobody" });
    expect(await ids(alice)).toEqual([]);
    await privacy(bob, { artists: "everyone" });
    const item = (await people(alice)).items[0]!;
    expect(item).toMatchObject({ id: bob, score: 1 });
    expect(item.reasons.artists).toBe(1);
    expect(JSON.stringify(item)).not.toContain(artist); // a count, never the artist
  });

  it("mentions that someone follows you", async () => {
    await open(bob);
    await db.query(`insert into public.user_follows (follower_id, followee_id) values ($1, $2)`, [bob, alice]);
    await privacy(alice, { profile: "everyone" });
    const item = (await people(alice)).items[0]!;
    expect(item.reasons.follows_you).toBe(true);
    expect(item.score).toBe(1);
  });

  it("only suggests people who chose to be discoverable", async () => {
    for (const person of [bob, carol, dave]) {
      await db.query(`insert into public.user_follows (follower_id, followee_id) values ($1, $2) on conflict do nothing`, [person, alice]);
      await tagsOf(person, ["jazz"]);
    }
    await tagsOf(alice, ["jazz"]);
    await privacy(bob, { profile: "friends" });
    await privacy(carol, { profile: "private" });
    expect(await ids(alice)).toEqual([]); // default (friends-only) and "only me" are never suggested to a stranger
    await privacy(carol, { profile: "everyone" });
    expect(await ids(alice)).toEqual([carol]);
    await privacy(carol, { profile: "friends" });
    expect(await ids(alice)).toEqual([]);
  });

  it("never suggests yourself, friends or people you already follow, and leaves out the blocked in both directions", async () => {
    for (const person of [alice, bob, carol, dave]) {
      await open(person);
      await tagsOf(person, ["jazz"]);
    }
    expect(new Set(await ids(alice))).toEqual(new Set([bob, carol, dave]));
    await befriend(alice, bob);
    await db.query(`insert into public.user_follows (follower_id, followee_id) values ($1, $2)`, [alice, carol]);
    expect(await ids(alice)).toEqual([dave]);
    await db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [alice, dave]);
    expect(await ids(alice)).toEqual([]);
    await db.query(`delete from public.user_blocks`);
    await db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [dave, alice]);
    expect(await ids(alice)).toEqual([]);
    expect(await ids(dave)).not.toContain(alice);
  });

  it("describes a person with what the database knows, and nothing private", async () => {
    await open(bob);
    await tagsOf(bob, ["jazz"]);
    await tagsOf(alice, ["jazz"]);
    await db.query(`update public.profiles set bio = $2 where id = $1`, [bob, "b".repeat(160)]);
    const item = (await people(alice)).items[0]!;
    expect(Object.keys(item).sort()).toEqual(["avatar_path", "bio", "can_follow", "display_name", "following", "id", "reasons", "relationship", "score", "username"]);
    expect(Object.keys(item.reasons).sort()).toEqual(["artists", "follows_you", "mutual", "rooms", "tags"]);
    expect(item.bio).toHaveLength(120);
    expect(item).toMatchObject({ relationship: "none", following: false, can_follow: true });
    expect(JSON.stringify(item)).not.toMatch(/@example\.com/);
  });

  it("pages suggestions with a total, and clamps odd paging values", async () => {
    await tagsOf(alice, ["jazz"]);
    for (let i = 0; i < 5; i += 1) {
      const person = await signUp(`Fan ${i}`);
      await open(person);
      await tagsOf(person, ["jazz"]);
    }
    const first = await people(alice, null, null, 2, 0);
    expect(first.total).toBe(5);
    expect(first.items).toHaveLength(2);
    const second = await people(alice, null, null, 2, 2);
    const third = await people(alice, null, null, 2, 4);
    expect(third.items).toHaveLength(1);
    expect(new Set([...first.items, ...second.items, ...third.items].map((i) => i.id)).size).toBe(5);
    expect((await people(alice, null, null, 0, 0)).items).toHaveLength(1);
    expect((await people(alice, null, null, 500, 0)).items).toHaveLength(5);
    expect((await people(alice, null, null, 2, -4)).items).toHaveLength(2);
    expect((await people(alice, null, null, 2, 99999)).items).toHaveLength(0);
    const nulls = await asUser(alice, async () => (await db.query<{ discover_people: People }>(`select public.discover_people(null, null, null, null)`)).rows[0]!.discover_people);
    expect(nulls.items).toHaveLength(5);
  });

  it("never returns more than 24 people to a page", async () => {
    await tagsOf(alice, ["jazz"]);
    for (let i = 0; i < 26; i += 1) {
      const person = await signUp(`Fan ${i}`);
      await open(person);
      await tagsOf(person, ["jazz"]);
    }
    const all = await people(alice, null, null, 1000, 0);
    expect(all.items).toHaveLength(24);
    expect(all.total).toBe(26);
  });

  it("searches by name or username among discoverable people and your own friends, with the relationship", async () => {
    await open(bob);
    await open(carol);
    await privacy(dave, { profile: "friends" });
    const stranger = await signUp("Zed Hidden");
    await privacy(stranger, { profile: "private" });
    await befriend(alice, dave);
    await db.query(`insert into public.friendships (requester_id, addressee_id, status) values ($1, $2, 'pending')`, [alice, carol]);
    await db.query(`insert into public.friendships (requester_id, addressee_id, status) values ($1, $2, 'pending')`, [bob, alice]);
    await db.query(`insert into public.user_follows (follower_id, followee_id) values ($1, $2)`, [alice, bob]);
    const person = await asUser(alice, async () => (await db.query<{ discover_people: People }>(`select public.discover_people('person', null, 12, 0)`)).rows[0]!.discover_people);
    const byId = Object.fromEntries(person.items.map((item) => [item.id, item]));
    expect(Object.keys(byId).sort()).toEqual([bob, carol, dave].sort()); // not the hidden stranger, not herself
    expect(byId[dave]).toMatchObject({ relationship: "friend", can_follow: false }); // a friend with a friends-only profile is found
    expect(byId[carol]).toMatchObject({ relationship: "pending_out", following: false, can_follow: true });
    expect(byId[bob]).toMatchObject({ relationship: "pending_in", following: true });
    expect((await ids(stranger, "person")).length).toBeGreaterThan(0); // a different viewer
    expect(await ids(alice, "zed")).toEqual([]);
    expect(await ids(alice, "no-such-user")).toEqual([]);
  });

  it("treats % and _ in a search as plain characters and refuses nothing for odd text", async () => {
    await open(bob);
    await db.query(`update public.profiles set display_name = '100% Real_Name' where id = $1`, [bob]);
    expect(await ids(alice, "%")).toEqual([bob]);
    expect(await ids(alice, "_")).toEqual([bob]);
    expect(await ids(alice, "100% real")).toEqual([bob]);
    expect(await ids(alice, "\\")).toEqual([]);
    expect(await ids(alice, "' or true --")).toEqual([]);
    expect(await ids(alice, "   ")).toEqual([]); // blank means suggestions, and there is no reason here
    expect(await ids(alice, "x".repeat(500))).toEqual([]);
    expect(await ids(alice, "bob\u0007")).toEqual([bob]); // control characters are turned into spaces
  });

  it("searches by genre, exactly, ignoring case", async () => {
    await open(bob);
    await open(carol);
    await tagsOf(bob, ["Synthwave"], ["night drives"]);
    await tagsOf(carol, ["jazz"]);
    expect(await ids(alice, null, "synthwave")).toEqual([bob]);
    expect(await ids(alice, null, "  SYNTHWAVE ")).toEqual([bob]);
    expect(await ids(alice, null, "night drives")).toEqual([bob]); // an interest counts too
    expect(await ids(alice, null, "synth")).toEqual([]);
    expect(await ids(alice, "carol", "synthwave")).toEqual([]);
    expect(await ids(alice, "bob", "synthwave")).toEqual([bob]);
  });

  it("shows a friend in a search with the reasons that exist, and nobody blocked", async () => {
    await open(bob);
    await tagsOf(alice, ["jazz"]);
    await tagsOf(bob, ["jazz"]);
    await befriend(alice, bob);
    const item = (await people(alice, "bob")).items[0]!;
    expect(item).toMatchObject({ id: bob, relationship: "friend" });
    expect(item.reasons.tags).toEqual(["jazz"]);
    await db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [bob, alice]);
    expect(await ids(alice, "bob")).toEqual([]);
  });

  it("is limited in how often it can be asked", async () => {
    for (let i = 0; i < 60; i += 1) await people(alice);
    expect(await errorCode(() => people(alice))).toBe("54000");
    expect((await people(bob)).total).toBe(0);
  });

  it("never needs the browser to say who anyone is: only the signed-in person's own view is used", async () => {
    await open(bob);
    await tagsOf(alice, ["jazz"]);
    await tagsOf(bob, ["jazz"]);
    expect(await ids(alice)).toEqual([bob]);
    expect(await ids(bob)).toEqual([]); // alice's profile is friends-only: bob is not shown her
  });
});
