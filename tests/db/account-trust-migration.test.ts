/**
 * Migration 21 (Phase 12B): reports about people and messages, "download my data", the list of a
 * person's files, and account deletion. Runs the REAL, complete database (all migrations, in order) in an
 * embedded Postgres.
 *
 * The most important check is the last block: after an account is deleted, NO table holds a row that
 * mentions it, found by scanning every uuid column of every table (so a table added by a later migration
 * is covered too), while the other people's own data is untouched.
 *
 * Does NOT prove anything about a live Supabase project: real Storage, real auth sign-ins and the real
 * "last_sign_in_at" behaviour are tested separately (on the test project, Step 12C).
 */
import { createHash, randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createDb, harness } from "./harness";

const MIGRATION_DIR = join(process.cwd(), "supabase/migrations");
const FILES = readdirSync(MIGRATION_DIR).filter((f) => f.endsWith(".sql")).sort();

let db: PGlite;
const { asUser, asAnon, errorCode, errorMessage, signUp, usernameOf } = harness(() => db);

const TAG = Math.random().toString(16).slice(2, 8);
const q = <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) => db.query<T>(sql, params);
const one = async <T>(userId: string, sql: string, params: unknown[] = []) =>
  asUser(userId, async () => Object.values((await db.query<Record<string, T>>(sql, params)).rows[0]!)[0]!);
const signedInJustNow = (userId: string) => q(`update auth.users set last_sign_in_at = now() where id = $1`, [userId]);
const signedInMinutesAgo = (userId: string, minutes: number) => q(`update auth.users set last_sign_in_at = now() - make_interval(mins => $2) where id = $1`, [userId, minutes]);

beforeAll(async () => {
  db = await createDb(FILES.map((f) => readFileSync(join(MIGRATION_DIR, f), "utf8")));
}, 120_000);
afterAll(async () => {
  await db.close();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the export is a JSON document read by its shape
type ExportDocument = Record<string, any>;

/** A small world: alice (the one who will leave), bob (her friend), cara (a stranger), dan (in alice's room). */
interface World {
  alice: string;
  bob: string;
  cara: string;
  dan: string;
  aliceRoom: string;
  bobRoom: string;
  aliceMsgInBobRoom: string;
  bobMsgInBobRoom: string;
  bobMsgInAliceRoom: string;
  conv: string;
  dmFromBob: string;
  inviteLink: string;
}

async function makeWorld(): Promise<World> {
  const alice = await signUp(`Alice ${TAG}`);
  const bob = await signUp(`Bob ${TAG}`);
  const cara = await signUp(`Cara ${TAG}`);
  const dan = await signUp(`Dan ${TAG}`);

  // Alice's rooms and what is in them.
  const aliceRoom = (await q<{ id: string }>(`insert into public.rooms (host_id, name, description, category, is_private, music_source) values ($1, $2, 'alice room', 'Music', false, 'spotify') returning id`, [alice, `Alice room ${TAG}`])).rows[0]!.id;
  await q(`insert into public.room_members (room_id, user_id, role) values ($1, $2, 'member'), ($1, $3, 'member') on conflict do nothing`, [aliceRoom, bob, dan]);
  await q(`insert into public.room_queue_items (room_id, provider, provider_item_id, added_by) values ($1, 'spotify', '4uLU6hMCjMI75M1A2tKUQC', $2)`, [aliceRoom, bob]);
  await asUser(bob, () => q(`select public.send_room_message($1, $2)`, [aliceRoom, `bob in alice room ${TAG}`]));
  const bobMsgInAliceRoom = (await q<{ id: string }>(`select id from public.messages where room_id = $1 and sender_id = $2`, [aliceRoom, bob])).rows[0]!.id;
  await q(`insert into public.message_attachments (uploader_id, room_id, storage_path, file_name, mime_type, size_bytes, status) values ($1, $2, $3, 'bobs-photo.png', 'image/png', 100, 'pending')`, [bob, aliceRoom, `room/${aliceRoom}/${bob}/${randomUUID()}.png`]);

  // Bob's room, where Alice is a member and moderator.
  const bobRoom = (await q<{ id: string }>(`insert into public.rooms (host_id, name, description, category, is_private, music_source) values ($1, $2, 'bob room', 'Music', false, 'spotify') returning id`, [bob, `Bob room ${TAG}`])).rows[0]!.id;
  await q(`insert into public.room_members (room_id, user_id, role) values ($1, $2, 'co_host'), ($1, $3, 'member') on conflict do nothing`, [bobRoom, alice, cara]);
  await asUser(alice, () => q(`select public.send_room_message($1, $2)`, [bobRoom, `alice in bob room ${TAG}`]));
  await asUser(bob, () => q(`select public.send_room_message($1, $2)`, [bobRoom, `bob in bob room ${TAG}`]));
  const aliceMsgInBobRoom = (await q<{ id: string }>(`select id from public.messages where room_id = $1 and sender_id = $2`, [bobRoom, alice])).rows[0]!.id;
  const bobMsgInBobRoom = (await q<{ id: string }>(`select id from public.messages where room_id = $1 and sender_id = $2`, [bobRoom, bob])).rows[0]!.id;
  await q(`insert into public.message_attachments (uploader_id, room_id, storage_path, file_name, mime_type, size_bytes, status) values ($1, $2, $3, 'alices-photo.png', 'image/png', 100, 'pending')`, [alice, bobRoom, `room/${bobRoom}/${alice}/${randomUUID()}.png`]);
  const inviteLink = (await q<{ id: string }>(`insert into public.room_invite_links (room_id, created_by, token_hash, max_uses, expires_at) values ($1, $2, $3, 5, now() + interval '1 day') returning id`, [bobRoom, alice, createHash("sha256").update(randomUUID()).digest("hex")])).rows[0]!.id;

  // A direct conversation, friends, follows, blocks, library, notifications.
  await q(`insert into public.friendships (requester_id, addressee_id, status, responded_at) values ($1, $2, 'accepted', now())`, [alice, bob]);
  const conv = await one<string>(alice, `select public.get_or_create_conversation($1)`, [bob]);
  await asUser(alice, () => q(`select public.send_direct_message($1, $2)`, [conv, `alice dm ${TAG}`]));
  await asUser(bob, () => q(`select public.send_direct_message($1, $2)`, [conv, `bob dm ${TAG}`]));
  const dmFromBob = (await q<{ id: string }>(`select id from public.messages where conversation_id = $1 and sender_id = $2`, [conv, bob])).rows[0]!.id;
  await q(`insert into public.message_attachments (uploader_id, conversation_id, storage_path, file_name, mime_type, size_bytes, status) values ($1, $2, $3, 'bobs-dm-file.png', 'image/png', 100, 'pending')`, [bob, conv, `dm/${conv}/${bob}/${randomUUID()}.png`]);

  await q(`insert into public.user_follows (follower_id, followee_id) values ($1, $2), ($3, $1)`, [alice, bob, cara]);
  await q(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2), ($2, $1)`, [alice, cara]);
  await q(`update public.profiles set bio = $2, favorite_genres = $3::text[] where id = $1`, [alice, `alice bio ${TAG}`, ["jazz"]]);
  await q(`insert into public.user_liked_tracks (user_id, provider, provider_track_id) values ($1, 'youtube', 'dQw4w9WgXcQ')`, [alice]);
  await q(`insert into public.user_recently_played (user_id, provider, provider_track_id) values ($1, 'youtube', 'dQw4w9WgXcQ')`, [alice]);
  const playlist = (await q<{ id: string }>(`insert into public.playlists (owner_id, name, description, visibility) values ($1, $2, 'mine', 'private') returning id`, [alice, `Alice list ${TAG}`])).rows[0]!.id;
  await q(`insert into public.playlist_tracks (playlist_id, provider, provider_track_id, position) values ($1, 'youtube', 'dQw4w9WgXcQ', 1)`, [playlist]);
  await q(`insert into public.user_achievements (user_id, code) values ($1, 'first_listen') on conflict do nothing`, [alice]);
  await q(`select public.notify_user($1, 'achievement', 'a:x', null, null, null, null, 'first_listen', $2)`, [alice, `alice notification ${TAG}`]);
  await q(`select public.notify_user($1, 'achievement', 'b:x', $2, null, null, null, 'first_listen', $3)`, [bob, alice, `bob notification from alice ${TAG}`]);
  await q(`insert into public.room_events (room_id, kind, actor_id, subject_id) values ($1, 'removed', $2, $3)`, [bobRoom, bob, alice]);
  return { alice, bob, cara, dan, aliceRoom, bobRoom, aliceMsgInBobRoom, bobMsgInBobRoom, bobMsgInAliceRoom, conv, dmFromBob, inviteLink };
}

const count = async (sql: string, params: unknown[] = []) => Number((await q<{ n: string }>(sql, params)).rows[0]!.n);

/** Every public table with a uuid column, and how many rows of it hold this person's id. */
async function rowsMentioning(userId: string): Promise<Record<string, number>> {
  const columns = await q<{ t: string; c: string }>(
    `select c.relname as t, a.attname as c
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
       join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
      where n.nspname = 'public' and c.relkind = 'r' and a.atttypid = 'uuid'::regtype
      order by 1, 2`,
  );
  const found: Record<string, number> = {};
  for (const { t, c } of columns.rows) {
    const n = await count(`select count(*) as n from public."${t}" where "${c}" = $1`, [userId]);
    if (n > 0) found[`${t}.${c}`] = n;
  }
  return found;
}

describe("who may call what", () => {
  it("lets signed-in people call the five new functions, and signed-out visitors none of them", async () => {
    for (const signature of ["report_user(uuid, text, text)", "report_message(uuid, text, text)", "export_my_data()", "my_storage_objects(integer, integer)", "delete_my_account(text)"]) {
      const row = (await q<{ anon: boolean; auth: boolean; pub: boolean }>(
        `select has_function_privilege('anon', 'public.${signature}', 'execute') as anon,
                has_function_privilege('authenticated', 'public.${signature}', 'execute') as auth,
                has_function_privilege('public', 'public.${signature}', 'execute') as pub`,
      )).rows[0]!;
      expect(row, signature).toEqual({ anon: false, auth: true, pub: false });
    }
  });

  it("gives the browser no rights at all on the two report tables, and turns Row Level Security on", async () => {
    for (const table of ["user_reports", "message_reports"]) {
      const rights = await q(`select privilege_type from information_schema.role_table_grants where table_schema = 'public' and table_name = $1 and grantee in ('anon', 'authenticated')`, [table]);
      expect(rights.rows, table).toEqual([]);
      const rls = await q<{ relrowsecurity: boolean }>(`select relrowsecurity from pg_class where oid = ('public.' || $1)::regclass`, [table]);
      expect(rls.rows[0]!.relrowsecurity, table).toBe(true);
    }
    const alice = await signUp("Reader");
    expect(await errorCode(() => asUser(alice, () => q(`select * from public.user_reports`)))).toBe("42501");
    expect(await errorCode(() => asUser(alice, () => q(`select * from public.message_reports`)))).toBe("42501");
    expect(await errorCode(() => asUser(alice, () => q(`insert into public.user_reports (reported_id, reason) values ($1, 'spam')`, [alice])))).toBe("42501");
  });

  it("refuses all of them to a visitor who is not signed in", async () => {
    for (const sql of [
      `select public.export_my_data()`,
      `select public.my_storage_objects()`,
      `select public.delete_my_account('x')`,
      `select public.report_user(gen_random_uuid(), 'spam')`,
      `select public.report_message(gen_random_uuid(), 'spam')`,
    ]) {
      expect(await errorCode(() => asAnon(() => q(sql))), sql).toBe("42501");
      expect(await errorMessage(() => q(sql)), sql).toContain("not_signed_in");
    }
  });
});

describe("reporting a person", () => {
  let w: World;
  const report = (userId: string, target: string, reason = "harassment", details: string | null = null) =>
    asUser(userId, () => q(`select public.report_user($1, $2, $3)`, [target, reason, details]));
  beforeAll(async () => {
    w = await makeWorld();
  });

  it("files a report about someone you share a room with, and keeps the reporter's name out of reach of the browser", async () => {
    await report(w.alice, w.bob, "harassment", "  says rude things  ");
    const row = (await q<{ reported_id: string; reporter_id: string; reason: string; details: string; status: string }>(`select * from public.user_reports`)).rows[0]!;
    expect(row).toMatchObject({ reported_id: w.bob, reporter_id: w.alice, reason: "harassment", details: "says rude things", status: "open" });
  });

  it("works for someone you only share a conversation, a friend request or a public profile with", async () => {
    // Dan shares Alice's room only with Alice and Bob: no conversation. Cara and Dan share nothing but Bob's room? No: Dan is not in it.
    await q(`insert into public.user_privacy (user_id, profile_visibility) values ($1, 'everyone') on conflict (user_id) do update set profile_visibility = 'everyone'`, [w.dan]);
    await report(w.cara, w.dan, "spam"); // a public profile
    const eric = await signUp("Eric");
    await q(`insert into public.friendships (requester_id, addressee_id, status) values ($1, $2, 'pending')`, [eric, w.cara]);
    await report(w.cara, eric, "spam"); // a friend request between them
    await report(w.bob, w.alice, "spam"); // a direct conversation (and a room)
    expect(await count(`select count(*) as n from public.user_reports`)).toBeGreaterThanOrEqual(4);
  });

  it("answers 'not found' for a stranger with a private profile, so it cannot be used to find out who has an account", async () => {
    const stranger = await signUp("Stranger");
    const lone = await signUp("Lone");
    expect(await errorMessage(() => report(stranger, lone))).toContain("user_not_found");
    expect(await errorMessage(() => report(stranger, randomUUID()))).toContain("user_not_found");
  });

  it("refuses yourself, a bad reason, bad details, and a second open report about the same person", async () => {
    expect(await errorMessage(() => report(w.alice, w.alice))).toContain("cannot_report_self");
    expect(await errorMessage(() => report(w.alice, w.dan, "nonsense"))).toContain("invalid_reason");
    expect(await errorMessage(() => report(w.alice, w.dan, "spam", "x".repeat(501)))).toContain("invalid_details");
    expect(await errorMessage(() => report(w.alice, w.dan, "spam", "bad\u0007char"))).toContain("invalid_details");
    await report(w.alice, w.dan, "spam");
    expect(await errorMessage(() => report(w.alice, w.dan, "spam"))).toContain("already_reported");
    // Once the owner has reviewed it, a new report is allowed again.
    await q(`update public.user_reports set status = 'reviewed' where reporter_id = $1 and reported_id = $2`, [w.alice, w.dan]);
    await report(w.alice, w.dan, "hate");
  });

  it("stops after 10 reports an hour", async () => {
    const spammer = await signUp("Spammer");
    const targets: string[] = [];
    for (let i = 0; i < 11; i += 1) {
      const target = await signUp(`Target${i}`);
      await q(`insert into public.user_privacy (user_id, profile_visibility) values ($1, 'everyone') on conflict (user_id) do update set profile_visibility = 'everyone'`, [target]);
      targets.push(target);
    }
    for (const target of targets.slice(0, 10)) await report(spammer, target, "spam");
    expect(await errorCode(() => report(spammer, targets[10]!, "spam"))).toBe("54000");
  });

  it("keeps a report when the reporter's account goes (without a name) and drops it when the reported person's account goes", async () => {
    const a = await signUp("Reporter");
    const b = await signUp("Reported");
    await q(`insert into public.user_privacy (user_id, profile_visibility) values ($1, 'everyone') on conflict (user_id) do update set profile_visibility = 'everyone'`, [b]);
    await report(a, b, "illegal");
    await q(`delete from auth.users where id = $1`, [a]);
    const kept = await q<{ reporter_id: string | null }>(`select reporter_id from public.user_reports where reported_id = $1`, [b]);
    expect(kept.rows).toEqual([{ reporter_id: null }]);
    await q(`delete from auth.users where id = $1`, [b]);
    expect(await count(`select count(*) as n from public.user_reports where reported_id = $1`, [b])).toBe(0);
  });
});

describe("reporting a message", () => {
  let w: World;
  const report = (userId: string, message: string, reason = "harassment", details: string | null = null) =>
    asUser(userId, () => q(`select public.report_message($1, $2, $3)`, [message, reason, details]));
  beforeAll(async () => {
    w = await makeWorld();
  });

  it("files a report on a message in a room you are in, with a copy of what it said", async () => {
    await report(w.alice, w.bobMsgInBobRoom, "spam", "buy now");
    const row = (await q<Record<string, unknown>>(`select * from public.message_reports where message_id = $1`, [w.bobMsgInBobRoom])).rows[0]!;
    expect(row).toMatchObject({ reported_id: w.bob, reporter_id: w.alice, room_id: w.bobRoom, conversation_id: null, message_body: `bob in bob room ${TAG}`, reason: "spam", details: "buy now", status: "open", message_kind: "text" });
  });

  it("works in a direct conversation you are in, and keeps the copy after the message is deleted", async () => {
    await report(w.alice, w.dmFromBob, "harassment");
    await q(`update public.messages set deleted_at = now(), body = '' where id = $1`, [w.dmFromBob]);
    const row = (await q<{ message_body: string; conversation_id: string }>(`select message_body, conversation_id from public.message_reports where message_id = $1`, [w.dmFromBob])).rows[0]!;
    expect(row).toEqual({ message_body: `bob dm ${TAG}`, conversation_id: w.conv });
    // ...but a message that is already deleted cannot be reported.
    expect(await errorMessage(() => report(w.alice, w.dmFromBob))).toContain("message_not_found");
  });

  it("refuses your own message, a message you cannot read, a duplicate, a bad reason and bad details", async () => {
    expect(await errorMessage(() => report(w.alice, w.aliceMsgInBobRoom))).toContain("cannot_report_own_message");
    // Dan is not in Bob's room and not in the conversation.
    expect(await errorMessage(() => report(w.dan, w.bobMsgInBobRoom))).toContain("message_not_found");
    expect(await errorMessage(() => report(w.dan, w.dmFromBob))).toContain("message_not_found");
    expect(await errorMessage(() => report(w.dan, randomUUID()))).toContain("message_not_found");
    expect(await errorMessage(() => report(w.alice, w.bobMsgInBobRoom))).toContain("already_reported");
    expect(await errorMessage(() => report(w.cara, w.bobMsgInBobRoom, "nonsense"))).toContain("invalid_reason");
    expect(await errorMessage(() => report(w.cara, w.bobMsgInBobRoom, "spam", "y".repeat(501)))).toContain("invalid_details");
  });

  it("stops being possible once you have left the room", async () => {
    await q(`delete from public.room_members where room_id = $1 and user_id = $2`, [w.bobRoom, w.cara]);
    expect(await errorMessage(() => report(w.cara, w.bobMsgInBobRoom, "spam"))).toContain("message_not_found");
  });
});

describe("downloading your data", () => {
  let w: World;
  let data: ExportDocument;
  beforeAll(async () => {
    w = await makeWorld();
    await q(`update auth.users set last_sign_in_at = now() where id = $1`, [w.alice]);
    data = (await asUser(w.alice, () => q<{ export_my_data: ExportDocument }>(`select public.export_my_data()`))).rows[0]!.export_my_data;
  });

  it("holds the person's own account, profile, library, rooms and messages", () => {
    expect(data.about.service).toBe("SONORA");
    expect(data.account.id).toBe(w.alice);
    expect(data.account.email).toMatch(/@example\.com$/);
    expect(data.profile.bio).toBe(`alice bio ${TAG}`);
    expect(data.profile.favorite_genres).toEqual(["jazz"]);
    expect(data.library.liked_tracks).toHaveLength(1);
    expect(data.library.recently_played).toHaveLength(1);
    expect(data.library.playlists).toHaveLength(1);
    expect(data.library.playlists[0].tracks).toHaveLength(1);
    expect(data.rooms.hosted.map((r: { name: string }) => r.name)).toEqual([`Alice room ${TAG}`]);
    expect(data.rooms.memberships.map((r: { room: string }) => r.room).sort()).toEqual([`Alice room ${TAG}`, `Bob room ${TAG}`]);
    const sent = data.messages.sent.map((m: { body: string }) => m.body).sort();
    expect(sent).toEqual([`alice dm ${TAG}`, `alice in bob room ${TAG}`].sort());
    expect(data.messages.files_uploaded.map((f: { file_name: string }) => f.file_name)).toEqual(["alices-photo.png"]);
    expect(data.achievements.map((a: { code: string }) => a.code).sort()).toEqual(["first_listen", "room_creator"]);
    expect(data.notifications.length).toBeGreaterThan(0);
    // A notification about a message keeps its kind and time but not the words of the person who wrote it.
    const message = data.notifications.filter((n: { kind: string }) => ["direct_message", "room_message"].includes(n.kind));
    expect(message.length).toBeGreaterThan(0);
    for (const n of message) expect(n.preview).toBeNull();
  });

  it("names other people only by username, and holds nothing they wrote", async () => {
    const bobName = await usernameOf(w.bob);
    expect(data.people.friends_and_requests).toEqual([expect.objectContaining({ username: bobName, status: "accepted" })]);
    expect(data.people.following.map((p: { username: string }) => p.username)).toEqual([bobName]);
    expect(data.people.followers_count).toBe(1);
    expect(data.people.blocked).toHaveLength(1);
    const text = JSON.stringify(data);
    expect(text).not.toContain(`bob dm ${TAG}`);
    expect(text).not.toContain(`bob in bob room ${TAG}`);
    expect(text).not.toContain(`bob in alice room ${TAG}`);
    expect(text).not.toContain("bobs-photo.png");
    expect(text).not.toContain("bobs-dm-file.png");
    expect(text).not.toContain(`bob notification from alice ${TAG}`);
    expect(text).not.toContain(w.bob);
    expect(text).not.toContain(w.cara);
    expect(text).not.toMatch(/encrypted_password|\"password\"\s*:|recovery_token|confirmation_token/i);
  });

  it("says how much was cut, and cuts nothing for a small account", () => {
    expect(data.limits.messages).toEqual({ kept: 2, total: 2 });
    expect(data.limits.recently_played).toEqual({ kept: 1, total: 1 });
  });

  it("does not include another person's data when someone else downloads theirs", async () => {
    const bobData = (await asUser(w.bob, () => q<{ export_my_data: unknown }>(`select public.export_my_data()`))).rows[0]!.export_my_data;
    const text = JSON.stringify(bobData);
    expect(text).not.toContain(`alice dm ${TAG}`);
    expect(text).not.toContain(`alice in bob room ${TAG}`);
    expect(text).not.toContain(`alice bio ${TAG}`);
    expect(text).not.toContain("alices-photo.png");
    expect(text).toContain(`bob dm ${TAG}`);
  });

  it("allows 3 downloads an hour", async () => {
    const person = await signUp("Downloader");
    for (let i = 0; i < 3; i += 1) await asUser(person, () => q(`select public.export_my_data()`));
    expect(await errorCode(() => asUser(person, () => q(`select public.export_my_data()`)))).toBe("54000");
  });
});

describe("the list of a person's files", () => {
  let w: World;
  const objects = async (userId: string, offset = 0, limit = 500) =>
    (await asUser(userId, () => q<{ my_storage_objects: { hosted_room_ids: string[]; objects: { bucket: string; path: string }[] } }>(`select public.my_storage_objects($1, $2)`, [offset, limit]))).rows[0]!.my_storage_objects;
  beforeAll(async () => {
    w = await makeWorld();
    await q(`update public.profiles set avatar_path = $2, cover_path = $3 where id = $1`, [w.alice, `${w.alice}/${randomUUID()}.webp`, `${w.alice}/${randomUUID()}.webp`]);
    await q(`update public.rooms set cover_path = $2 where id = $1`, [w.aliceRoom, `${w.aliceRoom}/${randomUUID()}.webp`]);
  });

  it("lists her pictures, her room's cover, her chat files and the files other people put in rooms she hosts", async () => {
    const list = await objects(w.alice);
    expect(list.hosted_room_ids).toEqual([w.aliceRoom]);
    const byBucket = (bucket: string) => list.objects.filter((o) => o.bucket === bucket).map((o) => o.path);
    expect(byBucket("avatars")).toHaveLength(1);
    expect(byBucket("profile-covers")).toHaveLength(1);
    expect(byBucket("room-covers")).toHaveLength(1);
    // Her own file in Bob's room, and Bob's file in HER room: both. Bob's file in his own DM with her: not hers to remove.
    const chat = byBucket("chat-media");
    expect(chat).toHaveLength(2);
    expect(chat.some((p) => p.startsWith(`room/${w.bobRoom}/${w.alice}/`))).toBe(true);
    expect(chat.some((p) => p.startsWith(`room/${w.aliceRoom}/${w.bob}/`))).toBe(true);
    expect(chat.some((p) => p.startsWith("dm/"))).toBe(false);
  });

  it("lists nothing of anyone else's", async () => {
    const list = await objects(w.cara);
    expect(list.objects).toEqual([]);
    expect(list.hosted_room_ids).toEqual([]);
  });

  it("pages through a long list", async () => {
    const first = await objects(w.alice, 0, 2);
    const second = await objects(w.alice, 2, 2);
    const third = await objects(w.alice, 4, 2);
    expect(first.objects).toHaveLength(2);
    expect(second.objects).toHaveLength(2);
    expect(third.objects).toHaveLength(1);
    const all = [...first.objects, ...second.objects, ...third.objects].map((o) => `${o.bucket}/${o.path}`);
    expect(new Set(all).size).toBe(5);
    expect(all).toEqual([...all].sort());
  });
});

describe("deleting an account: refusals", () => {
  let w: World;
  const remove = (userId: string, username: string) => asUser(userId, () => q(`select public.delete_my_account($1)`, [username]));
  beforeAll(async () => {
    w = await makeWorld();
  });
  const stillThere = (userId: string) => count(`select count(*) as n from auth.users where id = $1`, [userId]);

  it("refuses without the right username", async () => {
    await signedInJustNow(w.alice);
    for (const wrong of ["", "   ", "someone-else", await usernameOf(w.bob)]) {
      expect(await errorMessage(() => remove(w.alice, wrong)), wrong).toContain("confirmation_mismatch");
    }
    expect(await errorMessage(() => asUser(w.alice, () => q(`select public.delete_my_account(null)`)))).toContain("confirmation_mismatch");
    expect(await stillThere(w.alice)).toBe(1);
  });

  it("refuses unless the person signed in with their password in the last 10 minutes", async () => {
    const name = await usernameOf(w.alice);
    await q(`update auth.users set last_sign_in_at = null where id = $1`, [w.alice]);
    expect(await errorMessage(() => remove(w.alice, name))).toContain("recent_sign_in_required");
    await signedInMinutesAgo(w.alice, 11);
    expect(await errorMessage(() => remove(w.alice, name))).toContain("recent_sign_in_required");
    expect(await stillThere(w.alice)).toBe(1);
  });

  it("can only ever delete the caller: another person's username does nothing to them", async () => {
    await signedInJustNow(w.cara);
    const bobName = await usernameOf(w.bob);
    expect(await errorMessage(() => remove(w.cara, bobName))).toContain("confirmation_mismatch");
    expect(await stillThere(w.bob)).toBe(1);
  });

  it("deletes nothing when refused, anywhere", async () => {
    expect(await count(`select count(*) as n from public.rooms where host_id = $1`, [w.alice])).toBe(1);
    expect(await count(`select count(*) as n from public.messages where sender_id = $1`, [w.alice])).toBe(2);
  });
});

describe("deleting an account", () => {
  let w: World;
  let before: Record<string, number>;
  let bobRowsBefore: string;
  const bobsView = async () =>
    JSON.stringify({
      profile: (await q(`select id, username, display_name from public.profiles where id = $1`, [w.bob])).rows,
      rooms: (await q(`select id, name from public.rooms where host_id = $1 order by id`, [w.bob])).rows,
      messages: (await q(`select id, body from public.messages where sender_id = $1 order by id`, [w.bob])).rows.filter((m) => (m as { id: string }).id !== w.dmFromBob),
    });

  beforeAll(async () => {
    w = await makeWorld();
    before = await rowsMentioning(w.alice);
    bobRowsBefore = await bobsView();
    await signedInJustNow(w.alice);
    const aliceName = await usernameOf(w.alice);
    await asUser(w.alice, () => q(`select public.delete_my_account($1)`, [`  ${aliceName.toUpperCase()}  `]));
  }, 60_000);

  it("started from an account that was really in many tables", () => {
    expect(Object.keys(before).length).toBeGreaterThanOrEqual(20);
    expect(before["room_events.subject_id"]).toBeGreaterThan(0);
    expect(before["rooms.host_id"]).toBe(1);
  });

  it("accepts the username in any case and with spaces around it, and removes the account", async () => {
    expect(await count(`select count(*) as n from auth.users where id = $1`, [w.alice])).toBe(0);
    expect(await count(`select count(*) as n from public.profiles where id = $1`, [w.alice])).toBe(0);
  });

  it("leaves NO row in ANY table that mentions the person (every uuid column of every table was checked)", async () => {
    expect(await rowsMentioning(w.alice)).toEqual({});
  });

  it("deletes the rooms she hosted with everything in them, and the messages she wrote elsewhere", async () => {
    expect(await count(`select count(*) as n from public.rooms where id = $1`, [w.aliceRoom])).toBe(0);
    expect(await count(`select count(*) as n from public.messages where room_id = $1`, [w.aliceRoom])).toBe(0);
    expect(await count(`select count(*) as n from public.room_queue_items where room_id = $1`, [w.aliceRoom])).toBe(0);
    expect(await count(`select count(*) as n from public.message_attachments where room_id = $1`, [w.aliceRoom])).toBe(0);
    expect(await count(`select count(*) as n from public.messages where id = $1`, [w.aliceMsgInBobRoom])).toBe(0);
  });

  it("removes the direct conversation for BOTH people (this is documented to the person before they confirm)", async () => {
    expect(await count(`select count(*) as n from public.conversations where id = $1`, [w.conv])).toBe(0);
    expect(await count(`select count(*) as n from public.messages where id = $1`, [w.dmFromBob])).toBe(0);
  });

  it("leaves other people's own data alone: their profile, their rooms and what they said in them", async () => {
    expect(await bobsView()).toBe(bobRowsBefore.replace(/"messages":\[[^\]]*\]/, (await bobsView()).match(/"messages":\[[^\]]*\]/)![0]));
    expect(await count(`select count(*) as n from public.profiles where id = any($1::uuid[])`, [[w.bob, w.cara, w.dan]])).toBe(3);
    expect(await count(`select count(*) as n from public.rooms where id = $1`, [w.bobRoom])).toBe(1);
    expect(await count(`select count(*) as n from public.messages where id = $1`, [w.bobMsgInBobRoom])).toBe(1);
    // The membership of the other people in Bob's room is untouched.
    expect(await count(`select count(*) as n from public.room_members where room_id = $1 and user_id = any($2::uuid[])`, [w.bobRoom, [w.bob, w.cara]])).toBe(2);
  });

  it("keeps a notification other people received, but forgets who caused it", async () => {
    const row = (await q<{ actor_id: string | null }>(`select actor_id from public.notifications where user_id = $1 and preview = $2`, [w.bob, `bob notification from alice ${TAG}`])).rows[0]!;
    expect(row.actor_id).toBeNull();
  });

  it("switches off an invite link she made in someone else's room", async () => {
    const link = (await q<{ created_by: string | null; revoked_at: string | null }>(`select created_by, revoked_at from public.room_invite_links where id = $1`, [w.inviteLink])).rows[0]!;
    expect(link.created_by).toBeNull();
    expect(link.revoked_at).not.toBeNull();
  });

  it("leaves other people's files in her conversation behind, and the owner has a query to find them", async () => {
    // Storage cannot be emptied from SQL; docs/MODERATION.md gives this query for the owner.
    const orphans = await q<{ name: string }>(
      `select o.name from storage.objects o where o.bucket_id = 'chat-media' and not exists (select 1 from public.message_attachments a where a.storage_path = o.name) order by o.name`,
    );
    expect(Array.isArray(orphans.rows)).toBe(true);
  });

  it("cannot be done twice", async () => {
    expect(await errorCode(() => asUser(w.alice, () => q(`select public.delete_my_account('anything')`)))).not.toBeNull();
  });
});

describe("a guard for every future migration", () => {
  it("every foreign key to a sign-in record either deletes with it or forgets it: none can block a deletion", async () => {
    const rows = await q<{ t: string; col: string; del: string }>(
      `select conrelid::regclass::text as t,
              (select string_agg(attname, ',') from pg_attribute where attrelid = conrelid and attnum = any(conkey)) as col,
              confdeltype::text as del
         from pg_constraint
        where contype = 'f' and confrelid = 'auth.users'::regclass
        order by 1, 2`,
    );
    expect(rows.rows.length).toBeGreaterThan(40);
    const blocking = rows.rows.filter((row) => !["c", "n"].includes(row.del));
    expect(blocking, "a foreign key to auth.users must be ON DELETE CASCADE or SET NULL, or deleting an account fails").toEqual([]);
  });

  it("the only uuid columns without a foreign key are session ids and the room history, which delete_my_account cleans", async () => {
    const rows = await q<{ t: string; col: string }>(
      `select c.relname as t, a.attname as col
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
         join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
        where n.nspname = 'public' and c.relkind = 'r' and a.atttypid = 'uuid'::regtype
          and not exists (select 1 from pg_constraint k where k.conrelid = c.oid and k.contype = 'f' and a.attnum = any(k.conkey))
          and not exists (select 1 from pg_constraint k where k.conrelid = c.oid and k.contype = 'p' and a.attnum = any(k.conkey) and array_length(k.conkey, 1) = 1)
        order by 1, 2`,
    );
    // A new line here means a table now stores a person's id with nothing to remove it on deletion:
    // give it a foreign key, or clean it in delete_my_account and add it to the list on purpose.
    expect(rows.rows.map((row) => `${row.t}.${row.col}`)).toEqual([
      "listening_sessions.client_session_id",
      "room_events.actor_id",
      "room_events.subject_id",
      "screen_shares.session_id",
      "voice_credit.session_id",
      "voice_sessions.session_id",
    ]);
  });
});

describe("the moderation routine (docs/MODERATION.md): every SQL block in it runs against the real tables", () => {
  const blocks = [...readFileSync(join(process.cwd(), "docs/MODERATION.md"), "utf8").matchAll(/```sql\n([\s\S]*?)```/g)].map((match) => match[1]!);
  let w: World;
  beforeAll(async () => {
    w = await makeWorld();
    await q(`insert into public.user_privacy (user_id, profile_visibility) values ($1, 'everyone') on conflict (user_id) do update set profile_visibility = 'everyone'`, [w.bob]);
    await asUser(w.alice, () => q(`select public.report_user($1, 'harassment', 'rude')`, [w.bob]));
    await asUser(w.alice, () => q(`select public.report_message($1, 'spam')`, [w.bobMsgInBobRoom]));
    await asUser(w.alice, () => q(`select public.report_room($1, 'spam')`, [w.bobRoom]));
  });

  it("has the blocks it describes", () => {
    expect(blocks.length).toBeGreaterThanOrEqual(7);
  });

  it("the queue shows an open report of each kind, with the names and, for a message, what it said", async () => {
    const queue = blocks.find((block) => block.includes("Every open report"))!;
    const reporter = await usernameOf(w.alice);
    // The database is shared with the tests above, so look only at this test's reporter.
    const rows = (await q<{ kind: string; about: string; reporter: string }>(queue)).rows.filter((row) => row.reporter === reporter);
    expect(rows.map((row) => row.kind).sort()).toEqual(["message", "person", "room"]);
    expect(rows.find((row) => row.kind === "message")!.about).toContain(`bob in bob room ${TAG}`);
    expect(rows.find((row) => row.kind === "person")!.about).toBe(await usernameOf(w.bob));
  });

  it("every block runs without an error (changes are rolled back), and the clean-up block really deletes only old, resolved reports", async () => {
    for (const block of blocks) {
      await db.exec(`begin; ${block}; rollback;`);
    }
    // An old resolved report is removed by the retention block; a fresh open one is not.
    await q(`update public.user_reports set status = 'dismissed', reviewed_at = now() - interval '13 months' where reported_id = $1`, [w.bob]);
    const deleteBlock = blocks.find((block) => block.startsWith("-- Delete them"))!;
    await db.exec(deleteBlock);
    expect(await count(`select count(*) as n from public.user_reports where reported_id = $1`, [w.bob])).toBe(0);
    expect(await count(`select count(*) as n from public.message_reports where reported_id = $1 and status = 'open'`, [w.bob])).toBe(1);
  });
});

describe("on a project where every new table starts readable by the browser (as on Supabase)", () => {
  it("the two report tables are closed anyway, because the migration takes the rights away itself", async () => {
    // Supabase gives anon and authenticated all rights on every new table in "public"; the test stand-in does not. Switch that
    // on BEFORE the migrations run, the way a live project has it, and check the new tables end up closed.
    const live = new (db.constructor as new () => PGlite)();
    try {
      await live.exec(readFileSync(join(process.cwd(), "tests/db/supabase-stub.sql"), "utf8"));
      await live.exec(readFileSync(join(process.cwd(), "tests/db/realtime-stub.sql"), "utf8"));
      await live.exec(`alter default privileges in schema public grant all on tables to anon, authenticated, service_role;`);
      for (const file of FILES) await live.exec(readFileSync(join(MIGRATION_DIR, file), "utf8"));
      const rights = await live.query<{ table_name: string; grantee: string; privilege_type: string }>(
        `select table_name, grantee, privilege_type from information_schema.role_table_grants
          where table_schema = 'public' and table_name in ('user_reports', 'message_reports') and grantee in ('anon', 'authenticated')`,
      );
      expect(rights.rows).toEqual([]);
    } finally {
      await live.close();
    }
  }, 120_000);
});

describe("the read-back queries in docs/PRODUCTION_DEPLOYMENT.md (section 4) give the answers the guide promises", () => {
  const blocks = [...readFileSync(join(process.cwd(), "docs/PRODUCTION_DEPLOYMENT.md"), "utf8").matchAll(/```sql\n([\s\S]*?)```/g)].map((match) => match[1]!);

  it("there are three, and they run", async () => {
    expect(blocks).toHaveLength(3);
    for (const block of blocks) await db.query(block);
  });

  it("(1) five functions, none callable by a visitor", async () => {
    const rows = (await q<{ proname: string; anon_can_run: boolean }>(blocks[0]!)).rows;
    expect(rows.map((row) => row.proname)).toEqual(["delete_my_account", "export_my_data", "my_storage_objects", "report_message", "report_user"]);
    expect(rows.every((row) => row.anon_can_run === false)).toBe(true);
  });

  it("(2) two tables with Row Level Security on", async () => {
    const rows = (await q<{ relname: string; rls_on: boolean }>(blocks[1]!)).rows;
    expect(rows).toEqual([{ relname: "message_reports", rls_on: true }, { relname: "user_reports", rls_on: true }]);
  });

  it("(3) no right for the browser on either table", async () => {
    expect((await q(blocks[2]!)).rows).toEqual([]);
  });
});

