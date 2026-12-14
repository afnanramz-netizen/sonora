/**
 * Tests the REAL social-foundations migration (migration 13) in an embedded
 * Postgres, on top of every earlier migration. Proves: nobody can touch the new
 * tables or helper functions from a browser; privacy defaults are private;
 * every profile is read through one visibility check that honours the owner's
 * settings, friendship and blocks (both directions); follow, unfollow and block
 * rules and limits; the cover picture can only live in its owner's folder; and
 * that the replaced send_friend_request still behaves exactly as before for
 * everyone who is not blocked.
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
];

let alice: string;
let bob: string;
let carol: string;
let dave: string;

beforeAll(async () => {
  db = await createDb(STACK());
});
beforeEach(async () => {
  alice = await signUp("Alice Person");
  bob = await signUp("Bob Person");
  carol = await signUp("Carol Person");
  dave = await signUp("Dave Person");
});
afterAll(async () => {
  await db.close();
});

// ---------------------------------------------------------------- helpers
type Profile = {
  limited: boolean;
  id: string;
  username: string;
  display_name: string;
  avatar_path: string | null;
  cover_path?: string | null;
  bio?: string | null;
  favorite_genres?: string[];
  listening_interests?: string[];
  relationship: "self" | "friend" | "pending_out" | "pending_in" | "none";
  friendship_id: string | null;
  following?: boolean;
  followed_by?: boolean;
  can_follow?: boolean;
  counts?: { friends: number; followers: number; following: number };
  mutual?: { count: number; people: { id: string; username: string; display_name: string }[] };
  artists?: string[] | null;
  recent?: { provider: string; id: string; played_at: string }[] | null;
  privacy?: { profile_visibility: string; artists_visibility: string; history_visibility: string } | null;
};

async function profileOf(viewer: string, target: string): Promise<Profile | null> {
  const username = await usernameOf(target);
  return asUser(viewer, async () => (await db.query<{ get_profile: Profile | null }>(`select public.get_profile($1)`, [username])).rows[0]!.get_profile);
}

const setPrivacy = (user: string, profile: string, artists: string, history: string) =>
  asUser(user, async () => (await db.query<{ set_my_privacy: Record<string, string> }>(`select public.set_my_privacy($1, $2, $3)`, [profile, artists, history])).rows[0]!.set_my_privacy);

const myPrivacy = (user: string) => asUser(user, async () => (await db.query<{ get_my_privacy: Record<string, string> }>(`select public.get_my_privacy()`)).rows[0]!.get_my_privacy);

const follow = (user: string, target: string) => asUser(user, () => db.query(`select public.follow_user($1)`, [target]));
const unfollow = (user: string, target: string) => asUser(user, () => db.query(`select public.unfollow_user($1)`, [target]));
const block = (user: string, target: string) => asUser(user, () => db.query(`select public.block_user($1)`, [target]));
const unblock = (user: string, target: string) => asUser(user, () => db.query(`select public.unblock_user($1)`, [target]));

async function requestFriend(from: string, to: string): Promise<string> {
  const username = await usernameOf(to);
  return asUser(from, async () => (await db.query<{ send_friend_request: string }>(`select public.send_friend_request($1)`, [username])).rows[0]!.send_friend_request);
}

async function befriend(a: string, b: string): Promise<void> {
  await requestFriend(a, b);
  await db.query(
    `update public.friendships set status = 'accepted', responded_at = now()
      where least(requester_id, addressee_id) = least($1::uuid, $2::uuid) and greatest(requester_id, addressee_id) = greatest($1::uuid, $2::uuid)`,
    [a, b],
  );
}

const requestError = (from: string, username: string) =>
  asUser(from, () => errorMessage(() => db.query(`select public.send_friend_request($1)`, [username])));

const friendshipRows = async (a: string, b: string) =>
  (await db.query(`select 1 from public.friendships where least(requester_id, addressee_id) = least($1::uuid, $2::uuid) and greatest(requester_id, addressee_id) = greatest($1::uuid, $2::uuid)`, [a, b])).rows.length;

const followRows = async (a: string, b: string) =>
  (await db.query(`select 1 from public.user_follows where (follower_id = $1 and followee_id = $2) or (follower_id = $2 and followee_id = $1)`, [a, b])).rows.length;

const makePublic = (user: string) => setPrivacy(user, "everyone", "friends", "nobody");

const ARTIST = "4Z8W4fKeB5YxbusRsdQVPb";
const ARTIST_2 = "0TnOYISbd1XYRBk9myaseg";

async function followArtist(user: string, id: string) {
  await db.query(`insert into public.user_followed_artists (user_id, provider, provider_artist_id) values ($1, 'spotify', $2)`, [user, id]);
}
async function play(user: string, id: string) {
  await db.query(`insert into public.user_recently_played (user_id, provider, provider_track_id) values ($1, 'youtube', $2)`, [user, id]);
}

// ---------------------------------------------------------------- setup and locking
describe("the migration", () => {
  it("is safe to run twice and changes nothing the second time", async () => {
    await makePublic(alice);
    await block(alice, bob);
    await db.exec(MIGRATIONS.socialFoundations);
    expect((await myPrivacy(alice)).profile_visibility).toBe("everyone");
    expect((await db.query(`select 1 from public.user_blocks where blocker_id = $1 and blocked_id = $2`, [alice, bob])).rows).toHaveLength(1);
  });

  it("keeps the three new tables away from browsers entirely", async () => {
    for (const table of ["user_privacy", "user_blocks", "user_follows"]) {
      const rls = await db.query<{ relrowsecurity: boolean }>(`select relrowsecurity from pg_class where oid = ('public.' || $1)::regclass`, [table]);
      expect(rls.rows[0]?.relrowsecurity, table).toBe(true);
      expect(await asUser(alice, () => errorCode(() => db.query(`select * from public.${table}`))), table).toBe("42501");
      expect(await asAnon(() => errorCode(() => db.query(`select * from public.${table}`))), table).toBe("42501");
      expect(await asUser(alice, () => errorCode(() => db.query(`delete from public.${table}`))), `${table} delete`).toBe("42501");
    }
    expect(await asUser(alice, () => errorCode(() => db.query(`insert into public.user_follows (follower_id, followee_id) values ($1, $2)`, [alice, bob])))).toBe("42501");
    expect(await asUser(alice, () => errorCode(() => db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [alice, bob])))).toBe("42501");
    expect(await asUser(alice, () => errorCode(() => db.query(`insert into public.user_privacy (user_id, profile_visibility) values ($1, 'everyone')`, [alice])))).toBe("42501");
  });

  it("lets signed-in people call only the app functions, and nobody call the helpers", async () => {
    const app = [
      "get_profile(text)",
      "get_my_privacy()",
      "set_my_privacy(text, text, text)",
      "follow_user(uuid)",
      "unfollow_user(uuid)",
      "list_my_follows(text)",
      "block_user(uuid)",
      "unblock_user(uuid)",
      "list_blocks()",
      "send_friend_request(text)",
    ];
    for (const fn of app) {
      const row = (await db.query<{ a: boolean; n: boolean }>(`select has_function_privilege('authenticated', 'public.${fn}', 'execute') as a, has_function_privilege('anon', 'public.${fn}', 'execute') as n`)).rows[0]!;
      expect(row.a, `${fn} authenticated`).toBe(true);
      expect(row.n, `${fn} anon`).toBe(false);
    }
    for (const fn of ["is_blocked_between(uuid, uuid)", "effective_privacy(uuid)", "friend_ids(uuid)", "rule_allows(text, uuid, uuid)"]) {
      const row = (await db.query<{ a: boolean; n: boolean }>(`select has_function_privilege('authenticated', 'public.${fn}', 'execute') as a, has_function_privilege('anon', 'public.${fn}', 'execute') as n`)).rows[0]!;
      expect(row.a, `${fn} authenticated`).toBe(false);
      expect(row.n, `${fn} anon`).toBe(false);
    }
  });

  it("refuses every app function to someone who is not signed in", async () => {
    for (const sql of [`select public.get_profile('x')`, `select public.get_my_privacy()`, `select public.list_blocks()`]) {
      expect(await asAnon(() => errorCode(() => db.query(sql))), sql).toBe("42501");
    }
    // A signed-in role with no user id (an expired login) is refused by the function itself.
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '', false);`);
    try {
      expect(await errorMessage(() => db.query(`select public.get_profile('x')`))).toContain("not_signed_in");
      expect(await errorMessage(() => db.query(`select public.follow_user('${alice}')`))).toContain("not_signed_in");
      expect(await errorMessage(() => db.query(`select public.block_user('${alice}')`))).toContain("not_signed_in");
      expect(await errorMessage(() => db.query(`select public.set_my_privacy('everyone','everyone','everyone')`))).toContain("not_signed_in");
    } finally {
      await db.exec(`reset role;`);
    }
  });
});

// ---------------------------------------------------------------- privacy settings
describe("privacy settings", () => {
  it("start private for everyone who never chose", async () => {
    expect(await myPrivacy(alice)).toEqual({ profile_visibility: "friends", artists_visibility: "friends", history_visibility: "nobody" });
  });

  it("are saved, read back and replaced as a whole", async () => {
    expect(await setPrivacy(alice, "everyone", "everyone", "friends")).toEqual({ profile_visibility: "everyone", artists_visibility: "everyone", history_visibility: "friends" });
    expect(await myPrivacy(alice)).toEqual({ profile_visibility: "everyone", artists_visibility: "everyone", history_visibility: "friends" });
    await setPrivacy(alice, "private", "nobody", "nobody");
    expect(await myPrivacy(alice)).toEqual({ profile_visibility: "private", artists_visibility: "nobody", history_visibility: "nobody" });
    expect(await myPrivacy(bob)).toEqual({ profile_visibility: "friends", artists_visibility: "friends", history_visibility: "nobody" });
  });

  it("refuse any value that is not on the list, and writes nothing", async () => {
    for (const args of [
      ["public", "friends", "nobody"],
      ["everyone", "private", "nobody"],
      ["everyone", "friends", "private"],
      ["", "friends", "nobody"],
      [null, "friends", "nobody"],
      ["everyone", null, "nobody"],
      ["everyone", "friends", null],
    ]) {
      expect(await asUser(alice, () => errorMessage(() => db.query(`select public.set_my_privacy($1, $2, $3)`, args))), JSON.stringify(args)).toContain("invalid_privacy");
    }
    expect((await db.query(`select 1 from public.user_privacy where user_id = $1`, [alice])).rows).toHaveLength(0);
  });

  it("start private even if a row is ever written without saying so", async () => {
    await db.query(`insert into public.user_privacy (user_id) values ($1)`, [alice]);
    const row = (await db.query<{ profile_visibility: string; artists_visibility: string; history_visibility: string }>(`select profile_visibility, artists_visibility, history_visibility from public.user_privacy where user_id = $1`, [alice])).rows[0];
    expect(row).toEqual({ profile_visibility: "friends", artists_visibility: "friends", history_visibility: "nobody" });
  });

  it("have a table-level check as well, even for the owner of the database", async () => {
    expect(await errorCode(() => db.query(`insert into public.user_privacy (user_id, profile_visibility) values ($1, 'open')`, [alice]))).toBe("23514");
    expect(await errorCode(() => db.query(`insert into public.user_privacy (user_id, history_visibility) values ($1, 'private')`, [alice]))).toBe("23514");
  });

  it("allow 30 changes an hour per person", async () => {
    for (let i = 0; i < 30; i += 1) await setPrivacy(carol, i % 2 ? "friends" : "everyone", "friends", "nobody");
    expect(await asUser(carol, () => errorCode(() => db.query(`select public.set_my_privacy('friends','friends','nobody')`)))).toBe("54000");
    await setPrivacy(dave, "everyone", "friends", "nobody");
  });

  it("move away from Everyone: remove followers who are not friends, keep friends who follow", async () => {
    await makePublic(alice);
    await befriend(alice, bob);
    await follow(bob, alice);
    await follow(carol, alice);
    expect(await followRows(alice, bob)).toBe(1);
    expect(await followRows(alice, carol)).toBe(1);
    await setPrivacy(alice, "friends", "friends", "nobody");
    expect(await followRows(alice, bob)).toBe(1);
    expect(await followRows(alice, carol)).toBe(0);
    // Switching between two non-public settings, or staying public, removes nobody more.
    await makePublic(alice);
    await follow(carol, alice);
    await makePublic(alice);
    expect(await followRows(alice, carol)).toBe(1);
  });

  it("do not remove the people YOU follow when you go private", async () => {
    await makePublic(bob);
    await follow(alice, bob);
    await setPrivacy(alice, "private", "nobody", "nobody");
    expect(await followRows(alice, bob)).toBe(1);
  });
});

// ---------------------------------------------------------------- reading profiles
describe("reading a profile", () => {
  it("says nothing for a username that does not exist", async () => {
    const result = await asUser(alice, async () => (await db.query<{ get_profile: unknown }>(`select public.get_profile('nobody_has_this')`)).rows[0]!.get_profile);
    expect(result).toBeNull();
  });

  it("finds a username in any capitals or with spaces around it", async () => {
    const name = await usernameOf(bob);
    const result = await asUser(alice, async () => (await db.query<{ get_profile: Profile | null }>(`select public.get_profile($1)`, [`  ${name.toUpperCase()} `])).rows[0]!.get_profile);
    expect(result?.id).toBe(bob);
    expect(await asUser(alice, async () => (await db.query<{ get_profile: unknown }>(`select public.get_profile(null)`)).rows[0]!.get_profile)).toBeNull();
  });

  it("gives you everything about yourself, with your own settings, however private", async () => {
    await setPrivacy(alice, "private", "nobody", "nobody");
    await followArtist(alice, ARTIST);
    await play(alice, "dQw4w9WgXcQ");
    const me = await profileOf(alice, alice);
    expect(me).toMatchObject({
      limited: false,
      id: alice,
      relationship: "self",
      following: false,
      followed_by: false,
      can_follow: false,
      privacy: { profile_visibility: "private", artists_visibility: "nobody", history_visibility: "nobody" },
      mutual: { count: 0, people: [] },
      artists: [ARTIST],
    });
    expect(me?.recent).toHaveLength(1);
  });

  it("shows a stranger only a name and picture when the profile is for friends (the default)", async () => {
    await db.query(`update public.profiles set bio = 'secret bio', cover_path = null, favorite_genres = '{jazz}' where id = $1`, [alice]);
    const seen = await profileOf(bob, alice);
    expect(seen).toEqual({
      limited: true,
      id: alice,
      username: await usernameOf(alice),
      display_name: "Alice Person",
      avatar_path: null,
      relationship: "none",
      friendship_id: null,
    });
    expect(JSON.stringify(seen)).not.toContain("secret");
  });

  it("shows a friend the whole profile of a friends-only profile", async () => {
    await db.query(`update public.profiles set bio = 'hello there', favorite_genres = '{jazz,soul}' where id = $1`, [alice]);
    await befriend(alice, bob);
    const seen = await profileOf(bob, alice);
    expect(seen).toMatchObject({ limited: false, bio: "hello there", favorite_genres: ["jazz", "soul"], relationship: "friend", can_follow: false });
    expect(seen?.friendship_id).toBeTruthy();
    expect(seen?.privacy).toBeNull();
  });

  it("shows a friend only the limited card of a private profile, but the owner everything", async () => {
    await setPrivacy(alice, "private", "friends", "friends");
    await befriend(alice, bob);
    expect((await profileOf(bob, alice))?.limited).toBe(true);
    expect((await profileOf(alice, alice))?.limited).toBe(false);
  });

  it("shows anyone a public profile, and lets them follow it", async () => {
    await db.query(`update public.profiles set bio = 'open book' where id = $1`, [alice]);
    await makePublic(alice);
    const seen = await profileOf(carol, alice);
    expect(seen).toMatchObject({ limited: false, bio: "open book", relationship: "none", can_follow: true, following: false, followed_by: false });
  });

  it("tells the truth about requests: sent by me, sent to me, or accepted", async () => {
    await makePublic(alice);
    await makePublic(bob);
    await requestFriend(carol, alice);
    const outgoing = await profileOf(carol, alice);
    expect(outgoing?.relationship).toBe("pending_out");
    expect(outgoing?.friendship_id).toBeTruthy();
    const incoming = await profileOf(alice, carol);
    expect(incoming?.relationship).toBe("pending_in");
    expect(incoming?.friendship_id).toBe(outgoing?.friendship_id);
    // a limited card still carries the request, so the person can answer or take it back
    await setPrivacy(alice, "friends", "friends", "nobody");
    const limited = await profileOf(carol, alice);
    expect(limited).toMatchObject({ limited: true, relationship: "pending_out" });
    expect(limited?.friendship_id).toBe(outgoing?.friendship_id);
  });

  it("applies the favorite-artists rule on its own, never wider than the profile", async () => {
    await followArtist(alice, ARTIST);
    await followArtist(alice, ARTIST_2);
    await befriend(alice, bob);
    const cases: [string, string, string | null, string | null][] = [
      // profile, artists rule, what a friend (bob) sees, what a stranger (carol) sees
      ["everyone", "everyone", "list", "list"],
      ["everyone", "friends", "list", "hidden"],
      ["everyone", "nobody", "hidden", "hidden"],
      ["friends", "everyone", "list", "limited"],
      ["friends", "friends", "list", "limited"],
      ["friends", "nobody", "hidden", "limited"],
      ["private", "everyone", "limited", "limited"],
    ];
    for (const [profile, artists, friendSees, strangerSees] of cases) {
      await setPrivacy(alice, profile, artists, "nobody");
      for (const [viewer, expected] of [[bob, friendSees], [carol, strangerSees]] as const) {
        const seen = await profileOf(viewer, alice);
        const label = `${profile}/${artists} for ${viewer === bob ? "friend" : "stranger"}`;
        if (expected === "limited") expect(seen?.limited, label).toBe(true);
        else if (expected === "hidden") expect(seen?.artists, label).toBeNull();
        else expect([...(seen?.artists ?? [])].sort(), label).toEqual([ARTIST, ARTIST_2].sort());
      }
    }
  });

  it("shows at most the twelve newest favorite artists", async () => {
    await setPrivacy(alice, "everyone", "everyone", "nobody");
    for (let i = 0; i < 14; i += 1) {
      await db.query(`insert into public.user_followed_artists (user_id, provider, provider_artist_id, created_at) values ($1, 'spotify', $2, now() - make_interval(mins => $3))`, [alice, `${"A".repeat(20)}${String(i).padStart(2, "0")}`, i]);
    }
    const seen = await profileOf(carol, alice);
    expect(seen?.artists).toHaveLength(12);
    expect(seen?.artists?.[0]).toBe(`${"A".repeat(20)}00`);
    expect(seen?.artists?.[11]).toBe(`${"A".repeat(20)}11`);
  });

  it("applies the recent-plays rule the same way, and keeps the newest ten", async () => {
    for (let i = 0; i < 12; i += 1) {
      await db.query(`insert into public.user_recently_played (user_id, provider, provider_track_id, played_at) values ($1, 'youtube', $2, now() - make_interval(mins => $3))`, [alice, `AAAAAAAAA${String(i).padStart(2, "0")}`, i]);
    }
    await befriend(alice, bob);
    await setPrivacy(alice, "everyone", "friends", "friends");
    const friend = await profileOf(bob, alice);
    expect(friend?.recent).toHaveLength(10);
    expect(friend?.recent?.[0]?.id).toBe("AAAAAAAAA00");
    expect(friend?.recent?.[9]?.id).toBe("AAAAAAAAA09");
    expect((await profileOf(carol, alice))?.recent).toBeNull();
    await setPrivacy(alice, "everyone", "friends", "everyone");
    expect((await profileOf(carol, alice))?.recent).toHaveLength(10);
    await setPrivacy(alice, "everyone", "friends", "nobody");
    expect((await profileOf(bob, alice))?.recent).toBeNull();
    expect((await profileOf(alice, alice))?.recent).toHaveLength(10);
  });

  it("returns an empty list, not nothing, when the person shares the part but has none", async () => {
    await setPrivacy(alice, "everyone", "everyone", "everyone");
    const seen = await profileOf(carol, alice);
    expect(seen?.artists).toEqual([]);
    expect(seen?.recent).toEqual([]);
  });

  it("counts friends, followers and following truthfully", async () => {
    await makePublic(alice);
    await makePublic(bob);
    await befriend(alice, bob);
    await befriend(alice, carol);
    await follow(dave, alice);
    await follow(carol, alice);
    await follow(alice, bob);
    expect((await profileOf(dave, alice))?.counts).toEqual({ friends: 2, followers: 2, following: 1 });
    expect((await profileOf(dave, bob))?.counts).toEqual({ friends: 1, followers: 1, following: 0 });
  });

  it("shows how you and the owner are connected: following and followed by", async () => {
    await makePublic(alice);
    await makePublic(bob);
    await follow(bob, alice);
    expect(await profileOf(bob, alice)).toMatchObject({ following: true, followed_by: false });
    expect(await profileOf(alice, bob)).toMatchObject({ following: false, followed_by: true });
    await follow(alice, bob);
    expect(await profileOf(alice, bob)).toMatchObject({ following: true, followed_by: true });
  });

  it("lists mutual friends (at most six, newest names first by name) and counts them all", async () => {
    await makePublic(dave);
    const extras: string[] = [];
    for (let i = 0; i < 8; i += 1) extras.push(await signUp(`Friend ${String.fromCharCode(65 + i)}`));
    for (const extra of extras) {
      await befriend(alice, extra);
      await befriend(dave, extra);
    }
    const onlyAlice = await signUp("Only Alice");
    await befriend(alice, onlyAlice);
    const seen = await profileOf(alice, dave);
    expect(seen?.mutual?.count).toBe(8);
    expect(seen?.mutual?.people.map((p) => p.display_name)).toEqual(["Friend A", "Friend B", "Friend C", "Friend D", "Friend E", "Friend F"]);
    // Others cannot see who your mutual friends are unless they are in common with them too.
    expect((await profileOf(carol, dave))?.mutual?.count).toBe(0);
  });
});

// ---------------------------------------------------------------- blocking
describe("blocking", () => {
  it("removes the friendship, a waiting request, and follows in both directions", async () => {
    await makePublic(alice);
    await makePublic(bob);
    await befriend(alice, bob);
    await follow(alice, bob);
    await follow(bob, alice);
    await block(alice, bob);
    expect(await friendshipRows(alice, bob)).toBe(0);
    expect(await followRows(alice, bob)).toBe(0);

    await makePublic(carol);
    await requestFriend(dave, carol);
    await block(carol, dave);
    expect(await friendshipRows(carol, dave)).toBe(0);
  });

  it("makes the two people invisible to each other, in both directions", async () => {
    await makePublic(alice);
    await makePublic(bob);
    await block(alice, bob);
    expect(await profileOf(alice, bob)).toBeNull();
    expect(await profileOf(bob, alice)).toBeNull();
    // everyone else still sees both
    expect((await profileOf(carol, alice))?.limited).toBe(false);
    expect((await profileOf(carol, bob))?.limited).toBe(false);
  });

  it("answers a blocked friend request exactly like an unknown username", async () => {
    await block(alice, bob);
    const unknown = await requestError(bob, "nobody_has_this_name");
    const toBlocker = await requestError(bob, await usernameOf(alice));
    const toBlocked = await requestError(alice, await usernameOf(bob));
    expect(unknown).toContain("user_not_found");
    expect(toBlocker).toBe(unknown);
    expect(toBlocked).toBe(unknown);
    expect(await friendshipRows(alice, bob)).toBe(0);
  });

  it("stops following in either direction", async () => {
    await makePublic(alice);
    await makePublic(bob);
    await block(alice, bob);
    expect(await asUser(bob, () => errorMessage(() => db.query(`select public.follow_user($1)`, [alice])))).toContain("user_not_found");
    expect(await asUser(alice, () => errorMessage(() => db.query(`select public.follow_user($1)`, [bob])))).toContain("user_not_found");
  });

  it("is quiet: blocking twice is fine, and a block shows up only for the blocker", async () => {
    await block(alice, bob);
    await block(alice, bob);
    const mine = await asUser(alice, async () => (await db.query<{ user_id: string; username: string }>(`select * from public.list_blocks()`)).rows);
    expect(mine.map((row) => row.user_id)).toEqual([bob]);
    expect(mine[0]?.username).toBe(await usernameOf(bob));
    expect(await asUser(bob, async () => (await db.query(`select * from public.list_blocks()`)).rows)).toEqual([]);
    expect(await asUser(carol, async () => (await db.query(`select * from public.list_blocks()`)).rows)).toEqual([]);
  });

  it("is undone by unblocking, but friendships and follows do not come back", async () => {
    await makePublic(bob);
    await befriend(alice, bob);
    await follow(alice, bob);
    await block(alice, bob);
    await unblock(alice, bob);
    expect((await profileOf(alice, bob))?.limited).toBe(false);
    expect((await profileOf(alice, bob))?.relationship).toBe("none");
    expect(await followRows(alice, bob)).toBe(0);
    expect(await requestFriend(alice, bob)).toBe("requested");
    await unblock(alice, bob); // nothing to undo is not an error
  });

  it("works from both sides at once", async () => {
    await block(alice, bob);
    await block(bob, alice);
    await unblock(alice, bob);
    expect(await profileOf(alice, bob)).toBeNull(); // bob still blocks alice
    await unblock(bob, alice);
    expect(await profileOf(alice, bob)).not.toBeNull();
  });

  it("refuses to block yourself or someone who does not exist", async () => {
    expect(await asUser(alice, () => errorMessage(() => db.query(`select public.block_user($1)`, [alice])))).toContain("cannot_block_self");
    expect(await asUser(alice, () => errorMessage(() => db.query(`select public.block_user(null)`)))).toContain("cannot_block_self");
    expect(await asUser(alice, () => errorMessage(() => db.query(`select public.block_user('11111111-1111-4111-8111-111111111111')`)))).toContain("user_not_found");
    expect((await db.query(`select 1 from public.user_blocks where blocker_id = $1`, [alice])).rows).toHaveLength(0);
  });

  it("has a table check against self-blocks and keeps at most 200 blocks", async () => {
    expect(await errorCode(() => db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $1)`, [alice]))).toBe("23514");
    const ids = (await db.query<{ id: string }>(`
      insert into auth.users (email, raw_user_meta_data)
      select 'bulk' || g || '@example.com', '{"full_name":"Bulk"}'::jsonb from generate_series(1, 201) g returning id`)).rows.map((r) => r.id);
    await db.query(`insert into public.user_blocks (blocker_id, blocked_id) select $1, unnest($2::uuid[]) limit 200`, [carol, ids.slice(0, 200)]);
    expect(await asUser(carol, () => errorMessage(() => db.query(`select public.block_user($1)`, [ids[200]])))).toContain("too_many_blocks");
    await block(carol, ids[0]!); // someone already blocked is not "one more"
  });

  it("allows 30 block changes an hour per person", async () => {
    for (let i = 0; i < 15; i += 1) {
      await block(dave, carol);
      await unblock(dave, carol);
    }
    expect(await asUser(dave, () => errorCode(() => db.query(`select public.block_user($1)`, [carol])))).toBe("54000");
  });

  it("does not stop other people's friendships", async () => {
    await befriend(bob, carol);
    await block(alice, bob);
    expect(await friendshipRows(bob, carol)).toBe(1);
  });
});

// ---------------------------------------------------------------- following
describe("following", () => {
  it("works on a public profile and is shown on both profiles", async () => {
    await makePublic(bob);
    await follow(alice, bob);
    expect((await profileOf(carol, bob))?.counts?.followers).toBe(1);
    expect((await profileOf(alice, bob))?.following).toBe(true);
  });

  it("refuses a profile that is not set to Everyone", async () => {
    for (const setting of ["friends", "private"]) {
      await setPrivacy(bob, setting, "friends", "nobody");
      expect(await asUser(alice, () => errorMessage(() => db.query(`select public.follow_user($1)`, [bob])))).toContain("follow_not_allowed");
    }
    // even a friend cannot "follow" a non-public profile: they already see it as a friend
    await befriend(alice, bob);
    expect(await asUser(alice, () => errorMessage(() => db.query(`select public.follow_user($1)`, [bob])))).toContain("follow_not_allowed");
    expect(await followRows(alice, bob)).toBe(0);
  });

  it("refuses yourself and people who do not exist", async () => {
    await makePublic(alice);
    expect(await asUser(alice, () => errorMessage(() => db.query(`select public.follow_user($1)`, [alice])))).toContain("cannot_follow_self");
    expect(await asUser(alice, () => errorMessage(() => db.query(`select public.follow_user(null)`)))).toContain("cannot_follow_self");
    expect(await asUser(alice, () => errorMessage(() => db.query(`select public.follow_user('11111111-1111-4111-8111-111111111111')`)))).toContain("user_not_found");
  });

  it("makes a second follow harmless and an unfollow of a stranger harmless", async () => {
    await makePublic(bob);
    await follow(alice, bob);
    await follow(alice, bob);
    expect((await db.query(`select 1 from public.user_follows where follower_id = $1`, [alice])).rows).toHaveLength(1);
    await unfollow(alice, bob);
    await unfollow(alice, bob);
    await unfollow(alice, carol);
    expect(await followRows(alice, bob)).toBe(0);
  });

  it("keeps at most 500 follows, and the table refuses a follow of yourself", async () => {
    expect(await errorCode(() => db.query(`insert into public.user_follows (follower_id, followee_id) values ($1, $1)`, [alice]))).toBe("23514");
    const ids = (await db.query<{ id: string }>(`
      insert into auth.users (email, raw_user_meta_data)
      select 'many' || g || '@example.com', '{"full_name":"Many"}'::jsonb from generate_series(1, 501) g returning id`)).rows.map((r) => r.id);
    await db.query(`insert into public.user_privacy (user_id, profile_visibility) select unnest($1::uuid[]), 'everyone'`, [ids]);
    await db.query(`insert into public.user_follows (follower_id, followee_id) select $1, unnest($2::uuid[])`, [carol, ids.slice(0, 500)]);
    expect(await asUser(carol, () => errorMessage(() => db.query(`select public.follow_user($1)`, [ids[500]])))).toContain("too_many_follows");
    await follow(carol, ids[3]!); // already followed: not a new follow, so not refused
  });

  it("allows 120 follow changes an hour per person", async () => {
    await makePublic(bob);
    for (let i = 0; i < 60; i += 1) {
      await follow(dave, bob);
      await unfollow(dave, bob);
    }
    expect(await asUser(dave, () => errorCode(() => db.query(`select public.follow_user($1)`, [bob])))).toBe("54000");
  });

  it("lists your own followers and following, with who is also a friend, and nobody else's", async () => {
    await makePublic(alice);
    await makePublic(bob);
    await befriend(alice, bob);
    await follow(bob, alice);
    await follow(carol, alice);
    await follow(alice, bob);
    const followers = await asUser(alice, async () => (await db.query<{ user_id: string; is_friend: boolean }>(`select * from public.list_my_follows('followers')`)).rows);
    expect(followers.map((row) => [row.user_id, row.is_friend]).sort()).toEqual([[bob, true], [carol, false]].sort());
    const following = await asUser(alice, async () => (await db.query<{ user_id: string }>(`select * from public.list_my_follows('following')`)).rows);
    expect(following.map((row) => row.user_id)).toEqual([bob]);
    expect(await asUser(dave, async () => (await db.query(`select * from public.list_my_follows('followers')`)).rows)).toEqual([]);
    expect(await asUser(alice, () => errorMessage(() => db.query(`select * from public.list_my_follows('everyone')`)))).toContain("invalid_kind");
  });

  it("goes away with the account", async () => {
    await makePublic(bob);
    await follow(alice, bob);
    await db.query(`delete from auth.users where id = $1`, [alice]);
    expect((await db.query(`select 1 from public.user_follows where follower_id = $1`, [alice])).rows).toHaveLength(0);
  });
});

// ---------------------------------------------------------------- profile reading limits
describe("reading profiles is rate limited", () => {
  it("allows 120 profile reads a minute per person", async () => {
    const name = await usernameOf(bob);
    for (let i = 0; i < 120; i += 1) await asUser(carol, () => db.query(`select public.get_profile($1)`, [name]));
    expect(await asUser(carol, () => errorCode(() => db.query(`select public.get_profile($1)`, [name])))).toBe("54000");
    await asUser(alice, () => db.query(`select public.get_profile($1)`, [name])); // someone else is unaffected
  });
});

// ---------------------------------------------------------------- friend requests (the replaced function)
describe("friend requests after the migration", () => {
  it("still ask, accept the other way round, and say why they refuse", async () => {
    expect(await requestFriend(alice, bob)).toBe("requested");
    expect(await asUser(alice, () => errorMessage(() => db.query(`select public.send_friend_request($1)`, [`nope_${Math.random().toString(16).slice(2, 8)}`])))).toContain("user_not_found");
    expect(await requestError(alice, await usernameOf(bob))).toContain("already_requested");
    expect(await requestFriend(bob, alice)).toBe("accepted");
    expect(await requestError(alice, await usernameOf(bob))).toContain("already_friends");
    expect(await requestError(alice, await usernameOf(alice))).toContain("cannot_friend_self");
    expect(await asUser(alice, () => errorMessage(() => db.query(`select public.send_friend_request(null)`)))).toContain("user_not_found");
  });

  it("still allow 50 waiting requests and no more", async () => {
    const ids = (await db.query<{ id: string }>(`
      insert into auth.users (email, raw_user_meta_data)
      select 'ask' || g || '@example.com', '{"full_name":"Ask"}'::jsonb from generate_series(1, 51) g returning id`)).rows.map((r) => r.id);
    await db.query(`insert into public.friendships (requester_id, addressee_id) select $1, unnest($2::uuid[])`, [carol, ids.slice(0, 50)]);
    expect(await requestError(carol, await usernameOf(ids[50]!))).toContain("too_many_requests");
  });

  it("is not blocked by someone else's block", async () => {
    await block(alice, bob);
    expect(await requestFriend(carol, bob)).toBe("requested");
    expect(await requestFriend(carol, alice)).toBe("requested");
  });
});

// ---------------------------------------------------------------- the cover picture
describe("the cover picture", () => {
  const FILE = "0b7e3c1a-5d2f-4c8e-9a61-3f4d5e6a7b8c";

  it("can be set by its owner to a file in their own folder, and by nobody else", async () => {
    const own = `${alice}/${FILE}.webp`;
    const set = await asUser(alice, () => db.query(`update public.profiles set cover_path = $1 where id = $2`, [own, alice]));
    expect(set.affectedRows).toBe(1);
    const other = await asUser(bob, () => db.query(`update public.profiles set cover_path = $1 where id = $2`, [`${alice}/${FILE}.png`, alice]));
    expect(other.affectedRows).toBe(0);
    expect((await db.query<{ cover_path: string }>(`select cover_path from public.profiles where id = $1`, [alice])).rows[0]?.cover_path).toBe(own);
  });

  it("must stay in the owner's folder and have the exact file shape, even if set by the database owner", async () => {
    for (const path of [`${bob}/${FILE}.webp`, `${alice}/${FILE}.gif`, `${alice}/../${FILE}.png`, `${alice}/x.png`, `${alice}/${FILE}.png/extra`, `/${alice}/${FILE}.png`]) {
      expect(await errorCode(() => db.query(`update public.profiles set cover_path = $1 where id = $2`, [path, alice])), path).toBe("23514");
    }
    expect(await errorCode(() => db.query(`update public.profiles set cover_path = null where id = $1`, [alice]))).toBeNull();
  });

  it("is shown on the profile to people allowed to see it, and not on the limited card", async () => {
    const own = `${alice}/${FILE}.jpg`;
    await db.query(`update public.profiles set cover_path = $1 where id = $2`, [own, alice]);
    await makePublic(alice);
    expect((await profileOf(carol, alice))?.cover_path).toBe(own);
    await setPrivacy(alice, "friends", "friends", "nobody");
    expect(JSON.stringify(await profileOf(carol, alice))).not.toContain(FILE);
  });

  it("has a public bucket with a 2 MB, three-type limit", async () => {
    const bucket = (await db.query<{ public: boolean; file_size_limit: string; allowed_mime_types: string[] }>(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'profile-covers'`)).rows[0]!;
    expect(bucket.public).toBe(true);
    expect(Number(bucket.file_size_limit)).toBe(2097152);
    expect([...bucket.allowed_mime_types].sort()).toEqual(["image/jpeg", "image/png", "image/webp"]);
  });

  it("lets people write files only inside their own folder of the covers bucket", async () => {
    const insert = (user: string, name: string) => asUser(user, () => errorCode(() => db.query(`insert into storage.objects (bucket_id, name, owner_id) values ('profile-covers', $1, $2)`, [name, user])));
    expect(await insert(alice, `${alice}/${FILE}.webp`)).toBeNull();
    expect(await insert(alice, `${bob}/${FILE}.webp`)).toBe("42501");
    expect(await insert(alice, `loose-${FILE}.webp`)).toBe("42501");
    expect(await asAnon(() => errorCode(() => db.query(`insert into storage.objects (bucket_id, name) values ('profile-covers', $1)`, [`${alice}/${FILE}x.webp`])))).toBe("42501");

    await db.query(`insert into storage.objects (bucket_id, name) values ('profile-covers', $1)`, [`${bob}/${FILE}.png`]);
    const visible = await asUser(alice, async () => (await db.query<{ name: string }>(`select name from storage.objects where bucket_id = 'profile-covers'`)).rows);
    expect(visible.map((row) => row.name)).toEqual([`${alice}/${FILE}.webp`]);
    const steal = await asUser(alice, () => db.query(`delete from storage.objects where name = $1`, [`${bob}/${FILE}.png`]));
    expect(steal.affectedRows).toBe(0);
    const hijack = await asUser(alice, () => db.query(`update storage.objects set name = $1 where name = $2`, [`${alice}/${FILE}z.webp`, `${bob}/${FILE}.png`]));
    expect(hijack.affectedRows).toBe(0);
    const own = await asUser(alice, () => db.query(`delete from storage.objects where name = $1`, [`${alice}/${FILE}.webp`]));
    expect(own.affectedRows).toBe(1);
  });

  it("ties every one of the four covers rules (add, see, replace, remove) to the person's own folder", async () => {
    const rules = (await db.query<{ policyname: string; cmd: string; qual: string | null; with_check: string | null }>(
      `select policyname, cmd, qual, with_check from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'profile_covers_%'`,
    )).rows;
    expect(rules.map((rule) => rule.cmd).sort()).toEqual(["DELETE", "INSERT", "SELECT", "UPDATE"]);
    for (const rule of rules) {
      // The part of a rule that looks at existing files, and the part that looks at new ones.
      const checks = rule.cmd === "INSERT" ? [rule.with_check] : rule.cmd === "UPDATE" ? [rule.qual, rule.with_check] : [rule.qual];
      for (const text of checks) {
        expect(text ?? "", rule.policyname).toContain("foldername");
        expect(text ?? "", rule.policyname).toContain("auth.uid");
        expect(text ?? "", rule.policyname).toContain("profile-covers");
      }
    }
  });

  it("does not leak the avatars bucket into the covers rules", async () => {
    expect(await asUser(alice, () => errorCode(() => db.query(`insert into storage.objects (bucket_id, name) values ('avatars', $1)`, [`${alice}/${FILE}.webp`])))).toBeNull();
    const visibleInCovers = await asUser(alice, async () => (await db.query(`select 1 from storage.objects where bucket_id = 'profile-covers'`)).rows);
    expect(visibleInCovers).toEqual([]);
  });
});

// ---------------------------------------------------------------- nothing else changed
describe("what did not change", () => {
  it("keeps other people's rows hidden from the profiles table itself", async () => {
    const rows = await asUser(alice, async () => (await db.query<{ id: string }>(`select id from public.profiles`)).rows);
    expect(rows.map((row) => row.id)).toEqual([alice]);
  });

  it("does not let a browser write the privacy-dependent columns it was never given", async () => {
    expect(await asUser(alice, () => errorCode(() => db.query(`update public.profiles set created_at = now() where id = $1`, [alice])))).toBe("42501");
    expect(await asUser(alice, () => errorCode(() => db.query(`update public.profiles set id = $1 where id = $1`, [alice])))).toBe("42501");
  });
});
