/**
 * Tests migration 12 (stickers and GIFs) in an embedded Postgres, on top of the real
 * earlier migrations. Proves: the upgrade from migration 11 keeps every message and
 * every way of sending text working; a sticker is only one of the built-in list; a GIF
 * is only a GIPHY id with sane sizes (no address can be smuggled in); a sticker or GIF
 * is a whole message (no text, no files); who may send them; that they can be replied
 * to, reacted to, pinned and deleted but not edited; that deleting forgets which one it
 * was; and what lists and notifications say about them.
 * Does NOT prove anything about a live Supabase project (see harness.ts).
 */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { STICKER_IDS } from "@/lib/messaging/stickers";

import { MIGRATIONS, createDb, harness } from "./harness";

const BASE = [MIGRATIONS.profiles, MIGRATIONS.rooms, MIGRATIONS.friends, MIGRATIONS.invitations, MIGRATIONS.listening, MIGRATIONS.voice, MIGRATIONS.screen];

let db: PGlite;
const { asUser, errorCode, errorMessage, signUp, usernameOf } = harness(() => db);

let host: string;
let ana: string;
let ben: string;
let outsider: string;

beforeAll(async () => {
  db = await createDb([...BASE, MIGRATIONS.messaging, MIGRATIONS.stickersGifs]);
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

async function room3(): Promise<string> {
  const created = await q<{ id: string }>(host, `insert into public.rooms (host_id, name, category, is_private, music_source) values ($1, $2, 'Music', true, 'youtube') returning id`, [host, `Room ${Math.random().toString(16).slice(2, 8)}`]);
  const roomId = created.rows[0]!.id;
  for (const user of [ana, ben]) await db.query(`insert into public.room_members (room_id, user_id, role) values ($1, $2, 'member')`, [roomId, user]);
  return roomId;
}
async function befriend(a: string, b: string) {
  await q(a, `select public.send_friend_request($1)`, [await usernameOf(b)]);
  const incoming = await q<{ id: string; user_id: string }>(b, `select id, user_id from public.list_friendships() where kind = 'incoming'`);
  await q(b, `select public.respond_friend_request($1, true)`, [incoming.rows.find((r) => r.user_id === a)!.id]);
}
async function convo() {
  await befriend(ana, ben);
  return (await q<{ id: string }>(ana, `select public.get_or_create_conversation($1) as id`, [ben])).rows[0]!.id;
}

interface View {
  id: string;
  seq: number;
  kind: string;
  sticker: string | null;
  gif: { id: string; width: number; height: number; title: string | null } | null;
  body: string;
  deletedAt: string | null;
  replyTo: { preview: string } | null;
  reactions: { emoji: string }[];
  attachments: unknown[];
}
type Gif = Record<string, unknown>;
const GIF = { id: "3o7TKSjRrfIPjeiVyM", width: 480, height: 270, title: "Dancing cat" };

const sendRoomKind = (user: string, roomId: string, kind: string, sticker: string | null, gif: Gif | null, body = "", replyTo: string | null = null, files: string[] = []) =>
  q<{ v: View }>(user, `select public.send_room_message($1, $2, $3, $4::uuid[], $5, $6, $7::jsonb) as v`, [roomId, body, replyTo, files, kind, sticker, gif ? JSON.stringify(gif) : null]).then((r) => r.rows[0]!.v);
const sendSticker = (user: string, roomId: string, id: string, replyTo: string | null = null) => sendRoomKind(user, roomId, "sticker", id, null, "", replyTo);
const sendGif = (user: string, roomId: string, gif: Gif, replyTo: string | null = null) => sendRoomKind(user, roomId, "gif", null, gif, "", replyTo);
const sendText = (user: string, roomId: string, body: string) => q<{ v: View }>(user, `select public.send_room_message($1, $2) as v`, [roomId, body]).then((r) => r.rows[0]!.v);
const page = async (user: string, roomId: string) => (await q<{ v: { messages: View[] } }>(user, `select public.list_room_messages($1, null, 50) as v`, [roomId])).rows[0]!.v.messages;
const message = (p: Promise<unknown>) => errorMessage(() => p);

// ---------------------------------------------------------------------------
describe("upgrading a database that already has migration 11", () => {
  it("keeps every message and every way of sending text working", async () => {
    const old = await createDb([...BASE, MIGRATIONS.messaging]);
    try {
      const ownerQuery = <T extends object>(sql: string, params: unknown[] = []) => old.query<T>(sql, params);
      const makeUser = async (name: string) =>
        (await ownerQuery<{ id: string }>(`insert into auth.users (email, raw_user_meta_data) values ($1, $2::jsonb) returning id`, [`u${Math.random().toString(16).slice(2)}@example.com`, JSON.stringify({ full_name: name })])).rows[0]!.id;
      const u1 = await makeUser("Old One");
      const u2 = await makeUser("Old Two");
      const room = (await ownerQuery<{ id: string }>(`insert into public.rooms (host_id, name, category, is_private, music_source) values ($1, 'Old room', 'Music', true, 'youtube') returning id`, [u1])).rows[0]!.id;
      await ownerQuery(`insert into public.room_members (room_id, user_id, role) values ($1, $2, 'member')`, [room, u2]);
      const as = async <T,>(user: string, run: () => Promise<T>) => {
        await old.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${user}', false);`);
        try {
          return await run();
        } finally {
          await old.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
        }
      };
      await as(u1, () => old.query(`select public.send_room_message($1, 'written before the upgrade')`, [room]));
      await as(u2, () => old.query(`select public.send_room_message($1, 'me too')`, [room]));

      await old.exec(MIGRATIONS.stickersGifs);
      await old.exec(MIGRATIONS.stickersGifs); // and again: nothing changes

      const rows = await ownerQuery<{ kind: string; sticker_id: string | null; gif_id: string | null; body: string }>(`select kind, sticker_id, gif_id, body from public.messages order by seq`);
      expect(rows.rows).toEqual([
        { kind: "text", sticker_id: null, gif_id: null, body: "written before the upgrade" },
        { kind: "text", sticker_id: null, gif_id: null, body: "me too" },
      ]);
      const listed = await as(u2, () => old.query<{ v: { messages: View[] } }>(`select public.list_room_messages($1, null, 30) as v`, [room]));
      expect(listed.rows[0]!.v.messages.map((m) => [m.kind, m.sticker, m.gif, m.body])).toEqual([
        ["text", null, null, "written before the upgrade"],
        ["text", null, null, "me too"],
      ]);
      // a plain text send with the four values the app used before still works, by name as the app calls it
      await as(u1, () => old.query(`select public.send_room_message(p_room_id => $1, p_body => 'after the upgrade', p_reply_to => null, p_attachment_ids => '{}')`, [room]));
      // and there is exactly one send function of each kind (no leftover from migration 11)
      const count = await ownerQuery<{ n: number }>(`select count(*)::int as n from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('send_room_message', 'send_direct_message')`);
      expect(count.rows[0]?.n).toBe(2);
    } finally {
      await old.close();
    }
  });
});

describe("migration", () => {
  it("can be run again without errors or duplicate objects (idempotent)", async () => {
    await expect(db.exec(MIGRATIONS.stickersGifs)).resolves.toBeDefined();
    const constraints = await db.query<{ n: number }>(`select count(*)::int as n from pg_constraint where conrelid = 'public.messages'::regclass and conname in ('messages_kind_shape', 'messages_sticker_shape', 'messages_gif_shape')`);
    expect(constraints.rows[0]?.n).toBe(3);
  });

  it("lets signed-in people use the new sending functions, and nobody else", async () => {
    for (const fn of ["send_room_message(uuid, text, uuid, uuid[], text, text, jsonb)", "send_direct_message(uuid, text, uuid, uuid[], text, text, jsonb)"]) {
      expect((await db.query<{ ok: boolean }>(`select has_function_privilege('anon', 'public.${fn}', 'execute') as ok`)).rows[0]?.ok, `anon ${fn}`).toBe(false);
      expect((await db.query<{ ok: boolean }>(`select has_function_privilege('authenticated', 'public.${fn}', 'execute') as ok`)).rows[0]?.ok, `authenticated ${fn}`).toBe(true);
    }
    for (const fn of ["chat_sticker_allowed(text)", "chat_message_preview(text, text, boolean)", "chat_media_fields(text, text, jsonb)"]) {
      for (const role of ["anon", "authenticated"]) {
        expect((await db.query<{ ok: boolean }>(`select has_function_privilege('${role}', 'public.${fn}', 'execute') as ok`)).rows[0]?.ok, `${role} ${fn}`).toBe(false);
      }
    }
  });
});

// ---------------------------------------------------------------------------
describe("stickers", () => {
  it("sends every built-in sticker as a whole message from the real sender", async () => {
    const roomId = await room3();
    const people = [ana, ben, host];
    for (const [index, id] of STICKER_IDS.entries()) {
      const who = people[index % people.length]!;
      await db.query(`delete from public.chat_budget where user_id = $1`, [who]);
      const sent = await sendSticker(who, roomId, id);
      expect(sent).toMatchObject({ kind: "sticker", sticker: id, gif: null, body: "", attachments: [] });
    }
    expect((await page(ana, roomId)).length).toBe(STICKER_IDS.length);
  });

  it("refuses anything that is not on the built-in list", async () => {
    const roomId = await room3();
    for (const bad of ["", "nope", "YO", "yo ", "../yo", "yo;drop table messages", "yo'--", "x".repeat(31), "love-", "-love", "💩", null]) {
      expect(await message(sendSticker(ana, roomId, bad as string)), JSON.stringify(bad)).toContain("invalid_media");
    }
    expect(await page(ana, roomId)).toEqual([]);
  });

  it("is a whole message: no text and no files with it, and no GIF details", async () => {
    const roomId = await room3();
    expect(await message(sendRoomKind(ana, roomId, "sticker", "yo", null, "words"))).toContain("invalid_media");
    expect(await message(sendRoomKind(ana, roomId, "sticker", "yo", GIF))).toContain("invalid_media");
    expect(await message(sendRoomKind(ana, roomId, "sticker", null, null))).toContain("invalid_media");
    // a text message carrying sticker or GIF details is refused too, and an unknown kind
    expect(await message(sendRoomKind(ana, roomId, "text", "yo", null, "hi"))).toContain("invalid_media");
    expect(await message(sendRoomKind(ana, roomId, "text", null, GIF, "hi"))).toContain("invalid_media");
    expect(await message(sendRoomKind(ana, roomId, "video", null, null, "hi"))).toContain("invalid_media");
    expect(await message(sendRoomKind(ana, roomId, null as unknown as string, null, null, "hi"))).toBeTruthy();
    expect(await page(ana, roomId)).toEqual([]);
  });

  it("still refuses an empty text message, in a room and in a private conversation", async () => {
    const roomId = await room3();
    expect(await message(sendText(ana, roomId, ""))).toContain("empty_message");
    expect(await message(sendText(ana, roomId, "  \n "))).toContain("empty_message");
    const id = await convo();
    expect(await message(q(ana, `select public.send_direct_message($1, '')`, [id]))).toContain("empty_message");
  });

  it("never shows what a deleted row used to be, even if the row still held it", async () => {
    const roomId = await room3();
    const sticker = await sendSticker(ana, roomId, "fire");
    const gif = await sendGif(ana, roomId, GIF);
    await db.query(`update public.messages set deleted_at = now() where id = any ($1::uuid[])`, [[sticker.id, gif.id]]); // marked deleted, content left in place
    const shown = await page(ben, roomId);
    for (const id of [sticker.id, gif.id]) {
      expect(shown.find((m) => m.id === id)).toMatchObject({ sticker: null, gif: null, body: "" });
    }
  });

  it("follows the same rules as any message: members only, open rooms only, replies in the same room, rate limit", async () => {
    const roomId = await room3();
    expect(await message(sendSticker(outsider, roomId, "yo"))).toContain("not_allowed");
    const first = await sendText(ana, roomId, "a question");
    const reply = await sendSticker(ben, roomId, "ok", first.id);
    expect(reply.replyTo).toMatchObject({ preview: "a question" });
    const otherRoom = await room3();
    expect(await message(sendSticker(ben, otherRoom, "ok", first.id))).toContain("invalid_reply");
    for (let i = 0; i < 29; i += 1) await sendSticker(ana, roomId, "lol"); // 30 in all with the question above
    expect(await message(sendSticker(ana, roomId, "lol"))).toContain("rate_limited");
    await q(host, `select public.close_room($1)`, [roomId]);
    expect(await message(sendSticker(host, roomId, "yo"))).toContain("room_closed");
  });

  it("can be replied to, reacted to, pinned and deleted, but not edited", async () => {
    const roomId = await room3();
    const sticker = await sendSticker(ana, roomId, "fire");
    const answer = await sendText(ben, roomId, "nice one");
    const withReply = await q<{ v: View }>(host, `select public.send_room_message($1, 'ha', $2) as v`, [roomId, sticker.id]);
    expect(withReply.rows[0]!.v.replyTo).toMatchObject({ preview: "Sent a sticker" });
    const reacted = await q<{ v: { added: boolean } }>(ben, `select public.toggle_reaction($1, '🔥') as v`, [sticker.id]);
    expect(reacted.rows[0]!.v.added).toBe(true);
    await q(host, `select public.pin_message($1, true)`, [sticker.id]);
    expect((await page(ben, roomId)).find((m) => m.id === sticker.id)).toMatchObject({ kind: "sticker", sticker: "fire", reactions: [{ emoji: "🔥" }] });
    expect(await message(q(ana, `select public.edit_message($1, 'words')`, [sticker.id]))).toContain("not_editable");
    expect(await message(q(ana, `select public.edit_message($1, 'words')`, [answer.id]))).toContain("not_allowed"); // someone else's text, as before
    expect(answer.kind).toBe("text");
  });

  it("is forgotten when deleted: the row keeps no sticker, the readers see a deleted marker", async () => {
    const roomId = await room3();
    const sticker = await sendSticker(ana, roomId, "dance");
    await q(ana, `select public.delete_message($1)`, [sticker.id]);
    const row = await db.query<{ kind: string; sticker_id: string | null; deleted_at: string | null }>(`select kind, sticker_id, deleted_at from public.messages where id = $1`, [sticker.id]);
    expect(row.rows[0]).toMatchObject({ kind: "sticker", sticker_id: null });
    expect(row.rows[0]!.deleted_at).not.toBeNull();
    const shown = (await page(ben, roomId)).find((m) => m.id === sticker.id)!;
    expect(shown).toMatchObject({ sticker: null, gif: null, body: "" });
    expect(shown.deletedAt).not.toBeNull();
  });

  it("says 'Sent a sticker' in notifications, and in a conversation list", async () => {
    const roomId = await room3();
    await sendSticker(ana, roomId, "love");
    const forBen = await q<{ v: { items: { preview: string; kind: string }[] } }>(ben, `select public.list_notifications(10, null) as v`);
    expect(forBen.rows[0]!.v.items[0]).toMatchObject({ kind: "room_message", preview: "Sent a sticker" });
    const id = await convo();
    await q<{ v: View }>(ana, `select public.send_direct_message($1, '', null, '{}', 'sticker', 'hype', null) as v`, [id]);
    const list = await q<{ v: { lastMessage: { preview: string } }[] }>(ben, `select public.list_conversations(null, 50) as v`);
    expect(list.rows[0]!.v[0]!.lastMessage.preview).toBe("Sent a sticker");
  });

  it("works in private conversations between friends only", async () => {
    const id = await convo();
    const sent = await q<{ v: View }>(ana, `select public.send_direct_message($1, '', null, '{}', 'sticker', 'thanks', null) as v`, [id]);
    expect(sent.rows[0]!.v).toMatchObject({ kind: "sticker", sticker: "thanks" });
    expect(await message(q(outsider, `select public.send_direct_message($1, '', null, '{}', 'sticker', 'thanks', null)`, [id]))).toContain("not_allowed");
    await db.query(`delete from public.friendships`);
    expect(await message(q(ana, `select public.send_direct_message($1, '', null, '{}', 'sticker', 'thanks', null)`, [id]))).toContain("not_friends");
  });
});

// ---------------------------------------------------------------------------
describe("GIFs", () => {
  it("stores only the id, the size and a short title, and shows exactly that", async () => {
    const roomId = await room3();
    const sent = await sendGif(ana, roomId, GIF);
    expect(sent).toMatchObject({ kind: "gif", sticker: null, body: "", gif: { id: GIF.id, width: 480, height: 270, title: "Dancing cat" } });
    expect(Object.keys(sent.gif!).sort()).toEqual(["height", "id", "title", "width"]);
    expect((await page(ben, roomId))[0]!.gif).toEqual(sent.gif);
  });

  it("cannot carry an address: anything but a plain id is refused, and extra fields are dropped", async () => {
    const roomId = await room3();
    const badIds = ["", "abc", "x".repeat(41), "has space1", "a/b/c/d/e", "../../etc", "https://evil.example/x.gif", "id.with.dots", "id;drop", "ÅÅÅÅÅÅ", 12345678, null, { a: 1 }];
    for (const id of badIds) {
      expect(await message(sendGif(ana, roomId, { ...GIF, id })), JSON.stringify(id)).toContain("invalid_media");
    }
    const sneaky = await sendGif(ana, roomId, { ...GIF, url: "https://evil.example/tracker.gif", src: "javascript:alert(1)", extra: { deep: true } });
    expect(Object.keys(sneaky.gif!).sort()).toEqual(["height", "id", "title", "width"]);
    const stored = await db.query<{ gif_id: string }>(`select gif_id from public.messages where id = $1`, [sneaky.id]);
    expect(stored.rows[0]?.gif_id).toBe(GIF.id);
    const columns = await db.query<{ column_name: string }>(`select column_name from information_schema.columns where table_schema = 'public' and table_name = 'messages' and column_name ilike '%url%'`);
    expect(columns.rows).toEqual([]); // there is nowhere to store an address
  });

  it("checks the size, rounds it, and refuses nonsense", async () => {
    const roomId = await room3();
    for (const bad of [{ width: 0, height: 100 }, { width: 100, height: 0 }, { width: 2001, height: 10 }, { width: 10, height: 2001 }, { width: -5, height: 10 }, { width: "480", height: 270 }, { width: null, height: 270 }, { width: undefined }, { height: undefined }]) {
      expect(await message(sendGif(ana, roomId, { ...GIF, ...bad })), JSON.stringify(bad)).toContain("invalid_media");
    }
    const rounded = await sendGif(ana, roomId, { ...GIF, width: 479.6, height: 270.2 });
    expect(rounded.gif).toMatchObject({ width: 480, height: 270 });
    expect(await sendGif(host, roomId, { ...GIF, width: 2000, height: 1 })).toBeDefined();
    expect(await message(sendRoomKind(ana, roomId, "gif", null, "not an object" as unknown as Gif))).toBeTruthy();
    expect(await message(sendRoomKind(ana, roomId, "gif", null, null))).toContain("invalid_media");
    expect(await message(sendRoomKind(ana, roomId, "gif", null, [GIF] as unknown as Gif))).toContain("invalid_media");
  });

  it("cleans the title: one line, no control or direction characters, at most 100, or none", async () => {
    const roomId = await room3();
    const messy = await sendGif(ana, roomId, { ...GIF, title: "  Dancing \u0001‮\n\n cat\t  GIF  " });
    expect(messy.gif!.title).toBe("Dancing cat GIF");
    expect((await sendGif(host, roomId, { ...GIF, title: "x".repeat(300) })).gif!.title).toHaveLength(100);
    expect((await sendGif(host, roomId, { ...GIF, title: "   " })).gif!.title).toBeNull();
    expect((await sendGif(host, roomId, { ...GIF, title: 42 })).gif!.title).toBeNull();
    const { title: _unused, ...withoutTitle } = GIF;
    expect(_unused).toBeTruthy();
    expect((await sendGif(host, roomId, withoutTitle)).gif!.title).toBeNull();
  });

  it("is a whole message too, with the same rules and the same notices", async () => {
    const roomId = await room3();
    expect(await message(sendRoomKind(ana, roomId, "gif", null, GIF, "caption"))).toContain("invalid_media");
    expect(await message(sendRoomKind(ana, roomId, "gif", "yo", GIF))).toContain("invalid_media");
    expect(await message(sendGif(outsider, roomId, GIF))).toContain("not_allowed");
    const sent = await sendGif(ana, roomId, GIF);
    const reply = await q<{ v: View }>(ben, `select public.send_room_message($1, 'lol', $2) as v`, [roomId, sent.id]);
    expect(reply.rows[0]!.v.replyTo).toMatchObject({ preview: "Sent a GIF" });
    const notes = await q<{ v: { items: { preview: string }[] } }>(ben, `select public.list_notifications(10, null) as v`);
    expect(notes.rows[0]!.v.items[0]!.preview).toBe("Sent a GIF");
    expect(await message(q(ana, `select public.edit_message($1, 'words')`, [sent.id]))).toContain("not_editable");
    const announced = await db.query<{ new_row: { message: { kind: string; gif: { id: string } } } }>(`select new_row from realtime.sent where topic = $1 and event = 'message' order by id limit 1`, [`chat:room:${roomId}`]);
    expect(announced.rows[0]!.new_row.message).toMatchObject({ kind: "gif", gif: { id: GIF.id } });
  });

  it("is forgotten when deleted", async () => {
    const roomId = await room3();
    const sent = await sendGif(ana, roomId, GIF);
    await q(host, `select public.delete_message($1)`, [sent.id]); // a moderator may delete it
    const row = await db.query<{ gif_id: string | null; gif_width: number | null; gif_title: string | null }>(`select gif_id, gif_width, gif_title from public.messages where id = $1`, [sent.id]);
    expect(row.rows[0]).toEqual({ gif_id: null, gif_width: null, gif_title: null });
    expect((await page(ben, roomId))[0]).toMatchObject({ gif: null, sticker: null, body: "" });
  });

  it("works in private conversations between friends", async () => {
    const id = await convo();
    const sent = await q<{ v: View }>(ana, `select public.send_direct_message($1, '', null, '{}', 'gif', null, $2::jsonb) as v`, [id, JSON.stringify(GIF)]);
    expect(sent.rows[0]!.v).toMatchObject({ kind: "gif", gif: { id: GIF.id } });
    const list = await q<{ v: { lastMessage: { preview: string } }[] }>(ben, `select public.list_conversations(null, 50) as v`);
    expect(list.rows[0]!.v[0]!.lastMessage.preview).toBe("Sent a GIF");
  });
});

// ---------------------------------------------------------------------------
describe("the table itself", () => {
  const insert = (fields: string, values: unknown[]) =>
    errorCode(() => db.query(`insert into public.messages (sender_id, room_id, ${fields}) select $1, r.id, ${values.map((_, i) => `$${i + 2}`).join(", ")} from public.rooms r limit 1`, [ana, ...values]));

  it("refuses rows that are not one of the three shapes, even from the owner", async () => {
    await room3();
    expect(await insert("kind, sticker_id, body", ["sticker", "yo", "text with it"])).toBe("23514"); // a sticker with text
    expect(await insert("kind, body", ["sticker", ""])).toBe("23514"); // a sticker with no sticker
    expect(await insert("kind, body", ["gif", ""])).toBe("23514"); // a GIF with no GIF
    expect(await insert("kind, sticker_id, body", ["text", "yo", "hi"])).toBe("23514"); // text carrying a sticker
    expect(await insert("kind, gif_id, gif_width, gif_height, body", ["text", GIF.id, 10, 10, "hi"])).toBe("23514");
    expect(await insert("kind, sticker_id, gif_id, gif_width, gif_height, body", ["sticker", "yo", GIF.id, 10, 10, ""])).toBe("23514");
    expect(await insert("kind, body", ["video", "hi"])).toBe("23514");
    expect(await insert("kind, sticker_id, body", ["sticker", "Not Valid", ""])).toBe("23514");
    expect(await insert("kind, gif_id, gif_width, gif_height, body", ["gif", "bad id!", 10, 10, ""])).toBe("23514");
    expect(await insert("kind, gif_id, gif_width, gif_height, body", ["gif", GIF.id, 0, 10, ""])).toBe("23514");
    expect(await insert("kind, gif_id, gif_width, gif_height, body", ["gif", GIF.id, 2001, 10, ""])).toBe("23514");
    expect(await insert("kind, gif_id, gif_width, gif_height, body", ["gif", GIF.id, 10, 2001, ""])).toBe("23514");
    expect(await insert("kind, gif_id, gif_width, gif_height, gif_title, body", ["gif", GIF.id, 10, 10, "x".repeat(101), ""])).toBe("23514");
    expect(await insert("kind, sticker_id, body", ["sticker", "yo", ""])).toBeNull();
    expect(await insert("kind, gif_id, gif_width, gif_height, body", ["gif", GIF.id, 10, 10, ""])).toBeNull();
  });

  it("keeps every older message valid: text messages still need no sticker and no GIF", async () => {
    await room3();
    expect(await insert("body", ["a plain message"])).toBeNull();
  });
});
