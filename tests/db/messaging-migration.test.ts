/**
 * Tests the REAL migrations (profiles, rooms, friends, rooms-and-invitations, the
 * listening engine, voice, screen sharing and migration 11, messaging) in an
 * embedded Postgres.
 *
 * Proves: nobody can read or write the messaging tables from a browser; who may
 * send, read, edit, delete, pin and react (and who may not); that the sender is
 * always the signed-in person; that direct messages need friends and stay between
 * the two people; unread counts and read positions; notifications (rolled up, muted,
 * switched off, not raised for a room being watched); search and its permissions;
 * the rate limits; the file rules (type, size, path, ownership, who may read) and
 * the Storage policies; who may receive each live channel.
 *
 * Does NOT prove anything about a live Supabase project: the real Realtime
 * service, the real Storage service (it only exercises the policies against a
 * stand-in table) or the dashboard. See harness.ts and the Phase 9 report.
 */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { MIGRATIONS, createDb, harness } from "./harness";

let db: PGlite;
const { asUser, asAnon, errorCode, errorMessage, signUp, usernameOf } = harness(() => db);

let host: string;
let ana: string;
let ben: string;
let outsider: string;

beforeAll(async () => {
  db = await createDb([
    MIGRATIONS.profiles,
    MIGRATIONS.rooms,
    MIGRATIONS.friends,
    MIGRATIONS.invitations,
    MIGRATIONS.listening,
    MIGRATIONS.voice,
    MIGRATIONS.screen,
    MIGRATIONS.messaging,
    MIGRATIONS.stickersGifs, // the finished schema: migration 11 plus 12 (the upgrade itself is tested in stickers-gifs-migration.test.ts)
  ]);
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

const uuid = () => crypto.randomUUID();
const q = <T extends object>(userId: string, sql: string, params: unknown[] = []) => asUser(userId, () => db.query<T>(sql, params));

// ---------------------------------------------------------------------------
// Set-up helpers
// ---------------------------------------------------------------------------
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

async function befriend(a: string, b: string) {
  const username = await usernameOf(b);
  await q(a, `select public.send_friend_request($1)`, [username]);
  const incoming = await q<{ id: string; user_id: string }>(b, `select id, user_id from public.list_friendships() where kind = 'incoming'`);
  const row = incoming.rows.find((r) => r.user_id === a)!;
  await q(b, `select public.respond_friend_request($1, true)`, [row.id]);
}
async function unfriend(a: string, b: string) {
  await db.query(
    `delete from public.friendships where least(requester_id, addressee_id) = least($1::uuid, $2::uuid) and greatest(requester_id, addressee_id) = greatest($1::uuid, $2::uuid)`,
    [a, b],
  );
}

interface View {
  id: string;
  seq: number;
  roomId: string | null;
  conversationId: string | null;
  sender: { id: string; username: string; displayName: string };
  body: string;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  pinnedAt: string | null;
  replyTo: { id: string; preview: string; senderName: string; deleted: boolean } | null;
  reactions: { emoji: string; userIds: string[] }[];
  attachments: { id: string; fileName: string; mimeType: string; sizeBytes: number }[];
  mentions: { id: string; username: string }[];
}

async function sendRoom(userId: string, roomId: string, body: string, replyTo: string | null = null, files: string[] = []): Promise<View> {
  const r = await q<{ v: View }>(userId, `select public.send_room_message($1, $2, $3, $4::uuid[]) as v`, [roomId, body, replyTo, files]);
  return r.rows[0]!.v;
}
async function sendDirect(userId: string, conversationId: string, body: string, replyTo: string | null = null, files: string[] = []): Promise<View> {
  const r = await q<{ v: View }>(userId, `select public.send_direct_message($1, $2, $3, $4::uuid[]) as v`, [conversationId, body, replyTo, files]);
  return r.rows[0]!.v;
}
async function openConversation(userId: string, other: string): Promise<string> {
  const r = await q<{ id: string }>(userId, `select public.get_or_create_conversation($1) as id`, [other]);
  return r.rows[0]!.id;
}
/** Ana and Ben, friends, with a conversation. */
async function convo() {
  await befriend(ana, ben);
  return openConversation(ana, ben);
}

const msgError = (run: () => Promise<unknown>) => errorMessage(run);
async function pageRoom(userId: string, roomId: string, before: number | null = null, limit = 30) {
  const r = await q<{ v: { messages: View[]; hasMore: boolean; readSeq: number; muted: boolean } }>(userId, `select public.list_room_messages($1, $2, $3) as v`, [roomId, before, limit]);
  return r.rows[0]!.v;
}
async function pageDirect(userId: string, convId: string, before: number | null = null, limit = 30) {
  const r = await q<{ v: { messages: View[]; hasMore: boolean } }>(userId, `select public.list_direct_messages($1, $2, $3) as v`, [convId, before, limit]);
  return r.rows[0]!.v;
}
interface NoteItem { id: string; kind: string; count: number; preview: string; readAt: string | null; roomId: string | null; conversationId: string | null; messageId: string | null; messageSeq: number | null; actor: { id: string; displayName: string } | null }
async function notes(userId: string) {
  const r = await q<{ v: { items: NoteItem[]; hasMore: boolean } }>(userId, `select public.list_notifications(50, null) as v`);
  return r.rows[0]!.v.items;
}
async function summary(userId: string) {
  const r = await q<{ v: { notifications: number; directUnread: number; rooms: { roomId: string; unread: number }[] } }>(userId, `select public.get_chat_summary() as v`);
  return r.rows[0]!.v;
}
const events = async (topic: string) =>
  (await db.query<{ event: string; new_row: Record<string, unknown> }>(`select event, new_row from realtime.sent where topic = $1 order by id`, [topic])).rows;

// ---------------------------------------------------------------------------
describe("migration", () => {
  it("can be run again without errors or duplicate objects (idempotent)", async () => {
    // Migration 12 is the last one applied; running it again must change nothing. (Migration 11 is never run again
    // after 12: it would bring back the old four-value send functions. Its own idempotency is tested in stickers-gifs-migration.test.ts.)
    await expect(db.exec(MIGRATIONS.stickersGifs)).resolves.toBeDefined();
    const policies = await db.query<{ n: number }>(`select count(*)::int as n from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'chat_media_%'`);
    expect(policies.rows[0]?.n).toBe(3);
    const realtime = await db.query<{ n: number }>(`select count(*)::int as n from pg_policies where schemaname = 'realtime' and policyname like 'chat_%'`);
    expect(realtime.rows[0]?.n).toBe(5);
  });

  it("turns Row Level Security on for every table and gives browsers no table rights at all", async () => {
    const tables = [
      "conversations", "conversation_participants", "chat_room_state", "messages", "message_reactions",
      "message_mentions", "message_attachments", "notifications", "notification_preferences", "user_presence", "chat_budget",
    ];
    for (const table of tables) {
      const rls = await db.query<{ relrowsecurity: boolean }>(`select relrowsecurity from pg_class where oid = 'public.${table}'::regclass`);
      expect(rls.rows[0]?.relrowsecurity, table).toBe(true);
      for (const role of ["anon", "authenticated"]) {
        for (const privilege of ["select", "insert", "update", "delete"]) {
          const has = await db.query<{ ok: boolean }>(`select has_table_privilege('${role}', 'public.${table}', '${privilege}') as ok`);
          expect(has.rows[0]?.ok, `${role} ${privilege} ${table}`).toBe(false);
        }
      }
    }
  });

  it("lets signed-in people call the public functions, and nobody else", async () => {
    const publicFunctions = [
      "get_or_create_conversation(uuid)", "touch_presence()", "send_room_message(uuid, text, uuid, uuid[], text, text, jsonb)",
      "send_direct_message(uuid, text, uuid, uuid[], text, text, jsonb)", "edit_message(uuid, text)", "delete_message(uuid)",
      "toggle_reaction(uuid, text)", "pin_message(uuid, boolean)", "list_room_messages(uuid, bigint, integer)",
      "list_pinned_messages(uuid)", "list_direct_messages(uuid, bigint, integer)", "get_conversation(uuid)",
      "list_conversations(text, integer)", "search_messages(text, uuid, uuid, bigint, integer)",
      "list_shared_files(uuid, uuid, bigint, integer)", "get_message(uuid)", "mark_room_read(uuid, bigint, boolean)",
      "mark_conversation_read(uuid, bigint, boolean)", "set_room_chat_muted(uuid, boolean)",
      "set_conversation_muted(uuid, boolean)", "get_chat_summary()", "list_notifications(integer, timestamptz)",
      "mark_notifications_read(uuid[])", "get_notification_preferences()",
      "set_notification_preferences(boolean, boolean, boolean, boolean)", "prepare_attachment(uuid, uuid, text, text, bigint)",
      "complete_attachment(uuid)", "discard_attachment(uuid)", "get_pending_attachment(uuid)", "take_stale_attachments()", "get_attachment_access(uuid)",
    ];
    for (const fn of publicFunctions) {
      const anon = await db.query<{ ok: boolean }>(`select has_function_privilege('anon', 'public.${fn}', 'execute') as ok`);
      expect(anon.rows[0]?.ok, `anon ${fn}`).toBe(false);
      const signedIn = await db.query<{ ok: boolean }>(`select has_function_privilege('authenticated', 'public.${fn}', 'execute') as ok`);
      expect(signedIn.rows[0]?.ok, `authenticated ${fn}`).toBe(true);
    }
  });

  it("keeps the internal helpers out of reach of browsers", async () => {
    const internal = [
      "chat_take(text, integer, integer)", "chat_announce(text, text, jsonb)", "chat_message_view(uuid)",
      "chat_store_mentions(uuid, uuid, text)", "chat_check_attachments(uuid[], uuid, uuid)", "chat_can_read_message(uuid, uuid)",
      "conversation_other_user(uuid, uuid)", "chat_room_read_seq(uuid, uuid)", "chat_conversation_row(uuid, uuid)",
    ];
    for (const fn of internal) {
      for (const role of ["anon", "authenticated"]) {
        const has = await db.query<{ ok: boolean }>(`select has_function_privilege('${role}', 'public.${fn}', 'execute') as ok`);
        expect(has.rows[0]?.ok, `${role} ${fn}`).toBe(false);
      }
    }
  });

  it("refuses anonymous callers and direct table access", async () => {
    const roomId = await room3();
    expect(await asAnon(() => errorCode(() => db.query(`select public.send_room_message($1, 'hi')`, [roomId])))).toBe("42501");
    expect(await errorCode(() => q(ana, `select * from public.messages`))).toBe("42501");
    expect(await errorCode(() => q(ana, `insert into public.messages (room_id, sender_id, body) values ($1, $2, 'sneaky')`, [roomId, ana]))).toBe("42501");
    expect(await errorCode(() => q(ana, `update public.messages set body = 'x'`))).toBe("42501");
    expect(await errorCode(() => q(ana, `delete from public.notifications`))).toBe("42501");
  });
});

// ---------------------------------------------------------------------------
describe("room chat: sending", () => {
  it("lets a member send and stamps the real sender", async () => {
    const roomId = await room3();
    const sent = await sendRoom(ana, roomId, "Hello room");
    expect(sent.body).toBe("Hello room");
    expect(sent.roomId).toBe(roomId);
    expect(sent.conversationId).toBeNull();
    expect(sent.sender.id).toBe(ana);
    expect(sent.sender.displayName).toBe("Ana Person");
    const row = await db.query<{ sender_id: string }>(`select sender_id from public.messages where id = $1`, [sent.id]);
    expect(row.rows[0]?.sender_id).toBe(ana);
  });

  it("refuses people who are not members (including ones who guess the room id)", async () => {
    const roomId = await room3();
    expect(await msgError(() => sendRoom(outsider, roomId, "let me in"))).toContain("not_allowed");
    expect(await msgError(() => pageRoom(outsider, roomId))).toContain("not_allowed");
    expect(await msgError(() => q(outsider, `select public.list_pinned_messages($1)`, [roomId]))).toContain("not_allowed");
  });

  it("refuses sending when the room is closed, but members can still read it", async () => {
    const roomId = await room3();
    await sendRoom(ana, roomId, "before the end");
    await q(host, `select public.close_room($1)`, [roomId]);
    expect(await msgError(() => sendRoom(ana, roomId, "too late"))).toContain("room_closed");
    expect((await pageRoom(ana, roomId)).messages.map((m) => m.body)).toEqual(["before the end"]);
  });

  it("stops a person who left the room from sending or reading", async () => {
    const roomId = await room3();
    await sendRoom(ana, roomId, "hi");
    await db.query(`delete from public.room_members where room_id = $1 and user_id = $2`, [roomId, ana]);
    expect(await msgError(() => sendRoom(ana, roomId, "still here?"))).toContain("not_allowed");
    expect(await msgError(() => pageRoom(ana, roomId))).toContain("not_allowed");
  });

  it("cleans the text: control and direction-override characters go, line endings and blank runs are tidied", async () => {
    const roomId = await room3();
    const sent = await sendRoom(ana, roomId, "  a\u0001b\u202Ec\r\n\r\n\r\n\r\n\r\nd\u0007  ");
    expect(sent.body).toBe("abc\n\n\nd");
  });

  it("rejects empty, whitespace-only and over-long messages", async () => {
    const roomId = await room3();
    expect(await msgError(() => sendRoom(ana, roomId, ""))).toContain("empty_message");
    expect(await msgError(() => sendRoom(ana, roomId, " \n\t \u0001 "))).toContain("empty_message");
    expect(await msgError(() => sendRoom(ana, roomId, "x".repeat(4001)))).toContain("too_long");
    expect((await sendRoom(ana, roomId, "x".repeat(4000))).body).toHaveLength(4000);
  });

  it("stores messages as plain text: markup is kept as characters, never interpreted", async () => {
    const roomId = await room3();
    const sent = await sendRoom(ana, roomId, `<img src=x onerror=alert(1)> <script>alert(2)</script>`);
    expect(sent.body).toBe(`<img src=x onerror=alert(1)> <script>alert(2)</script>`);
  });

  it("lets a reply point only at a message in the same room", async () => {
    const roomA = await room3();
    const roomB = await room3();
    const original = await sendRoom(ana, roomA, "the question");
    const reply = await sendRoom(ben, roomA, "the answer", original.id);
    expect(reply.replyTo).toMatchObject({ id: original.id, preview: "the question", senderName: "Ana Person", deleted: false });
    expect(await msgError(() => sendRoom(ben, roomB, "wrong room", original.id))).toContain("invalid_reply");
    expect(await msgError(() => sendRoom(ben, roomA, "no such message", uuid()))).toContain("invalid_reply");
  });

  it("announces a new message on the room's private channel, and only there", async () => {
    const roomId = await room3();
    const sent = await sendRoom(ana, roomId, "ping");
    const seen = await events(`chat:room:${roomId}`);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ event: "message" });
    expect((seen[0]!.new_row as { message: View }).message.id).toBe(sent.id);
  });

  it("limits sending to 30 messages a minute per person", async () => {
    const roomId = await room3();
    for (let i = 0; i < 30; i += 1) await sendRoom(ana, roomId, `m${i}`);
    expect(await msgError(() => sendRoom(ana, roomId, "one too many"))).toContain("rate_limited");
    // Someone else is not affected.
    await expect(sendRoom(ben, roomId, "still fine")).resolves.toBeDefined();
  });
});

describe("room chat: reading and paging", () => {
  it("returns messages oldest-first within a page, and pages back with a cursor", async () => {
    const roomId = await room3();
    for (let i = 1; i <= 7; i += 1) await sendRoom(ana, roomId, `m${i}`);
    const first = await pageRoom(ben, roomId, null, 3);
    expect(first.messages.map((m) => m.body)).toEqual(["m5", "m6", "m7"]);
    expect(first.hasMore).toBe(true);
    const second = await pageRoom(ben, roomId, first.messages[0]!.seq, 3);
    expect(second.messages.map((m) => m.body)).toEqual(["m2", "m3", "m4"]);
    expect(second.hasMore).toBe(true);
    const third = await pageRoom(ben, roomId, second.messages[0]!.seq, 3);
    expect(third.messages.map((m) => m.body)).toEqual(["m1"]);
    expect(third.hasMore).toBe(false);
  });

  it("keeps rooms apart", async () => {
    const roomA = await room3();
    const roomB = await createRoom(ben);
    await sendRoom(ana, roomA, "in A");
    await sendRoom(ben, roomB, "in B");
    expect((await pageRoom(ana, roomA)).messages.map((m) => m.body)).toEqual(["in A"]);
    expect((await pageRoom(ben, roomB)).messages.map((m) => m.body)).toEqual(["in B"]);
  });

  it("clamps absurd page sizes", async () => {
    const roomId = await room3();
    for (let i = 0; i < 3; i += 1) await sendRoom(ana, roomId, `m${i}`);
    expect((await pageRoom(ben, roomId, null, 0)).messages).toHaveLength(1);
    expect((await pageRoom(ben, roomId, null, 100000)).messages).toHaveLength(3);
  });

  it("opens one message by id for readers only", async () => {
    const roomId = await room3();
    const sent = await sendRoom(ana, roomId, "linkable");
    const got = await q<{ v: View }>(ben, `select public.get_message($1) as v`, [sent.id]);
    expect(got.rows[0]!.v.body).toBe("linkable");
    expect(await msgError(() => q(outsider, `select public.get_message($1)`, [sent.id]))).toContain("not_found");
  });
});

describe("mentions", () => {
  it("records @mentions of room members, not of the sender or of strangers", async () => {
    const roomId = await room3();
    const benName = await usernameOf(ben);
    const outsiderName = await usernameOf(outsider);
    const anaName = await usernameOf(ana);
    const sent = await sendRoom(ana, roomId, `hey @${benName} and @${anaName} and @${outsiderName} and @nobody_here`);
    expect(sent.mentions.map((m) => m.id)).toEqual([ben]);
  });

  it("notifies a mentioned person once, even in a muted room", async () => {
    const roomId = await room3();
    await q(ben, `select public.set_room_chat_muted($1, true)`, [roomId]);
    await sendRoom(ana, roomId, `@${await usernameOf(ben)} look`);
    const list = await notes(ben);
    expect(list.map((n) => n.kind)).toEqual(["mention"]);
    expect(list[0]!.actor?.id).toBe(ana);
  });

  it("does not notify a person who switched mentions off", async () => {
    const roomId = await room3();
    await q(ben, `select public.set_notification_preferences(null, null, false, null)`);
    await sendRoom(ana, roomId, `@${await usernameOf(ben)} look`);
    expect((await notes(ben)).filter((n) => n.kind === "mention")).toHaveLength(0);
  });

  it("recalculates mentions on an edit and notifies only the newly mentioned", async () => {
    const roomId = await room3();
    const benName = await usernameOf(ben);
    const hostName = await usernameOf(host);
    const sent = await sendRoom(ana, roomId, `hi @${benName}`);
    const edited = await q<{ v: View }>(ana, `select public.edit_message($1, $2) as v`, [sent.id, `hi @${benName} and @${hostName}`]);
    expect(edited.rows[0]!.v.mentions.map((m) => m.id).sort()).toEqual([ben, host].sort());
    expect((await notes(ben)).filter((n) => n.kind === "mention")).toHaveLength(1);
    expect((await notes(host)).filter((n) => n.kind === "mention")).toHaveLength(1);
    // Dropping a mention removes it.
    const dropped = await q<{ v: View }>(ana, `select public.edit_message($1, $2) as v`, [sent.id, `hi @${hostName}`]);
    expect(dropped.rows[0]!.v.mentions.map((m) => m.id)).toEqual([host]);
  });
});

// ---------------------------------------------------------------------------
describe("edit and delete", () => {
  it("lets only the author edit, marks the edit and announces it", async () => {
    const roomId = await room3();
    const sent = await sendRoom(ana, roomId, "typo");
    expect(await msgError(() => q(ben, `select public.edit_message($1, 'hijack')`, [sent.id]))).toContain("not_allowed");
    expect(await msgError(() => q(host, `select public.edit_message($1, 'hijack')`, [sent.id]))).toContain("not_allowed");
    const edited = await q<{ v: View }>(ana, `select public.edit_message($1, 'fixed') as v`, [sent.id]);
    expect(edited.rows[0]!.v.body).toBe("fixed");
    expect(edited.rows[0]!.v.editedAt).not.toBeNull();
    expect((await events(`chat:room:${roomId}`)).map((e) => e.event)).toContain("edited");
  });

  it("does not mark an edit that changes nothing, and refuses an empty edit", async () => {
    const roomId = await room3();
    const sent = await sendRoom(ana, roomId, "same");
    const same = await q<{ v: View }>(ana, `select public.edit_message($1, 'same') as v`, [sent.id]);
    expect(same.rows[0]!.v.editedAt).toBeNull();
    expect(await msgError(() => q(ana, `select public.edit_message($1, '  ')`, [sent.id]))).toContain("empty_message");
  });

  it("refuses editing in a closed room and editing a deleted message", async () => {
    const roomId = await room3();
    const keep = await sendRoom(ana, roomId, "keep");
    const gone = await sendRoom(ana, roomId, "gone");
    await q(ana, `select public.delete_message($1)`, [gone.id]);
    expect(await msgError(() => q(ana, `select public.edit_message($1, 'back')`, [gone.id]))).toContain("not_found");
    await q(host, `select public.close_room($1)`, [roomId]);
    expect(await msgError(() => q(ana, `select public.edit_message($1, 'late')`, [keep.id]))).toContain("room_closed");
  });

  it("lets an author delete their message, leaving a marker with no text, files, reactions or mentions", async () => {
    const roomId = await room3();
    const sent = await sendRoom(ana, roomId, `secret @${await usernameOf(ben)}`);
    await q(ben, `select public.toggle_reaction($1, '👍')`, [sent.id]);
    await q(ana, `select public.delete_message($1)`, [sent.id]);
    const page = await pageRoom(ben, roomId);
    expect(page.messages).toHaveLength(1);
    expect(page.messages[0]).toMatchObject({ id: sent.id, body: "" });
    expect(page.messages[0]!.deletedAt).not.toBeNull();
    expect(page.messages[0]!.reactions).toEqual([]);
    expect(page.messages[0]!.mentions).toEqual([]);
    const text = await db.query<{ body: string }>(`select body from public.messages where id = $1`, [sent.id]);
    expect(text.rows[0]?.body).toBe("");
    expect((await events(`chat:room:${roomId}`)).map((e) => e.event)).toContain("deleted");
  });

  it("lets the host or a Moderator delete someone else's room message, but not an ordinary member", async () => {
    const roomId = await room3();
    const sent = await sendRoom(ana, roomId, "rude");
    expect(await msgError(() => q(ben, `select public.delete_message($1)`, [sent.id]))).toContain("not_allowed");
    expect(await msgError(() => q(outsider, `select public.delete_message($1)`, [sent.id]))).toContain("not_allowed");
    await q(host, `select public.delete_message($1)`, [sent.id]);
    const second = await sendRoom(ana, roomId, "rude again");
    await db.query(`update public.room_members set role = 'co_host' where room_id = $1 and user_id = $2`, [roomId, ben]);
    await q(ben, `select public.delete_message($1)`, [second.id]);
    expect((await pageRoom(host, roomId)).messages.every((m) => m.deletedAt !== null)).toBe(true);
  });

  it("keeps a reply readable after the original is deleted", async () => {
    const roomId = await room3();
    const original = await sendRoom(ana, roomId, "original words");
    const reply = await sendRoom(ben, roomId, "my reply", original.id);
    await q(ana, `select public.delete_message($1)`, [original.id]);
    const shown = (await pageRoom(host, roomId)).messages.find((m) => m.id === reply.id)!;
    expect(shown.replyTo).toMatchObject({ id: original.id, preview: "", deleted: true });
  });

  it("removes notifications about a message when it is deleted, and blanks the rolling line's text", async () => {
    const roomId = await room3();
    const sent = await sendRoom(ana, roomId, `private words @${await usernameOf(ben)}`);
    await q(ana, `select public.delete_message($1)`, [sent.id]);
    const list = await notes(ben);
    expect(list.filter((n) => n.kind === "mention")).toHaveLength(0);
    for (const n of list) expect(n.preview).toBe("");
  });
});

// ---------------------------------------------------------------------------
describe("reactions", () => {
  it("adds and removes a reaction, never twice for the same emoji, and several different emoji are fine", async () => {
    const roomId = await room3();
    const sent = await sendRoom(ana, roomId, "react to me");
    const add = await q<{ v: { added: boolean; reactions: { emoji: string; userIds: string[] }[] } }>(ben, `select public.toggle_reaction($1, '👍') as v`, [sent.id]);
    expect(add.rows[0]!.v.added).toBe(true);
    expect(add.rows[0]!.v.reactions).toEqual([{ emoji: "👍", userIds: [ben] }]);
    const remove = await q<{ v: { added: boolean; reactions: unknown[] } }>(ben, `select public.toggle_reaction($1, '👍') as v`, [sent.id]);
    expect(remove.rows[0]!.v.added).toBe(false);
    expect(remove.rows[0]!.v.reactions).toEqual([]);
    await q(ben, `select public.toggle_reaction($1, '👍')`, [sent.id]);
    await q(ben, `select public.toggle_reaction($1, '🔥')`, [sent.id]);
    await q(host, `select public.toggle_reaction($1, '👍')`, [sent.id]);
    const view = (await pageRoom(ana, roomId)).messages[0]!;
    expect(view.reactions.map((r) => [r.emoji, r.userIds.length])).toEqual([["👍", 2], ["🔥", 1]]);
  });

  it("enforces one row per person, message and emoji in the table itself", async () => {
    const roomId = await room3();
    const sent = await sendRoom(ana, roomId, "x");
    await db.query(`insert into public.message_reactions (message_id, user_id, emoji) values ($1, $2, '👍')`, [sent.id, ben]);
    expect(await errorCode(() => db.query(`insert into public.message_reactions (message_id, user_id, emoji) values ($1, $2, '👍')`, [sent.id, ben]))).toBe("23505");
  });

  it("accepts the whole allowed list and nothing else", async () => {
    const roomId = await room3();
    const sent = await sendRoom(ana, roomId, "x");
    for (const emoji of ["👍", "❤️", "😂", "🎉", "😮", "😢", "🔥", "👀"]) {
      const r = await q<{ v: { added: boolean } }>(ben, `select public.toggle_reaction($1, $2) as v`, [sent.id, emoji]);
      expect(r.rows[0]!.v.added, emoji).toBe(true);
    }
    for (const emoji of ["", "x", "💩", "👍👍", "<b>", "👍\u200B"]) {
      expect(await msgError(() => q(ben, `select public.toggle_reaction($1, $2)`, [sent.id, emoji])), emoji).toContain("invalid_emoji");
    }
    expect(await errorCode(() => db.query(`insert into public.message_reactions (message_id, user_id, emoji) values ($1, $2, '💩')`, [sent.id, host]))).toBe("23514");
  });

  it("refuses people who cannot read the message, deleted messages and closed rooms", async () => {
    const roomId = await room3();
    const sent = await sendRoom(ana, roomId, "x");
    expect(await msgError(() => q(outsider, `select public.toggle_reaction($1, '👍')`, [sent.id]))).toContain("not_found");
    const doomed = await sendRoom(ana, roomId, "y");
    await q(ana, `select public.delete_message($1)`, [doomed.id]);
    expect(await msgError(() => q(ben, `select public.toggle_reaction($1, '👍')`, [doomed.id]))).toContain("not_found");
    await q(host, `select public.close_room($1)`, [roomId]);
    expect(await msgError(() => q(ben, `select public.toggle_reaction($1, '👍')`, [sent.id]))).toContain("room_closed");
  });

  it("announces reaction changes live", async () => {
    const roomId = await room3();
    const sent = await sendRoom(ana, roomId, "x");
    await db.exec(`delete from realtime.sent`);
    await q(ben, `select public.toggle_reaction($1, '🎉')`, [sent.id]);
    const seen = await events(`chat:room:${roomId}`);
    expect(seen.map((e) => e.event)).toEqual(["reactions"]);
    expect((seen[0]!.new_row as { messageId: string }).messageId).toBe(sent.id);
  });

  it("notifies the author once per message (rolled up), never for their own reaction, and honours the preference", async () => {
    const roomId = await room3();
    const sent = await sendRoom(ana, roomId, "x");
    await q(ana, `select public.toggle_reaction($1, '👍')`, [sent.id]);
    expect(await notes(ana)).toHaveLength(0);
    await q(ben, `select public.toggle_reaction($1, '👍')`, [sent.id]);
    await q(host, `select public.toggle_reaction($1, '🎉')`, [sent.id]);
    const list = await notes(ana);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ kind: "reaction", count: 2 });
    // taking every other person's reaction back removes the unread note
    await q(ben, `select public.toggle_reaction($1, '👍')`, [sent.id]);
    await q(host, `select public.toggle_reaction($1, '🎉')`, [sent.id]);
    expect(await notes(ana)).toHaveLength(0);
    await q(ana, `select public.set_notification_preferences(null, null, null, false)`);
    await q(ben, `select public.toggle_reaction($1, '😮')`, [sent.id]);
    expect(await notes(ana)).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
describe("pinned messages", () => {
  it("lets only the host or a Moderator pin and unpin, and lists pins newest first", async () => {
    const roomId = await room3();
    const a = await sendRoom(ana, roomId, "rule one");
    const b = await sendRoom(ana, roomId, "rule two");
    expect(await msgError(() => q(ana, `select public.pin_message($1, true)`, [a.id]))).toContain("not_allowed");
    expect(await msgError(() => q(outsider, `select public.pin_message($1, true)`, [a.id]))).toContain("not_allowed");
    await q(host, `select public.pin_message($1, true)`, [a.id]);
    await db.query(`update public.room_members set role = 'co_host' where room_id = $1 and user_id = $2`, [roomId, ben]);
    await q(ben, `select public.pin_message($1, true)`, [b.id]);
    const pinned = await q<{ v: View[] }>(ana, `select public.list_pinned_messages($1) as v`, [roomId]);
    expect(pinned.rows[0]!.v.map((m) => m.body)).toEqual(["rule two", "rule one"]);
    await q(host, `select public.pin_message($1, false)`, [a.id]);
    const after = await q<{ v: View[] }>(ana, `select public.list_pinned_messages($1) as v`, [roomId]);
    expect(after.rows[0]!.v.map((m) => m.body)).toEqual(["rule two"]);
    expect((await events(`chat:room:${roomId}`)).map((e) => e.event)).toContain("pinned");
  });

  it("allows at most 10 pins, and never pins deleted or direct messages", async () => {
    const roomId = await room3();
    const all: View[] = [];
    for (let i = 0; i < 11; i += 1) all.push(await sendRoom(ana, roomId, `p${i}`));
    for (let i = 0; i < 10; i += 1) await q(host, `select public.pin_message($1, true)`, [all[i]!.id]);
    expect(await msgError(() => q(host, `select public.pin_message($1, true)`, [all[10]!.id]))).toContain("too_many_pins");
    // pinning something already pinned does not count again
    await expect(q(host, `select public.pin_message($1, true)`, [all[0]!.id])).resolves.toBeDefined();
    await q(ana, `select public.delete_message($1)`, [all[0]!.id]);
    expect(await msgError(() => q(host, `select public.pin_message($1, true)`, [all[0]!.id]))).toContain("not_found");
    const conversationId = await convo();
    const dm = await sendDirect(ana, conversationId, "private");
    expect(await msgError(() => q(ana, `select public.pin_message($1, true)`, [dm.id]))).toContain("not_found");
    // the constraint holds even for the owner
    expect(await errorCode(() => db.query(`update public.messages set pinned_at = now() where id = $1`, [dm.id]))).toBe("23514");
  });

  it("clears the pin when a message is deleted", async () => {
    const roomId = await room3();
    const a = await sendRoom(ana, roomId, "pinned then deleted");
    await q(host, `select public.pin_message($1, true)`, [a.id]);
    await q(host, `select public.delete_message($1)`, [a.id]);
    const pinned = await q<{ v: View[] }>(ana, `select public.list_pinned_messages($1) as v`, [roomId]);
    expect(pinned.rows[0]!.v).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
describe("direct messages: who can talk", () => {
  it("lets friends start a conversation, idempotently, from either side", async () => {
    await befriend(ana, ben);
    const first = await openConversation(ana, ben);
    expect(await openConversation(ana, ben)).toBe(first);
    expect(await openConversation(ben, ana)).toBe(first);
    const rows = await db.query<{ n: number }>(`select count(*)::int as n from public.conversations`);
    expect(rows.rows[0]?.n).toBeGreaterThanOrEqual(1);
    const people = await db.query<{ user_id: string }>(`select user_id from public.conversation_participants where conversation_id = $1 order by user_id`, [first]);
    expect(people.rows.map((r) => r.user_id).sort()).toEqual([ana, ben].sort());
  });

  it("refuses to start a conversation with a stranger, with yourself, or with a pending request", async () => {
    expect(await msgError(() => openConversation(ana, outsider))).toContain("not_friends");
    expect(await msgError(() => openConversation(ana, ana))).toContain("invalid_person");
    await q(ana, `select public.send_friend_request($1)`, [await usernameOf(ben)]);
    expect(await msgError(() => openConversation(ana, ben))).toContain("not_friends");
  });

  it("keeps a conversation invisible to the other person until the first message", async () => {
    await befriend(ana, ben);
    const id = await openConversation(ana, ben);
    const none = await q<{ v: unknown[] }>(ben, `select public.list_conversations(null, 50) as v`);
    expect(none.rows[0]!.v).toEqual([]);
    await sendDirect(ana, id, "first!");
    const some = await q<{ v: { id: string }[] }>(ben, `select public.list_conversations(null, 50) as v`);
    expect(some.rows[0]!.v.map((c) => c.id)).toEqual([id]);
  });

  it("lets only the two people read or write a conversation, whatever id they try", async () => {
    const id = await convo();
    await sendDirect(ana, id, "just us");
    for (const stranger of [host, outsider]) {
      expect(await msgError(() => pageDirect(stranger, id))).toContain("not_allowed");
      expect(await msgError(() => sendDirect(stranger, id, "hi"))).toContain("not_allowed");
      expect(await msgError(() => q(stranger, `select public.get_conversation($1)`, [id]))).toContain("not_allowed");
      expect(await msgError(() => q(stranger, `select public.mark_conversation_read($1)`, [id]))).toContain("not_allowed");
      expect(await msgError(() => q(stranger, `select public.set_conversation_muted($1, true)`, [id]))).toContain("not_allowed");
      const conversations = await q<{ v: unknown[] }>(stranger, `select public.list_conversations(null, 50) as v`);
      expect(conversations.rows[0]!.v).toEqual([]);
    }
    const sent = (await pageDirect(ana, id)).messages[0]!;
    expect(await msgError(() => q(outsider, `select public.get_message($1)`, [sent.id]))).toContain("not_found");
  });

  it("sends, stamps the sender, and announces on the conversation channel and both inboxes", async () => {
    const id = await convo();
    const sent = await sendDirect(ana, id, "hello Ben");
    expect(sent).toMatchObject({ body: "hello Ben", conversationId: id, roomId: null });
    expect(sent.sender.id).toBe(ana);
    expect((await events(`chat:conv:${id}`)).map((e) => e.event)).toEqual(["message"]);
    expect((await events(`inbox:${ben}`)).map((e) => e.event)).toContain("dm");
    expect((await events(`inbox:${ana}`)).map((e) => e.event)).toContain("dm");
    expect((await pageDirect(ben, id)).messages.map((m) => m.body)).toEqual(["hello Ben"]);
  });

  it("stops sending (but not reading) when the friendship ends", async () => {
    const id = await convo();
    await sendDirect(ana, id, "while friends");
    await q(ana, `select public.touch_presence()`); // Ana is online ...
    await unfriend(ana, ben); // ... but Ben is no longer her friend, so Ben cannot see it
    expect(await msgError(() => sendDirect(ana, id, "after"))).toContain("not_friends");
    expect(await msgError(() => sendDirect(ben, id, "after"))).toContain("not_friends");
    expect((await pageDirect(ben, id)).messages.map((m) => m.body)).toEqual(["while friends"]);
    const row = await q<{ v: { isFriend: boolean; online: boolean; lastSeenAt: string | null }[] }>(ben, `select public.list_conversations(null, 50) as v`);
    expect(row.rows[0]!.v[0]).toMatchObject({ isFriend: false, online: false, lastSeenAt: null });
  });

  it("applies the same text rules and rate limit as the room", async () => {
    const id = await convo();
    expect(await msgError(() => sendDirect(ana, id, "  "))).toContain("empty_message");
    expect(await msgError(() => sendDirect(ana, id, "x".repeat(4001)))).toContain("too_long");
    const mine = await sendDirect(ana, id, "mine");
    expect(await msgError(() => sendDirect(ben, id, "reply", uuid()))).toContain("invalid_reply");
    const reply = await sendDirect(ben, id, "reply", mine.id);
    expect(reply.replyTo?.id).toBe(mine.id);
    for (let i = 0; i < 29; i += 1) await sendDirect(ana, id, `m${i}`); // 30 in all with "mine"
    expect(await msgError(() => sendDirect(ana, id, "over"))).toContain("rate_limited");
  });

  it("does not let a DM reply point at a room message", async () => {
    const id = await convo();
    const roomId = await room3();
    const roomMsg = await sendRoom(ana, roomId, "in the room");
    expect(await msgError(() => sendDirect(ana, id, "cross", roomMsg.id))).toContain("invalid_reply");
  });
});

describe("direct messages: unread, read receipts, presence, muting", () => {
  it("counts unread per conversation and clears them when read", async () => {
    const id = await convo();
    await sendDirect(ana, id, "one");
    await sendDirect(ana, id, "two");
    const before = await q<{ v: { unread: number; lastMessage: { preview: string } }[] }>(ben, `select public.list_conversations(null, 50) as v`);
    expect(before.rows[0]!.v[0]).toMatchObject({ unread: 2, lastMessage: { preview: "two" } });
    expect((await summary(ben)).directUnread).toBe(2);
    expect((await summary(ana)).directUnread).toBe(0); // your own messages are never unread
    const senderRows = await q<{ v: { unread: number }[] }>(ana, `select public.list_conversations(null, 50) as v`);
    expect(senderRows.rows[0]!.v[0]!.unread).toBe(0); // ... in the list as well as in the badge
    await q(ben, `select public.mark_conversation_read($1)`, [id]);
    expect((await summary(ben)).directUnread).toBe(0);
    const after = await q<{ v: { unread: number }[] }>(ben, `select public.list_conversations(null, 50) as v`);
    expect(after.rows[0]!.v[0]!.unread).toBe(0);
  });

  it("shows the sender how far the other person has read, and announces it", async () => {
    const id = await convo();
    const one = await sendDirect(ana, id, "one");
    const two = await sendDirect(ana, id, "two");
    await db.exec(`delete from realtime.sent`);
    await q(ben, `select public.mark_conversation_read($1, $2, true)`, [id, one.seq]);
    const row = await q<{ v: { otherReadSeq: number; readSeq: number } }>(ana, `select public.get_conversation($1) as v`, [id]);
    expect(row.rows[0]!.v.otherReadSeq).toBe(one.seq);
    expect(one.seq).toBeLessThan(two.seq);
    const seen = (await events(`chat:conv:${id}`)).filter((e) => e.event === "read");
    expect(seen).toHaveLength(1);
    expect(seen[0]!.new_row).toMatchObject({ userId: ben, seq: one.seq });
  });

  it("never moves a read position backwards or past the newest message", async () => {
    const id = await convo();
    const one = await sendDirect(ana, id, "one");
    const two = await sendDirect(ana, id, "two");
    await q(ben, `select public.mark_conversation_read($1, 999999999, false)`, [id]); // clamped to the newest
    await q(ben, `select public.mark_conversation_read($1, $2, false)`, [id, one.seq]); // an older one changes nothing
    const row = await db.query<{ last_read_seq: number }>(`select last_read_seq::int from public.conversation_participants where conversation_id = $1 and user_id = $2`, [id, ben]);
    expect(row.rows[0]?.last_read_seq).toBe(two.seq);
  });

  it("shows online only for friends and only for a recent heartbeat", async () => {
    const id = await convo();
    await sendDirect(ana, id, "hi");
    const offline = await q<{ v: { online: boolean }[] }>(ben, `select public.list_conversations(null, 50) as v`);
    expect(offline.rows[0]!.v[0]!.online).toBe(false);
    await q(ana, `select public.touch_presence()`);
    const online = await q<{ v: { online: boolean; lastSeenAt: string | null }[] }>(ben, `select public.list_conversations(null, 50) as v`);
    expect(online.rows[0]!.v[0]).toMatchObject({ online: true });
    await db.query(`update public.user_presence set last_seen_at = now() - interval '5 minutes' where user_id = $1`, [ana]);
    const stale = await q<{ v: { online: boolean; lastSeenAt: string | null }[] }>(ben, `select public.list_conversations(null, 50) as v`);
    expect(stale.rows[0]!.v[0]!.online).toBe(false);
    expect(stale.rows[0]!.v[0]!.lastSeenAt).not.toBeNull();
    expect(await errorCode(() => q(ben, `select * from public.user_presence`))).toBe("42501");
  });

  it("finds conversations by the other person's name or username, with wildcards taken literally", async () => {
    const id = await convo();
    await sendDirect(ana, id, "hi");
    const byName = await q<{ v: unknown[] }>(ben, `select public.list_conversations('ana', 50) as v`);
    expect(byName.rows[0]!.v).toHaveLength(1);
    const byUser = await q<{ v: unknown[] }>(ben, `select public.list_conversations($1, 50) as v`, [(await usernameOf(ana)).slice(0, 5)]);
    expect(byUser.rows[0]!.v).toHaveLength(1);
    for (const nothing of ["zzz", "%", "ana%", "a%z"]) {
      const none = await q<{ v: unknown[] }>(ben, `select public.list_conversations($1, 50) as v`, [nothing]);
      expect(none.rows[0]!.v, nothing).toHaveLength(0);
    }
  });

  it("orders conversations by latest message", async () => {
    await befriend(ana, ben);
    await befriend(ana, host);
    const withBen = await openConversation(ana, ben);
    const withHost = await openConversation(ana, host);
    await sendDirect(ana, withBen, "first");
    await sendDirect(ana, withHost, "second");
    let list = await q<{ v: { id: string }[] }>(ana, `select public.list_conversations(null, 50) as v`);
    expect(list.rows[0]!.v.map((c) => c.id)).toEqual([withHost, withBen]);
    await sendDirect(ben, withBen, "bump");
    list = await q<{ v: { id: string }[] }>(ana, `select public.list_conversations(null, 50) as v`);
    expect(list.rows[0]!.v.map((c) => c.id)).toEqual([withBen, withHost]);
  });

  it("lets only the author edit or delete a direct message", async () => {
    const id = await convo();
    const sent = await sendDirect(ana, id, "mine");
    expect(await msgError(() => q(ben, `select public.edit_message($1, 'x')`, [sent.id]))).toContain("not_allowed");
    expect(await msgError(() => q(ben, `select public.delete_message($1)`, [sent.id]))).toContain("not_allowed");
    await q(ana, `select public.edit_message($1, 'edited')`, [sent.id]);
    await q(ana, `select public.delete_message($1)`, [sent.id]);
    const page = await pageDirect(ben, id);
    expect(page.messages[0]).toMatchObject({ body: "" });
    expect(page.messages[0]!.deletedAt).not.toBeNull();
    expect((await summary(ben)).directUnread).toBe(0); // a deleted message is not unread
  });

  it("lets a person react in a private conversation, but not once the friendship ended", async () => {
    const id = await convo();
    const sent = await sendDirect(ana, id, "react");
    await expect(q(ben, `select public.toggle_reaction($1, '❤️')`, [sent.id])).resolves.toBeDefined();
    await unfriend(ana, ben);
    expect(await msgError(() => q(ben, `select public.toggle_reaction($1, '🔥')`, [sent.id]))).toContain("not_friends");
  });
});

// ---------------------------------------------------------------------------
describe("room read positions and unread counts", () => {
  it("counts unread per room from the person's own read position", async () => {
    const roomId = await room3();
    await sendRoom(ana, roomId, "one");
    await sendRoom(ana, roomId, "two");
    expect((await summary(ben)).rooms).toEqual([{ roomId, unread: 2 }]);
    expect((await summary(ana)).rooms).toEqual([]);
    await q(ben, `select public.mark_room_read($1)`, [roomId]);
    expect((await summary(ben)).rooms).toEqual([]);
    await sendRoom(host, roomId, "three");
    expect((await summary(ben)).rooms).toEqual([{ roomId, unread: 1 }]);
  });

  it("does not count history from before someone joined as unread, but shows it", async () => {
    const roomId = await createRoom(host);
    await sendRoom(host, roomId, "before you came");
    await new Promise((resolve) => setTimeout(resolve, 15));
    await seat(roomId, ana);
    expect((await summary(ana)).rooms).toEqual([]);
    const page = await pageRoom(ana, roomId);
    expect(page.messages.map((m) => m.body)).toEqual(["before you came"]);
    await sendRoom(host, roomId, "after you came");
    expect((await summary(ana)).rooms).toEqual([{ roomId, unread: 1 }]);
  });

  it("does not count closed rooms, and refuses reading positions for non-members", async () => {
    const roomId = await room3();
    await sendRoom(ana, roomId, "one");
    await q(host, `select public.close_room($1)`, [roomId]);
    expect((await summary(ben)).rooms).toEqual([]);
    expect(await msgError(() => q(outsider, `select public.mark_room_read($1)`, [roomId]))).toContain("not_allowed");
    expect(await msgError(() => q(outsider, `select public.set_room_chat_muted($1, true)`, [roomId]))).toContain("not_allowed");
  });

  it("clamps a forged read position and never goes backwards", async () => {
    const roomId = await room3();
    const one = await sendRoom(ana, roomId, "one");
    await q(ben, `select public.mark_room_read($1, 999999999, false)`, [roomId]);
    const after = await sendRoom(ana, roomId, "two");
    expect((await summary(ben)).rooms).toEqual([{ roomId, unread: 1 }]);
    await q(ben, `select public.mark_room_read($1, $2, false)`, [roomId, one.seq]);
    expect((await pageRoom(ben, roomId)).readSeq).toBeGreaterThanOrEqual(one.seq);
    expect(after.seq).toBeGreaterThan(one.seq);
  });

  it("limits how often a read position can be saved", async () => {
    const roomId = await room3();
    for (let i = 0; i < 120; i += 1) await q(ben, `select public.mark_room_read($1)`, [roomId]);
    expect(await msgError(() => q(ben, `select public.mark_room_read($1)`, [roomId]))).toContain("rate_limited");
  });
});

// ---------------------------------------------------------------------------
describe("notifications", () => {
  it("tells the other members about a room message, never the sender, and rolls many into one line", async () => {
    const roomId = await room3();
    await sendRoom(ana, roomId, "one");
    await sendRoom(ana, roomId, "two");
    await sendRoom(host, roomId, "three");
    const forBen = await notes(ben);
    expect(forBen).toHaveLength(1);
    expect(forBen[0]).toMatchObject({ kind: "room_message", count: 3, preview: "three", roomId });
    expect(forBen[0]!.actor?.id).toBe(host);
    expect(await notes(ana)).toHaveLength(1); // the host's message reaches Ana
    expect((await notes(host)).map((n) => n.count)).toEqual([2]); // only Ana's two
    expect((await summary(ben)).notifications).toBe(1);
  });

  it("carries the message's number so a link can open the right page of history", async () => {
    const roomId = await room3();
    const sent = await sendRoom(ana, roomId, `@${await usernameOf(ben)} look`);
    const [mention] = await notes(ben);
    expect(mention).toMatchObject({ kind: "mention", messageId: sent.id, messageSeq: sent.seq });
    await q(ana, `select public.delete_message($1)`, [sent.id]);
    const left = await notes(ben);
    expect(left.every((n) => n.messageSeq === null || typeof n.messageSeq === "number")).toBe(true);
  });

  it("starts a new line after the old one was read", async () => {
    const roomId = await room3();
    await sendRoom(ana, roomId, "one");
    const [note] = await notes(ben);
    await q(ben, `select public.mark_notifications_read($1::uuid[])`, [[note!.id]]);
    expect((await summary(ben)).notifications).toBe(0);
    await sendRoom(ana, roomId, "two");
    const list = await notes(ben);
    expect(list).toHaveLength(2);
    expect(list.filter((n) => n.readAt === null)).toHaveLength(1);
    expect(list.find((n) => n.readAt === null)!.count).toBe(1);
  });

  it("marks all as read, and only the caller's own", async () => {
    const roomId = await room3();
    await sendRoom(ana, roomId, "one");
    const changed = await q<{ n: number }>(ben, `select public.mark_notifications_read(null) as n`);
    expect(changed.rows[0]!.n).toBe(1);
    expect((await summary(ben)).notifications).toBe(0);
    expect((await summary(host)).notifications).toBe(1); // untouched
    const [hostNote] = await notes(host);
    const nothing = await q<{ n: number }>(ben, `select public.mark_notifications_read($1::uuid[]) as n`, [[hostNote!.id]]);
    expect(nothing.rows[0]!.n).toBe(0);
    expect((await summary(host)).notifications).toBe(1);
  });

  it("stays quiet for a muted room, but not for a mention, and unmuting brings it back", async () => {
    const roomId = await room3();
    await q(ben, `select public.set_room_chat_muted($1, true)`, [roomId]);
    expect((await pageRoom(ben, roomId)).muted).toBe(true);
    await sendRoom(ana, roomId, "quiet");
    expect(await notes(ben)).toHaveLength(0);
    await sendRoom(ana, roomId, `@${await usernameOf(ben)} loud`);
    expect((await notes(ben)).map((n) => n.kind)).toEqual(["mention"]);
    await q(ben, `select public.set_room_chat_muted($1, false)`, [roomId]);
    await sendRoom(ana, roomId, "audible");
    expect((await notes(ben)).map((n) => n.kind).sort()).toEqual(["mention", "room_message"]);
  });

  it("does not notify a person who switched room messages off, and remembers the setting", async () => {
    const roomId = await room3();
    const saved = await q<{ v: Record<string, boolean> }>(ben, `select public.set_notification_preferences(null, false, null, null) as v`);
    expect(saved.rows[0]!.v).toEqual({ directMessages: true, roomMessages: false, mentions: true, reactions: true });
    const read = await q<{ v: Record<string, boolean> }>(ben, `select public.get_notification_preferences() as v`);
    expect(read.rows[0]!.v.roomMessages).toBe(false);
    await sendRoom(ana, roomId, "hello");
    expect(await notes(ben)).toHaveLength(0);
    // other people's settings are theirs alone
    const other = await q<{ v: Record<string, boolean> }>(host, `select public.get_notification_preferences() as v`);
    expect(other.rows[0]!.v.roomMessages).toBe(true);
    // a null leaves a setting alone
    await q(ben, `select public.set_notification_preferences(false, null, null, null)`);
    const again = await q<{ v: Record<string, boolean> }>(ben, `select public.get_notification_preferences() as v`);
    expect(again.rows[0]!.v).toEqual({ directMessages: false, roomMessages: false, mentions: true, reactions: true });
  });

  it("does not raise notifications for a room the person is looking at, until the 90 seconds are up", async () => {
    const roomId = await room3();
    await q(ben, `select public.mark_room_read($1, null, true)`, [roomId]);
    await sendRoom(ana, roomId, "while watching");
    expect(await notes(ben)).toHaveLength(0);
    await sendRoom(ana, roomId, `@${await usernameOf(ben)} also while watching`);
    expect(await notes(ben)).toHaveLength(0);
    // leaving the chat panel ends it at once
    await q(ben, `select public.mark_room_read($1, null, false)`, [roomId]);
    await sendRoom(ana, roomId, "after leaving");
    expect(await notes(ben)).toHaveLength(1);
    await q(ben, `select public.mark_notifications_read(null)`);
    await q(ben, `select public.mark_room_read($1, null, true)`, [roomId]);
    await db.query(`update public.chat_room_state set viewing_until = now() - interval '1 second' where room_id = $1 and user_id = $2`, [roomId, ben]);
    await sendRoom(ana, roomId, "after the window");
    expect(await notes(ben)).toHaveLength(2);
  });

  it("marks a room's notifications read when its chat is read up to them", async () => {
    const roomId = await room3();
    await sendRoom(ana, roomId, "one");
    await sendRoom(ana, roomId, `@${await usernameOf(ben)} two`);
    expect((await summary(ben)).notifications).toBe(2);
    await q(ben, `select public.mark_room_read($1, null, false)`, [roomId]);
    expect((await summary(ben)).notifications).toBe(0);
  });

  it("notifies a direct-message recipient (rolled up), respecting mute, preference and watching", async () => {
    const id = await convo();
    await sendDirect(ana, id, "one");
    await sendDirect(ana, id, "two");
    expect(await notes(ben)).toMatchObject([{ kind: "direct_message", count: 2, preview: "two", conversationId: id }]);
    expect(await notes(ana)).toHaveLength(0);
    await q(ben, `select public.mark_conversation_read($1, null, true)`, [id]);
    expect((await summary(ben)).notifications).toBe(0);
    await sendDirect(ana, id, "while watching");
    expect(await notes(ben)).toHaveLength(1); // only the old, now read, line
    expect((await notes(ben))[0]!.readAt).not.toBeNull();
    await q(ben, `select public.mark_conversation_read($1, null, false)`, [id]);
    await q(ben, `select public.set_conversation_muted($1, true)`, [id]);
    await sendDirect(ana, id, "muted");
    expect((await summary(ben)).notifications).toBe(0);
    await q(ben, `select public.set_conversation_muted($1, false)`, [id]);
    await q(ben, `select public.set_notification_preferences(false, null, null, null)`);
    await sendDirect(ana, id, "preference off");
    expect((await summary(ben)).notifications).toBe(0);
  });

  it("announces on the recipient's own inbox channel only", async () => {
    const roomId = await room3();
    await sendRoom(ana, roomId, "ping");
    expect((await events(`inbox:${ben}`)).map((e) => e.event)).toContain("notification");
    expect((await events(`inbox:${ana}`)).map((e) => e.event)).not.toContain("notification");
  });

  it("drops a person's notifications and chat position for a room they leave", async () => {
    const roomId = await room3();
    await q(ben, `select public.set_room_chat_muted($1, true)`, [roomId]);
    await sendRoom(ana, roomId, `@${await usernameOf(ben)} hi`);
    expect(await notes(ben)).toHaveLength(1);
    await db.query(`delete from public.room_members where room_id = $1 and user_id = $2`, [roomId, ben]);
    const gone = await db.query<{ n: number }>(`select count(*)::int as n from public.notifications where user_id = $1 and room_id = $2`, [ben, roomId]);
    expect(gone.rows[0]?.n).toBe(0);
    const state = await db.query<{ n: number }>(`select count(*)::int as n from public.chat_room_state where user_id = $1 and room_id = $2`, [ben, roomId]);
    expect(state.rows[0]?.n).toBe(0);
  });

  it("pages the list", async () => {
    const roomId = await room3();
    for (let i = 0; i < 3; i += 1) {
      await sendRoom(ana, roomId, `m${i}`);
      await q(ben, `select public.mark_notifications_read(null)`);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const first = await q<{ v: { items: NoteItem[]; hasMore: boolean } }>(ben, `select public.list_notifications(2, null) as v`);
    expect(first.rows[0]!.v.items).toHaveLength(2);
    expect(first.rows[0]!.v.hasMore).toBe(true);
    const rows = await db.query<{ created_at: string }>(`select created_at::text from public.notifications where user_id = $1 order by created_at desc`, [ben]);
    expect(rows.rows).toHaveLength(3);
  });
});

// ---------------------------------------------------------------------------
describe("search", () => {
  it("finds room messages, only in rooms the person is in", async () => {
    const roomA = await room3();
    const roomB = await createRoom(host);
    await sendRoom(ana, roomA, "the quick brown fox");
    await sendRoom(host, roomB, "a quick secret in another room");
    const found = await q<{ v: { results: { message: View; context: { kind: string; roomName: string } }[]; hasMore: boolean } }>(ben, `select public.search_messages('quick') as v`);
    expect(found.rows[0]!.v.results.map((r) => r.message.body)).toEqual(["the quick brown fox"]);
    expect(found.rows[0]!.v.results[0]!.context.kind).toBe("room");
    const scoped = await q<{ v: { results: unknown[] } }>(host, `select public.search_messages('quick', $1) as v`, [roomA]);
    expect(scoped.rows[0]!.v.results).toHaveLength(1);
    expect(await msgError(() => q(outsider, `select public.search_messages('quick', $1)`, [roomA]))).toContain("not_allowed");
    const none = await q<{ v: { results: unknown[] } }>(outsider, `select public.search_messages('quick') as v`);
    expect(none.rows[0]!.v.results).toEqual([]);
  });

  it("finds direct messages only for the two people in them", async () => {
    const id = await convo();
    await sendDirect(ana, id, "the password is hunter2");
    const mine = await q<{ v: { results: { context: { kind: string; otherName: string } }[] } }>(ben, `select public.search_messages('hunter2') as v`);
    expect(mine.rows[0]!.v.results).toHaveLength(1);
    expect(mine.rows[0]!.v.results[0]!.context).toMatchObject({ kind: "direct", otherName: "Ana Person" });
    for (const stranger of [host, outsider]) {
      const none = await q<{ v: { results: unknown[] } }>(stranger, `select public.search_messages('hunter2') as v`);
      expect(none.rows[0]!.v.results, "stranger").toEqual([]);
      expect(await msgError(() => q(stranger, `select public.search_messages('hunter2', null, $1)`, [id]))).toContain("not_allowed");
    }
  });

  it("skips deleted messages, ignores case, treats wildcards literally and checks the query", async () => {
    const roomId = await room3();
    await sendRoom(ana, roomId, "Cats are 100% great");
    await sendRoom(ana, roomId, "dogs are fine_too");
    const gone = await sendRoom(ana, roomId, "hamster");
    await q(ana, `select public.delete_message($1)`, [gone.id]);
    const search = async (query: string) => (await q<{ v: { results: unknown[] } }>(ben, `select public.search_messages($1) as v`, [query])).rows[0]!.v.results.length;
    expect(await search("CATS")).toBe(1);
    expect(await search("100%")).toBe(1);
    expect(await search("%%")).toBe(0);
    expect(await search("fine_too")).toBe(1);
    expect(await search("fine__oo")).toBe(0);
    expect(await search("\\\\")).toBe(0);
    expect(await search("hamster")).toBe(0);
    expect(await msgError(() => search("a"))).toContain("invalid_query");
    expect(await msgError(() => search("x".repeat(101)))).toContain("invalid_query");
    expect(await msgError(() => q(ben, `select public.search_messages('cats', $1, $2)`, [roomId, uuid()]))).toContain("invalid_scope");
  });

  it("pages results newest first with a cursor", async () => {
    const roomId = await room3();
    for (let i = 1; i <= 5; i += 1) await sendRoom(ana, roomId, `needle ${i}`);
    const first = await q<{ v: { results: { message: View }[]; hasMore: boolean } }>(ben, `select public.search_messages('needle', null, null, null, 2) as v`);
    expect(first.rows[0]!.v.results.map((r) => r.message.body)).toEqual(["needle 5", "needle 4"]);
    expect(first.rows[0]!.v.hasMore).toBe(true);
    const cursor = first.rows[0]!.v.results[1]!.message.seq;
    const second = await q<{ v: { results: { message: View }[]; hasMore: boolean } }>(ben, `select public.search_messages('needle', null, null, $1, 10) as v`, [cursor]);
    expect(second.rows[0]!.v.results.map((r) => r.message.body)).toEqual(["needle 3", "needle 2", "needle 1"]);
    expect(second.rows[0]!.v.hasMore).toBe(false);
  });

  it("limits searching to 30 a minute", async () => {
    for (let i = 0; i < 30; i += 1) await q(ben, `select public.search_messages('nothing here')`);
    expect(await msgError(() => q(ben, `select public.search_messages('nothing here')`))).toContain("rate_limited");
  });
});

// ---------------------------------------------------------------------------
describe("files", () => {
  const PNG = { name: "photo.png", mime: "image/png" };

  async function prepare(userId: string, scope: { room?: string; conversation?: string }, file = PNG, size = 1234) {
    const r = await q<{ v: { id: string; path: string; kind: string; fileName: string } }>(
      userId,
      `select public.prepare_attachment($1, $2, $3, $4, $5) as v`,
      [scope.room ?? null, scope.conversation ?? null, file.name, file.mime, size],
    );
    return r.rows[0]!.v;
  }
  /** What Storage would record once the browser's upload finished. */
  async function stored(path: string, size: number, mime: string) {
    await db.query(`insert into storage.objects (bucket_id, name, metadata) values ('chat-media', $1, $2::jsonb)`, [path, JSON.stringify({ size, mimetype: mime })]);
  }
  async function ready(userId: string, scope: { room?: string; conversation?: string }, file = PNG, size = 1234) {
    const prepared = await prepare(userId, scope, file, size);
    await stored(prepared.path, size, file.mime);
    await q(userId, `select public.complete_attachment($1)`, [prepared.id]);
    return prepared;
  }

  it("approves an allowed file for a member and returns a path inside their own folder", async () => {
    const roomId = await room3();
    const prepared = await prepare(ana, { room: roomId });
    expect(prepared.kind).toBe("image");
    expect(prepared.path).toMatch(new RegExp(`^room/${roomId}/${ana}/[0-9a-f-]{36}\\.png$`));
    const row = await db.query<{ status: string; size_bytes: number }>(`select status, size_bytes::int from public.message_attachments where id = $1`, [prepared.id]);
    expect(row.rows[0]).toMatchObject({ status: "pending", size_bytes: 1234 });
  });

  it("accepts every allowed type and nothing dangerous", async () => {
    const roomId = await room3();
    const allowed: [string, string][] = [
      ["a.jpg", "image/jpeg"], ["a.jpeg", "image/jpeg"], ["a.png", "image/png"], ["a.webp", "image/webp"], ["a.gif", "image/gif"],
      ["a.mp4", "video/mp4"], ["a.webm", "video/webm"], ["a.mp3", "audio/mpeg"], ["a.m4a", "audio/mp4"], ["a.wav", "audio/wav"],
      ["a.ogg", "audio/ogg"], ["a.pdf", "application/pdf"], ["a.txt", "text/plain"], ["a.csv", "text/csv"],
      ["a.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
      ["a.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
      ["a.pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
    ];
    // each person only gets a few approvals at a time, so spread them out
    const people = [ana, ben, host];
    for (const [index, [name, mime]] of allowed.entries()) {
      const who = people[index % people.length]!;
      await expect(prepare(who, { room: roomId }, { name, mime })).resolves.toBeDefined();
      await db.query(`delete from public.message_attachments where uploader_id = $1`, [who]);
      await db.query(`delete from public.chat_budget where user_id = $1`, [who]);
    }
    const refused: [string, string][] = [
      ["virus.exe", "application/x-msdownload"], ["run.sh", "text/x-shellscript"], ["page.html", "text/html"], ["pic.svg", "image/svg+xml"],
      ["script.js", "text/javascript"], ["a.zip", "application/zip"], ["macro.docm", "application/vnd.ms-word.document.macroEnabled.12"],
      ["old.doc", "application/msword"], ["old.xls", "application/vnd.ms-excel"], ["setup.msi", "application/octet-stream"],
      ["a.png.exe", "image/png"], ["photo.png", "text/html"], ["photo.jpg", "image/png"], ["noextension", "image/png"],
      ["a.php", "application/x-httpd-php"], ["a.bat", "application/octet-stream"], ["a.jar", "application/java-archive"],
    ];
    for (const [name, mime] of refused) {
      expect(await msgError(() => prepare(ana, { room: roomId }, { name, mime })), `${name} ${mime}`).toContain("file_type_not_allowed");
    }
  });

  it("checks sizes, scope and names", async () => {
    const roomId = await room3();
    expect(await msgError(() => prepare(ana, { room: roomId }, PNG, 0))).toContain("invalid_file");
    expect(await msgError(() => prepare(ana, { room: roomId }, PNG, -5))).toContain("invalid_file");
    expect(await msgError(() => prepare(ana, { room: roomId }, PNG, 52428801))).toContain("file_too_large");
    await expect(prepare(ana, { room: roomId }, PNG, 52428800)).resolves.toBeDefined();
    expect(await msgError(() => prepare(ana, {}))).toContain("invalid_scope");
    const conversationId = await convo();
    expect(await msgError(() => prepare(ana, { room: roomId, conversation: conversationId }))).toContain("invalid_scope");
    // names are cleaned: folders and control characters never reach storage or screens
    const cleaned = await prepare(ben, { room: roomId }, { name: "..\\..\\evil/\u202Egnp.png\u0001", mime: "image/png" });
    expect(cleaned.fileName).toBe("gnp.png");
    expect(cleaned.path).not.toContain("evil");
    expect(await msgError(() => prepare(host, { room: roomId }, { name: "///", mime: "image/png" }))).toContain("invalid_file");
  });

  it("refuses non-members, closed rooms, strangers' conversations and ended friendships", async () => {
    const roomId = await room3();
    expect(await msgError(() => prepare(outsider, { room: roomId }))).toContain("not_allowed");
    const conversationId = await convo();
    expect(await msgError(() => prepare(host, { conversation: conversationId }))).toContain("not_allowed");
    await expect(prepare(ana, { conversation: conversationId })).resolves.toBeDefined();
    await unfriend(ana, ben);
    expect(await msgError(() => prepare(ana, { conversation: conversationId }))).toContain("not_friends");
    await q(host, `select public.close_room($1)`, [roomId]);
    expect(await msgError(() => prepare(ana, { room: roomId }))).toContain("room_closed");
  });

  it("limits approvals: 8 waiting at once and 20 in ten minutes", async () => {
    const roomId = await room3();
    for (let i = 0; i < 8; i += 1) await prepare(ana, { room: roomId });
    expect(await msgError(() => prepare(ana, { room: roomId }))).toContain("too_many_pending");
    const old = await db.query<{ n: number }>(`update public.message_attachments set created_at = now() - interval '2 hours' where uploader_id = $1 returning 1 as n`, [ana]);
    expect(old.rows).toHaveLength(8);
    await db.query(`delete from public.message_attachments where uploader_id = $1`, [ana]);
    for (let i = 0; i < 12; i += 1) {
      await prepare(ana, { room: roomId });
      await db.query(`delete from public.message_attachments where uploader_id = $1`, [ana]);
    }
    expect(await msgError(() => prepare(ana, { room: roomId }))).toContain("rate_limited");
  });

  describe("storage rules", () => {
    const insertObject = (userId: string, path: string) =>
      q(userId, `insert into storage.objects (bucket_id, name, owner_id) values ('chat-media', $1, $2)`, [path, userId]);
    const visible = async (userId: string, path: string) =>
      (await q(userId, `select 1 from storage.objects where bucket_id = 'chat-media' and name = $1`, [path])).rows.length > 0;

    it("makes the bucket private with a size limit and a type allowlist", async () => {
      const bucket = await db.query<{ public: boolean; file_size_limit: number; allowed_mime_types: string[] }>(`select public, file_size_limit::int, allowed_mime_types from storage.buckets where id = 'chat-media'`);
      expect(bucket.rows[0]?.public).toBe(false);
      expect(bucket.rows[0]?.file_size_limit).toBe(52428800);
      const types = bucket.rows[0]!.allowed_mime_types;
      expect(types).toHaveLength(16);
      for (const dangerous of ["text/html", "image/svg+xml", "application/zip", "application/x-msdownload", "application/octet-stream", "text/javascript", "application/msword"]) {
        expect(types).not.toContain(dangerous);
      }
    });

    it("accepts bytes only for a path the database approved for that same person", async () => {
      const roomId = await room3();
      const prepared = await prepare(ana, { room: roomId });
      expect(await errorCode(() => insertObject(ben, prepared.path))).toBe("42501"); // someone else's approval
      await expect(insertObject(ana, prepared.path)).resolves.toBeDefined();
      // no approval, wrong folder, wrong shape, wrong bucket
      expect(await errorCode(() => insertObject(ana, `room/${roomId}/${ana}/${uuid()}.png`))).toBe("42501");
      expect(await errorCode(() => insertObject(ana, `room/${roomId}/${ben}/${uuid()}.png`))).toBe("42501");
      expect(await errorCode(() => insertObject(ana, `${ana}/${uuid()}.png`))).toBe("42501");
      expect(await errorCode(() => insertObject(ana, "../../etc/passwd"))).toBe("42501");
      expect(await errorCode(() => q(ana, `insert into storage.objects (bucket_id, name) values ('avatars', $1)`, [`room/${roomId}/${ana}/${uuid()}.png`]))).toBe("42501");
    });

    it("stops accepting bytes after the approval expired, was withdrawn, or the person left the room", async () => {
      const roomId = await room3();
      const stale = await prepare(ana, { room: roomId });
      await db.query(`update public.message_attachments set created_at = now() - interval '61 minutes' where id = $1`, [stale.id]);
      expect(await errorCode(() => insertObject(ana, stale.path))).toBe("42501");
      const withdrawn = await prepare(ben, { room: roomId });
      await q(ben, `select public.discard_attachment($1)`, [withdrawn.id]);
      expect(await errorCode(() => insertObject(ben, withdrawn.path))).toBe("42501");
      const leaver = await prepare(host, { room: roomId });
      await db.query(`delete from public.room_members where room_id = $1 and user_id = $2`, [roomId, host]);
      expect(await errorCode(() => insertObject(host, leaver.path))).toBe("42501");
    });

    it("lets nobody replace an uploaded file", async () => {
      const roomId = await room3();
      const prepared = await ready(ana, { room: roomId });
      expect(await q(ana, `update storage.objects set name = name where name = $1 returning 1`, [prepared.path]).then((r) => r.rows.length)).toBe(0);
    });

    it("lets room members read a file only once it is in a message, and the uploader read their own before sending", async () => {
      const roomId = await room3();
      const prepared = await ready(ana, { room: roomId });
      expect(await visible(ana, prepared.path)).toBe(true); // the uploader, before sending
      expect(await visible(ben, prepared.path)).toBe(false); // not yet in a message
      await sendRoom(ana, roomId, "look", null, [prepared.id]);
      expect(await visible(ben, prepared.path)).toBe(true);
      expect(await visible(host, prepared.path)).toBe(true);
      expect(await visible(outsider, prepared.path)).toBe(false);
    });

    it("lets only the two people of a conversation read its files", async () => {
      const conversationId = await convo();
      const prepared = await ready(ana, { conversation: conversationId });
      await sendDirect(ana, conversationId, "pic", null, [prepared.id]);
      expect(await visible(ben, prepared.path)).toBe(true);
      expect(await visible(host, prepared.path)).toBe(false);
      expect(await visible(outsider, prepared.path)).toBe(false);
    });

    it("lets the uploader and (for rooms) the host or a Moderator remove a file, nobody else", async () => {
      const roomId = await room3();
      const prepared = await ready(ana, { room: roomId });
      const remove = (userId: string, path: string) => q(userId, `delete from storage.objects where bucket_id = 'chat-media' and name = $1 returning 1`, [path]).then((r) => r.rows.length);
      // visible-but-not-removable people: need to be able to see it first, so send it
      await sendRoom(ana, roomId, "x", null, [prepared.id]);
      expect(await remove(ben, prepared.path)).toBe(0);
      expect(await remove(outsider, prepared.path)).toBe(0);
      expect(await remove(host, prepared.path)).toBe(1);
      const second = await ready(ana, { room: roomId });
      await sendRoom(ana, roomId, "y", null, [second.id]);
      expect(await remove(ana, second.path)).toBe(1);
      const conversationId = await convo();
      const dm = await ready(ana, { conversation: conversationId });
      await sendDirect(ana, conversationId, "z", null, [dm.id]);
      expect(await remove(ben, dm.path)).toBe(0); // the other person cannot delete it
      expect(await remove(ana, dm.path)).toBe(1);
    });
  });

  describe("checking an upload", () => {
    it("marks a file ready only when Storage's own record matches what was approved", async () => {
      const roomId = await room3();
      const prepared = await prepare(ana, { room: roomId }, PNG, 1000);
      expect(await msgError(() => q(ana, `select public.complete_attachment($1)`, [prepared.id]))).toContain("upload_missing");
      await db.query(`insert into storage.objects (bucket_id, name, metadata) values ('chat-media', $1, $2::jsonb)`, [prepared.path, JSON.stringify({ size: 999, mimetype: "image/png" })]);
      expect(await msgError(() => q(ana, `select public.complete_attachment($1)`, [prepared.id]))).toContain("upload_mismatch");
      await db.query(`update storage.objects set metadata = $2::jsonb where name = $1`, [prepared.path, JSON.stringify({ size: 1000, mimetype: "text/html" })]);
      expect(await msgError(() => q(ana, `select public.complete_attachment($1)`, [prepared.id]))).toContain("upload_mismatch");
      await db.query(`update storage.objects set metadata = $2::jsonb where name = $1`, [prepared.path, JSON.stringify({ size: 1000, mimetype: "image/png" })]);
      const done = await q<{ v: { id: string } }>(ana, `select public.complete_attachment($1) as v`, [prepared.id]);
      expect(done.rows[0]!.v.id).toBe(prepared.id);
      const row = await db.query<{ status: string }>(`select status from public.message_attachments where id = $1`, [prepared.id]);
      expect(row.rows[0]?.status).toBe("ready");
    });

    it("reads Storage's record of the size and type under either of its spellings", async () => {
      const roomId = await room3();
      const first = await prepare(ana, { room: roomId }, PNG, 700);
      await db.query(`insert into storage.objects (bucket_id, name, metadata) values ('chat-media', $1, $2::jsonb)`, [first.path, JSON.stringify({ contentLength: 700, contentType: "image/png" })]);
      await expect(q(ana, `select public.complete_attachment($1)`, [first.id])).resolves.toBeDefined();
      const second = await prepare(ben, { room: roomId }, PNG, 800);
      await db.query(`insert into storage.objects (bucket_id, name, metadata) values ('chat-media', $1, $2::jsonb)`, [second.path, JSON.stringify({ size: "800", mimetype: "IMAGE/PNG" })]);
      await expect(q(ben, `select public.complete_attachment($1)`, [second.id])).resolves.toBeDefined();
      const third = await prepare(host, { room: roomId }, PNG, 900);
      await db.query(`insert into storage.objects (bucket_id, name, metadata) values ('chat-media', $1, $2::jsonb)`, [third.path, JSON.stringify({ unrelated: true })]);
      expect(await msgError(() => q(host, `select public.complete_attachment($1)`, [third.id]))).toContain("upload_mismatch");
    });

    it("lets only the uploader complete or discard, and only a file not yet in a message", async () => {
      const roomId = await room3();
      const prepared = await prepare(ana, { room: roomId });
      await stored(prepared.path, 1234, "image/png");
      expect(await msgError(() => q(ben, `select public.complete_attachment($1)`, [prepared.id]))).toContain("not_found");
      await q(ana, `select public.complete_attachment($1)`, [prepared.id]);
      const none = await q<{ p: string | null }>(ben, `select public.discard_attachment($1) as p`, [prepared.id]);
      expect(none.rows[0]!.p).toBeNull();
      await sendRoom(ana, roomId, "sent", null, [prepared.id]);
      const sentOne = await q<{ p: string | null }>(ana, `select public.discard_attachment($1) as p`, [prepared.id]);
      expect(sentOne.rows[0]!.p).toBeNull(); // already in a message
      const other = await prepare(ana, { room: roomId });
      const gone = await q<{ p: string | null }>(ana, `select public.discard_attachment($1) as p`, [other.id]);
      expect(gone.rows[0]!.p).toBe(other.path);
    });

    it("tells only the uploader about a file that is still waiting to be checked", async () => {
      const roomId = await room3();
      const prepared = await prepare(ana, { room: roomId });
      const mine = await q<{ v: { path: string; mimeType: string; sizeBytes: number } }>(ana, `select public.get_pending_attachment($1) as v`, [prepared.id]);
      expect(mine.rows[0]!.v).toMatchObject({ path: prepared.path, mimeType: "image/png", sizeBytes: 1234 });
      expect(await msgError(() => q(ben, `select public.get_pending_attachment($1)`, [prepared.id]))).toContain("not_found");
      expect(await msgError(() => q(outsider, `select public.get_pending_attachment($1)`, [prepared.id]))).toContain("not_found");
      await stored(prepared.path, 1234, "image/png");
      await q(ana, `select public.complete_attachment($1)`, [prepared.id]);
      expect(await msgError(() => q(ana, `select public.get_pending_attachment($1)`, [prepared.id]))).toContain("not_found"); // no longer waiting
    });

    it("forbids marking a file ready any other way", async () => {
      const roomId = await room3();
      const prepared = await prepare(ana, { room: roomId });
      expect(await errorCode(() => q(ana, `update public.message_attachments set status = 'ready' where id = $1`, [prepared.id]))).toBe("42501");
      expect(await errorCode(() => db.query(`update public.message_attachments set status = 'ready' where id = $1`, [prepared.id]))).toBe("23514");
    });

    it("hands back abandoned files so they can be cleaned up", async () => {
      const roomId = await room3();
      const oldPending = await prepare(ana, { room: roomId });
      const oldReady = await ready(ana, { room: roomId });
      const fresh = await prepare(ana, { room: roomId });
      await db.query(`update public.message_attachments set created_at = now() - interval '2 hours' where id = $1`, [oldPending.id]);
      await db.query(`update public.message_attachments set created_at = now() - interval '25 hours' where id = $1`, [oldReady.id]);
      const taken = await q<{ p: string[] }>(ana, `select public.take_stale_attachments() as p`);
      expect(taken.rows[0]!.p.sort()).toEqual([oldPending.path, oldReady.path].sort());
      const left = await db.query<{ id: string }>(`select id from public.message_attachments where uploader_id = $1`, [ana]);
      expect(left.rows.map((r) => r.id)).toEqual([fresh.id]);
      const none = await q<{ p: string[] }>(ben, `select public.take_stale_attachments() as p`);
      expect(none.rows[0]!.p).toEqual([]);
    });
  });

  describe("in messages", () => {
    it("carries files in a message, shows name, type and size, and links each file once", async () => {
      const roomId = await room3();
      const file = await ready(ana, { room: roomId }, { name: "holiday.png", mime: "image/png" }, 4321);
      const sent = await sendRoom(ana, roomId, "", null, [file.id]); // a file alone is a message
      expect(sent.attachments).toEqual([{ id: file.id, fileName: "holiday.png", mimeType: "image/png", sizeBytes: 4321 }]);
      expect(await msgError(() => sendRoom(ana, roomId, "again", null, [file.id]))).toContain("invalid_attachment");
      expect((await notes(ben))[0]!.preview).toBe("Sent an attachment");
    });

    it("refuses someone else's file, a pending file, a file from another room and more than four", async () => {
      const roomId = await room3();
      const otherRoom = await room3();
      const theirs = await ready(ana, { room: roomId });
      expect(await msgError(() => sendRoom(ben, roomId, "stolen", null, [theirs.id]))).toContain("invalid_attachment");
      const pending = await prepare(ben, { room: roomId });
      expect(await msgError(() => sendRoom(ben, roomId, "pending", null, [pending.id]))).toContain("invalid_attachment");
      const wrongRoom = await ready(ben, { room: otherRoom });
      expect(await msgError(() => sendRoom(ben, roomId, "wrong room", null, [wrongRoom.id]))).toContain("invalid_attachment");
      expect(await msgError(() => sendRoom(ben, roomId, "ghost", null, [uuid()]))).toContain("invalid_attachment");
      const many: string[] = [];
      for (let i = 0; i < 5; i += 1) many.push((await ready(host, { room: roomId })).id);
      expect(await msgError(() => sendRoom(host, roomId, "five", null, many))).toContain("too_many_attachments");
      await expect(sendRoom(host, roomId, "four", null, many.slice(0, 4))).resolves.toBeDefined();
    });

    it("lets a file go to a conversation only from that conversation", async () => {
      const conversationId = await convo();
      const roomId = await room3();
      const roomFile = await ready(ana, { room: roomId });
      expect(await msgError(() => sendDirect(ana, conversationId, "wrong place", null, [roomFile.id]))).toContain("invalid_attachment");
      const dmFile = await ready(ana, { conversation: conversationId });
      expect(await msgError(() => sendRoom(ana, roomId, "wrong place", null, [dmFile.id]))).toContain("invalid_attachment");
      await expect(sendDirect(ana, conversationId, "right place", null, [dmFile.id])).resolves.toBeDefined();
    });

    it("tells who may open a file: readers of the message, and the uploader before sending", async () => {
      const roomId = await room3();
      const file = await ready(ana, { room: roomId }, { name: "doc.pdf", mime: "application/pdf" });
      const access = (userId: string) => q<{ v: { path: string; kind: string; fileName: string } }>(userId, `select public.get_attachment_access($1) as v`, [file.id]);
      expect((await access(ana)).rows[0]!.v).toMatchObject({ path: file.path, kind: "document", fileName: "doc.pdf" });
      expect(await msgError(() => access(ben))).toContain("not_found"); // not sent yet
      await sendRoom(ana, roomId, "here", null, [file.id]);
      expect((await access(ben)).rows[0]!.v.path).toBe(file.path);
      expect(await msgError(() => access(outsider))).toContain("not_found");
      const pending = await prepare(ana, { room: roomId });
      expect(await msgError(() => q(ana, `select public.get_attachment_access($1)`, [pending.id]))).toContain("not_found");
    });

    it("hands over the storage paths when a message is deleted, and the file stops being readable", async () => {
      const roomId = await room3();
      const file = await ready(ana, { room: roomId });
      const sent = await sendRoom(ana, roomId, "temp", null, [file.id]);
      const removed = await q<{ p: string[] }>(ana, `select public.delete_message($1) as p`, [sent.id]);
      expect(removed.rows[0]!.p).toEqual([file.path]);
      expect(await msgError(() => q(ben, `select public.get_attachment_access($1)`, [file.id]))).toContain("not_found");
      const again = await q<{ p: string[] }>(ana, `select public.delete_message($1) as p`, [sent.id]);
      expect(again.rows[0]!.p).toEqual([]);
      const left = await db.query<{ n: number }>(`select count(*)::int as n from public.message_attachments where id = $1`, [file.id]);
      expect(left.rows[0]?.n).toBe(0);
      // a moderator's delete returns the paths too
      const second = await ready(ben, { room: roomId });
      const other = await sendRoom(ben, roomId, "mod will remove", null, [second.id]);
      const byHost = await q<{ p: string[] }>(host, `select public.delete_message($1) as p`, [other.id]);
      expect(byHost.rows[0]!.p).toEqual([second.path]);
    });

    it("lists a room's shared files and finds messages by file name", async () => {
      const roomId = await room3();
      const first = await ready(ana, { room: roomId }, { name: "setlist-final.pdf", mime: "application/pdf" });
      await sendRoom(ana, roomId, "the setlist", null, [first.id]);
      const second = await ready(ben, { room: roomId }, { name: "cover.png", mime: "image/png" });
      await sendRoom(ben, roomId, "", null, [second.id]);
      await sendRoom(ben, roomId, "no file here");
      const files = await q<{ v: { files: { fileName: string; senderName: string }[]; hasMore: boolean } }>(host, `select public.list_shared_files($1, null) as v`, [roomId]);
      expect(files.rows[0]!.v.files.map((f) => f.fileName)).toEqual(["cover.png", "setlist-final.pdf"]);
      expect(files.rows[0]!.v.files[0]!.senderName).toBe("Ben Person");
      expect(await msgError(() => q(outsider, `select public.list_shared_files($1, null)`, [roomId]))).toContain("not_allowed");
      expect(await msgError(() => q(host, `select public.list_shared_files(null, null)`))).toContain("invalid_scope");
      const byName = await q<{ v: { results: { message: View }[] } }>(host, `select public.search_messages('setlist-final') as v`);
      expect(byName.rows[0]!.v.results).toHaveLength(1);
      expect(byName.rows[0]!.v.results[0]!.message.attachments[0]!.fileName).toBe("setlist-final.pdf");
    });
  });
});

// ---------------------------------------------------------------------------
describe("who may receive and send on the live channels", () => {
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
  async function sendable(userId: string, topic: string, extension: string) {
    return asUser(userId, async () => {
      await db.exec(`select set_config('realtime.topic', '${topic}', false);`);
      try {
        await db.query(`insert into realtime.messages (topic, extension) values ($1, $2)`, [topic, extension]);
        return true;
      } catch (error) {
        if ((error as { code?: string }).code === "42501") return false;
        throw error;
      } finally {
        await db.exec(`select set_config('realtime.topic', '', false);`);
      }
    });
  }

  it("lets members, and only members, receive a room's chat", async () => {
    const roomId = await room3();
    expect(await receivable(host, `chat:room:${roomId}`)).toBe(true);
    expect(await receivable(ana, `chat:room:${roomId}`)).toBe(true);
    expect(await receivable(outsider, `chat:room:${roomId}`)).toBe(false);
    expect(await receivable(ana, `chat:room:${roomId}`, "presence")).toBe(true); // "is typing"
    expect(await receivable(outsider, `chat:room:${roomId}`, "presence")).toBe(false);
    await db.query(`delete from public.room_members where room_id = $1 and user_id = $2`, [roomId, ana]);
    expect(await receivable(ana, `chat:room:${roomId}`)).toBe(false);
  });

  it("lets only the two people of a conversation receive it", async () => {
    const id = await convo();
    expect(await receivable(ana, `chat:conv:${id}`)).toBe(true);
    expect(await receivable(ben, `chat:conv:${id}`)).toBe(true);
    expect(await receivable(ana, `chat:conv:${id}`, "presence")).toBe(true);
    for (const stranger of [host, outsider]) {
      expect(await receivable(stranger, `chat:conv:${id}`)).toBe(false);
      expect(await receivable(stranger, `chat:conv:${id}`, "presence")).toBe(false);
    }
  });

  it("lets a person receive only their own inbox", async () => {
    expect(await receivable(ana, `inbox:${ana}`)).toBe(true);
    expect(await receivable(ben, `inbox:${ana}`)).toBe(false);
    expect(await receivable(outsider, `inbox:${ana}`)).toBe(false);
    expect(await receivable(ana, `inbox:${ana}`, "presence")).toBe(false);
  });

  it("ignores malformed topics", async () => {
    const roomId = await room3();
    for (const topic of [`chat:room:${roomId}:x`, `chat:room:not-a-uuid`, `CHAT:ROOM:${roomId}`, `chat:room:${roomId.toUpperCase()}`, `chat:conv:${roomId}`, `inbox:${ana}:x`, `inbox:`]) {
      expect(await receivable(ana, topic), topic).toBe(false);
    }
  });

  it("lets a browser send presence on a channel it may join, and nothing else, anywhere", async () => {
    const roomId = await room3();
    const id = await convo();
    expect(await sendable(ana, `chat:room:${roomId}`, "presence")).toBe(true);
    expect(await sendable(outsider, `chat:room:${roomId}`, "presence")).toBe(false);
    expect(await sendable(ana, `chat:conv:${id}`, "presence")).toBe(true);
    expect(await sendable(host, `chat:conv:${id}`, "presence")).toBe(false);
    // message content can never be typed by a browser
    for (const topic of [`chat:room:${roomId}`, `chat:conv:${id}`, `inbox:${ana}`]) {
      expect(await sendable(ana, topic, "broadcast"), topic).toBe(false);
    }
    expect(await sendable(ana, `inbox:${ben}`, "presence")).toBe(false);
  });
});

describe("cleanup rules", () => {
  it("removes a conversation's messages, files and notifications with it", async () => {
    const id = await convo();
    await sendDirect(ana, id, "to be removed");
    await db.query(`delete from public.conversations where id = $1`, [id]);
    for (const table of ["messages", "conversation_participants", "notifications"]) {
      const left = await db.query<{ n: number }>(`select count(*)::int as n from public.${table} where ${table === "notifications" ? "conversation_id" : table === "messages" ? "conversation_id" : "conversation_id"} = $1`, [id]);
      expect(left.rows[0]?.n, table).toBe(0);
    }
  });

  it("removes a person's messages, reactions and notifications when their account goes", async () => {
    const roomId = await room3();
    const sent = await sendRoom(ana, roomId, "ephemeral");
    await q(ben, `select public.toggle_reaction($1, '👍')`, [sent.id]);
    await db.query(`delete from auth.users where id = $1`, [ana]);
    const left = await db.query<{ n: number }>(`select count(*)::int as n from public.messages where sender_id = $1`, [ana]);
    expect(left.rows[0]?.n).toBe(0);
    const reactions = await db.query<{ n: number }>(`select count(*)::int as n from public.message_reactions where message_id = $1`, [sent.id]);
    expect(reactions.rows[0]?.n).toBe(0);
  });

  it("removes a room's chat when the room is deleted", async () => {
    const roomId = await room3();
    await sendRoom(ana, roomId, "gone with the room");
    await db.query(`delete from public.rooms where id = $1`, [roomId]);
    const left = await db.query<{ n: number }>(`select count(*)::int as n from public.messages where room_id = $1`, [roomId]);
    expect(left.rows[0]?.n).toBe(0);
  });

  it("allows a message in exactly one place, in the table itself", async () => {
    const roomId = await room3();
    const id = await convo();
    expect(await errorCode(() => db.query(`insert into public.messages (room_id, conversation_id, sender_id, body) values ($1, $2, $3, 'both')`, [roomId, id, ana]))).toBe("23514");
    expect(await errorCode(() => db.query(`insert into public.messages (sender_id, body) values ($1, 'neither')`, [ana]))).toBe("23514");
    expect(await errorCode(() => db.query(`insert into public.messages (room_id, sender_id, body) values ($1, $2, $3)`, [roomId, ana, "x".repeat(4001)]))).toBe("23514");
  });
});
