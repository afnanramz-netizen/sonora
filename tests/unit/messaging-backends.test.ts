import { afterEach, describe, expect, it, vi } from "vitest";

import { ConnectionClosed } from "@/features/messaging/engine/channels";
import { ChatHub } from "@/features/messaging/engine/hub";
import { SupabaseInboxBackend } from "@/features/messaging/engine/supabase-inbox-backend";
import { SupabaseThreadBackend } from "@/features/messaging/engine/supabase-thread-backend";
import type { InboxEvents, ThreadEvents } from "@/features/messaging/engine/types";

import { CONVERSATION, ME, OTHER, ROOM, THIRD, conversation, message, person } from "./messaging-fakes";

const CONFIG = { supabaseUrl: "https://project.example.co", publishableKey: "sb_publishable_test" };

/** How long a channel takes to finish joining (0 = at once). */
let joinDelayMs = 0;

class FakeChannel {
  readonly handlers: { type: string; event: string; callback: (frame: unknown) => void }[] = [];
  presence: Record<string, { typing?: unknown }[]> = {};
  tracked: unknown[] = [];
  joined = false;
  constructor(
    readonly topic: string,
    readonly options: unknown,
  ) {}
  on(type: string, filter: { event: string }, callback: (frame: unknown) => void) {
    // Like the real library: a channel that has been joined takes no new listeners.
    if (this.joined) throw new Error(`cannot add \`${type}\` callbacks for ${this.topic} after \`subscribe()\`.`);
    this.handlers.push({ type, event: filter.event, callback });
    return this;
  }
  subscribe(callback: (status: string) => void) {
    this.joined = true;
    if (joinDelayMs > 0) setTimeout(() => callback("SUBSCRIBED"), joinDelayMs);
    else queueMicrotask(() => callback("SUBSCRIBED"));
    return this;
  }
  presenceState() {
    return this.presence;
  }
  async track(payload: unknown) {
    this.tracked.push(payload);
    return "ok";
  }
  emit(event: string, payload: unknown) {
    for (const handler of this.handlers.filter((h) => h.event === event && h.type === "broadcast")) handler.callback({ payload });
  }
  sync() {
    for (const handler of this.handlers.filter((h) => h.type === "presence")) handler.callback({});
  }
}

function setup() {
  /** Every channel ever made, and the ones still on the connection. */
  const channels: FakeChannel[] = [];
  const active: FakeChannel[] = [];
  const results: Record<string, unknown> = {};
  const errors: Record<string, unknown> = {};
  const rpc = vi.fn(async (...call: [name: string, args?: Record<string, unknown>]) => ({ data: results[call[0]] ?? null, error: errors[call[0]] ?? null }));
  const removeChannel = vi.fn(async (channel: FakeChannel) => {
    // Removing takes a moment, as it does for real.
    await new Promise((resolve) => setTimeout(resolve, 5));
    const at = active.indexOf(channel);
    if (at >= 0) active.splice(at, 1);
    return "ok";
  });
  const client = {
    // Like the real library: asking for a name that is already there returns THAT channel.
    channel: (topic: string, options: unknown) => {
      const existing = active.find((channel) => channel.topic === `realtime:${topic}`);
      if (existing) return existing;
      const channel = new FakeChannel(`realtime:${topic}`, options);
      channels.push(channel);
      active.push(channel);
      return channel;
    },
    getChannels: () => [...active],
    removeChannel,
    rpc,
  };
  const live = { client, currentToken: () => "t", close: vi.fn() };
  const hub = new ChatHub(CONFIG, async () => live as never);
  return { channels, active, results, errors, rpc, removeChannel, live, hub };
}
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const events = (): ThreadEvents => ({ onMessage: vi.fn(), onEdited: vi.fn(), onDeleted: vi.fn(), onReactions: vi.fn(), onPinned: vi.fn(), onRead: vi.fn(), onTyping: vi.fn(), onReconnected: vi.fn() });

describe("a room's chat connection", () => {
  const room = () => {
    const s = setup();
    const backend = new SupabaseThreadBackend(s.hub, { kind: "room", roomId: ROOM }, ME, (async () => new Response(JSON.stringify({ ok: true, data: { files: 0, filesRemoved: true } }))) as never);
    return { ...s, backend };
  };

  it("joins one PRIVATE channel for the room with presence under my own id, and announces I am not typing", async () => {
    const s = room();
    await s.backend.connect(events());
    expect(s.channels).toHaveLength(1);
    expect(s.channels[0]!.topic).toBe(`realtime:chat:room:${ROOM}`);
    expect(s.channels[0]!.options).toEqual({ config: { private: true, presence: { key: ME } } });
    expect(s.channels[0]!.tracked).toEqual([{ typing: false }]);
  });

  it("checks that the server has chat and that I am in the room BEFORE opening a channel", async () => {
    const missing = room();
    missing.errors["list_pinned_messages"] = { code: "PGRST202", message: "Could not find the function public.list_pinned_messages" };
    await expect(missing.backend.connect(events())).rejects.toMatchObject({ code: "PGRST202" });
    expect(missing.channels).toHaveLength(0);
    const outsider = room();
    outsider.errors["list_pinned_messages"] = { message: "not_allowed", code: "42501" };
    await expect(outsider.backend.connect(events())).rejects.toMatchObject({ message: "not_allowed" });
    expect(outsider.channels).toHaveLength(0);
  });

  it("hands on messages, edits, deletes and pins, checking each one's shape first", async () => {
    const s = room();
    const e = events();
    await s.backend.connect(e);
    const m = message(1);
    const channel = s.channels[0]!;
    channel.emit("message", { kind: "message", message: m });
    channel.emit("edited", { message: { ...m, body: "x" } });
    channel.emit("deleted", { message: m });
    channel.emit("pinned", { message: m });
    channel.emit("message", { message: { ...m, id: "not-a-uuid" } });
    channel.emit("message", {});
    channel.emit("message", undefined);
    expect(e.onMessage).toHaveBeenCalledTimes(1);
    expect(e.onEdited).toHaveBeenCalledTimes(1);
    expect(e.onDeleted).toHaveBeenCalledTimes(1);
    expect(e.onPinned).toHaveBeenCalledTimes(1);
  });

  it("hands on reactions and read receipts, ignoring malformed ones", async () => {
    const s = room();
    const e = events();
    await s.backend.connect(e);
    const channel = s.channels[0]!;
    channel.emit("reactions", { messageId: "m1", reactions: [{ emoji: "👍", userIds: [ME] }] });
    channel.emit("reactions", { messageId: "m1", reactions: "nope" });
    channel.emit("reactions", { reactions: [] });
    channel.emit("read", { userId: OTHER, seq: 7 });
    channel.emit("read", { userId: OTHER, seq: "7" });
    expect(e.onReactions).toHaveBeenCalledTimes(1);
    expect(e.onReactions).toHaveBeenCalledWith("m1", [{ emoji: "👍", userIds: [ME] }]);
    expect(e.onRead).toHaveBeenCalledTimes(1);
    expect(e.onRead).toHaveBeenCalledWith(OTHER, 7);
  });

  it("reports who is typing from the channel's presence, not counting me", async () => {
    const s = room();
    const e = events();
    await s.backend.connect(e);
    const channel = s.channels[0]!;
    channel.presence = { [ME]: [{ typing: true }], [OTHER]: [{ typing: true }], [THIRD]: [{ typing: false }] };
    channel.sync();
    expect(e.onTyping).toHaveBeenCalledWith([OTHER]);
  });

  it("calls the database functions with the right names and my room", async () => {
    const s = room();
    await s.backend.connect(events());
    const m = message(1);
    s.results["list_room_messages"] = { messages: [m], hasMore: true, readSeq: 3, muted: true };
    s.results["list_pinned_messages"] = [m];
    s.results["send_room_message"] = m;
    s.results["edit_message"] = m;
    s.results["pin_message"] = m;
    s.results["toggle_reaction"] = { added: true, reactions: [{ emoji: "🎉", userIds: [ME] }] };
    const page = await s.backend.list(50, 30);
    expect(page).toMatchObject({ hasMore: true, readSeq: 3, muted: true, otherReadSeq: null });
    expect(page.messages).toHaveLength(1);
    expect(await s.backend.listPinned()).toHaveLength(1);
    await s.backend.send({ body: "hi", replyTo: m.id, attachmentIds: ["a1"] });
    await s.backend.edit(m.id, "new");
    await s.backend.pin(m.id, true);
    expect(await s.backend.react(m.id, "🎉")).toEqual([{ emoji: "🎉", userIds: [ME] }]);
    await s.backend.markRead(9, true);
    await s.backend.setMuted(true);
    const calls = Object.fromEntries(s.rpc.mock.calls.map(([name, args]) => [name, args]));
    expect(calls).toMatchObject({
      list_room_messages: { p_room_id: ROOM, p_before_seq: 50, p_limit: 30 },
      list_pinned_messages: { p_room_id: ROOM },
      send_room_message: { p_room_id: ROOM, p_body: "hi", p_reply_to: m.id, p_attachment_ids: ["a1"] },
      edit_message: { p_message_id: m.id, p_body: "new" },
      pin_message: { p_message_id: m.id, p_pinned: true },
      toggle_reaction: { p_message_id: m.id, p_emoji: "🎉" },
      mark_room_read: { p_room_id: ROOM, p_seq: 9, p_viewing: true },
      set_room_chat_muted: { p_room_id: ROOM, p_muted: true },
    });
  });

  it("sends a sticker or a GIF with its kind and details, and plain text with only the usual four values", async () => {
    const s = room();
    await s.backend.connect(events());
    s.results["send_room_message"] = message(1);
    const args = () => s.rpc.mock.calls.filter(([name]) => name === "send_room_message").map(([, a]) => a!);
    await s.backend.send({ body: "hi", replyTo: null, attachmentIds: [] });
    await s.backend.send({ body: "", replyTo: null, attachmentIds: [], media: { kind: "sticker", stickerId: "yo" } });
    await s.backend.send({ body: "", replyTo: "r1", attachmentIds: [], media: { kind: "gif", gif: { id: "aaaaa11111", width: 200, height: 120, title: "Cat" } } });
    const [text, sticker, gif] = args();
    expect(Object.keys(text!).sort()).toEqual(["p_attachment_ids", "p_body", "p_reply_to", "p_room_id"]);
    expect(sticker).toMatchObject({ p_kind: "sticker", p_sticker_id: "yo", p_body: "" });
    expect(Object.keys(sticker!)).not.toContain("p_gif");
    expect(gif).toMatchObject({ p_kind: "gif", p_reply_to: "r1", p_gif: { id: "aaaaa11111", width: 200, height: 120, title: "Cat" } });
    expect(Object.keys(gif!)).not.toContain("p_sticker_id");
    // nothing but the id, size and title of a GIF is passed on
    expect(Object.keys((gif as { p_gif: object }).p_gif).sort()).toEqual(["height", "id", "title", "width"]);
  });

  it("sends the sender nowhere: no function takes a sender id", async () => {
    const s = room();
    await s.backend.connect(events());
    s.results["send_room_message"] = message(1);
    await s.backend.send({ body: "hi", replyTo: null, attachmentIds: [] });
    const args = s.rpc.mock.calls.find(([name]) => name === "send_room_message")![1]!;
    expect(Object.keys(args).sort()).toEqual(["p_attachment_ids", "p_body", "p_reply_to", "p_room_id"]);
  });

  it("refuses a server answer that is not a message", async () => {
    const s = room();
    await s.backend.connect(events());
    s.results["send_room_message"] = { nonsense: true };
    await expect(s.backend.send({ body: "hi", replyTo: null, attachmentIds: [] })).rejects.toThrow(/unexpected/);
    s.results["toggle_reaction"] = { added: true, reactions: 5 };
    await expect(s.backend.react("m", "👍")).rejects.toThrow(/unexpected/);
  });

  it("passes on a database refusal as it is, so it can be explained", async () => {
    const s = room();
    await s.backend.connect(events());
    s.errors["send_room_message"] = { message: "room_closed", code: "55000" };
    await expect(s.backend.send({ body: "hi", replyTo: null, attachmentIds: [] })).rejects.toMatchObject({ message: "room_closed" });
  });

  it("announces typing through presence only, never through a message", async () => {
    const s = room();
    await s.backend.connect(events());
    s.backend.setTyping(true);
    s.backend.setTyping(false);
    expect(s.channels[0]!.tracked).toEqual([{ typing: false }, { typing: true }, { typing: false }]);
  });

  it("deletes through the app's route so files are removed from storage too", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ ok: true, data: { files: 1, filesRemoved: true } })));
    const s = setup();
    const backend = new SupabaseThreadBackend(s.hub, { kind: "room", roomId: ROOM }, ME, fetcher as never);
    await backend.connect(events());
    await backend.remove("m1");
    expect(fetcher).toHaveBeenCalledWith("/api/v1/chat/messages/m1", expect.objectContaining({ method: "DELETE" }));
    expect(s.rpc.mock.calls.some(([name]) => name === "delete_message")).toBe(false);
  });

  it("leaves the channel and gives the connection back exactly once", async () => {
    const s = room();
    await s.backend.connect(events());
    s.backend.close();
    s.backend.close();
    expect(s.removeChannel).toHaveBeenCalledTimes(1);
    vi.useFakeTimers();
    s.hub.closeNow();
    vi.useRealTimers();
    await flush();
    expect(s.live.close).toHaveBeenCalledTimes(1);
  });
});

afterEach(() => {
  joinDelayMs = 0;
});

describe("closing and opening a chat again at once (React does this in development, and Next.js when a page is hidden and shown)", () => {
  const roomBackend = (s: ReturnType<typeof setup>) => new SupabaseThreadBackend(s.hub, { kind: "room", roomId: ROOM }, ME, (async () => new Response("{}")) as never);

  it("opens the same chat a second time without being refused by the first", async () => {
    const s = setup();
    const first = roomBackend(s);
    await first.connect(events());
    first.close(); // the old channel takes a moment to go
    expect(s.active).toHaveLength(1);
    const second = roomBackend(s);
    const e = events();
    await second.connect(e); // used to throw: cannot add `presence` callbacks ... after `subscribe()`
    expect(s.channels).toHaveLength(2);
    expect(s.active).toHaveLength(1);
    expect(s.active[0]).toBe(s.channels[1]);
    s.channels[1]!.emit("message", { message: { ...message(1) } });
    expect(e.onMessage).toHaveBeenCalledTimes(1);
  });

  it("does the same for the inbox", async () => {
    const s = setup();
    const first = new SupabaseInboxBackend(s.hub, ME);
    await first.connect({ onEvent: vi.fn(), onReconnected: vi.fn() });
    first.close();
    const second = new SupabaseInboxBackend(s.hub, ME);
    const onEvent = vi.fn();
    await second.connect({ onEvent, onReconnected: vi.fn() });
    expect(s.active).toHaveLength(1);
    s.active[0]!.emit("dm", {});
    expect(onEvent).toHaveBeenCalledWith("dm");
  });

  it("leaves nothing behind when closed while still connecting, before and during the channel join", async () => {
    const s = setup();
    const early = roomBackend(s);
    const attempt = early.connect(events());
    early.close(); // before the connection even opened
    await expect(attempt).rejects.toBeInstanceOf(ConnectionClosed);
    expect(s.channels).toHaveLength(0);

    joinDelayMs = 150; // a slow join
    const late = roomBackend(s);
    const joining = late.connect(events());
    await vi.waitFor(() => expect(s.channels).toHaveLength(1), { interval: 2 }); // the channel exists, the join is under way
    late.close();
    await expect(joining).rejects.toBeInstanceOf(ConnectionClosed);
    joinDelayMs = 0;
    await vi.waitFor(() => expect(s.active).toHaveLength(0)); // and it was removed again
    expect(s.channels[0]!.tracked).toEqual([]); // it never announced itself
  });

  it("gives the shared connection back exactly once even when closed while connecting", async () => {
    const s = setup();
    const backend = new SupabaseInboxBackend(s.hub, ME);
    const attempt = backend.connect({ onEvent: vi.fn(), onReconnected: vi.fn() });
    backend.close();
    backend.close();
    await expect(attempt).rejects.toBeInstanceOf(ConnectionClosed);
    vi.useFakeTimers();
    s.hub.closeNow();
    vi.useRealTimers();
    await flush();
    expect(s.live.close).toHaveBeenCalledTimes(1);
  });
});

describe("a private conversation's connection", () => {
  const dm = () => {
    const s = setup();
    return { ...s, backend: new SupabaseThreadBackend(s.hub, { kind: "conversation", conversationId: CONVERSATION }, ME) };
  };

  it("checks the conversation is mine before opening a channel", async () => {
    const s = dm();
    s.errors["get_conversation"] = { message: "not_allowed", code: "42501" };
    await expect(s.backend.connect(events())).rejects.toMatchObject({ message: "not_allowed" });
    expect(s.channels).toHaveLength(0);
  });

  it("joins the conversation's private channel", async () => {
    const s = dm();
    await s.backend.connect(events());
    expect(s.channels[0]!.topic).toBe(`realtime:chat:conv:${CONVERSATION}`);
    expect(s.channels[0]!.options).toEqual({ config: { private: true, presence: { key: ME } } });
  });

  it("reads the first page together with the read positions, and later pages without them", async () => {
    const s = dm();
    await s.backend.connect(events());
    s.results["list_direct_messages"] = { messages: [message(5, { roomId: null, conversationId: CONVERSATION })], hasMore: false };
    s.results["get_conversation"] = conversation({ readSeq: 4, otherReadSeq: 5, muted: true });
    const first = await s.backend.list(null, 30);
    expect(first).toMatchObject({ readSeq: 4, otherReadSeq: 5, muted: true });
    // one call when connecting (the check that the chat exists and is mine) and one for the first page
    expect(s.rpc.mock.calls.filter(([name]) => name === "get_conversation")).toHaveLength(2);
    const older = await s.backend.list(5, 30);
    expect(older.otherReadSeq).toBeNull();
    expect(s.rpc.mock.calls.filter(([name]) => name === "get_conversation")).toHaveLength(2);
    expect(s.rpc.mock.calls.find(([name]) => name === "list_direct_messages")![1]).toEqual({ p_conversation_id: CONVERSATION, p_before_seq: null, p_limit: 30 });
  });

  it("uses the private-message functions for everything else", async () => {
    const s = dm();
    await s.backend.connect(events());
    s.results["send_direct_message"] = message(1, { roomId: null, conversationId: CONVERSATION });
    await s.backend.send({ body: "hi", replyTo: null, attachmentIds: [] });
    await s.backend.markRead(null, false);
    await s.backend.setMuted(false);
    expect(await s.backend.listPinned()).toEqual([]);
    const names = s.rpc.mock.calls.map(([name]) => name);
    expect(names).toEqual(["get_conversation", "send_direct_message", "mark_conversation_read", "set_conversation_muted"]);
    expect(s.rpc.mock.calls[1]![1]).toMatchObject({ p_conversation_id: CONVERSATION });
    expect(person(ME).id).toBe(ME);
  });
});

describe("the inbox connection", () => {
  const inbox = () => {
    const s = setup();
    return { ...s, backend: new SupabaseInboxBackend(s.hub, ME) };
  };
  const inboxEvents = (): InboxEvents => ({ onEvent: vi.fn(), onReconnected: vi.fn() });

  it("checks that the server has chat first, so a missing migration is told apart before any channel opens", async () => {
    const s = inbox();
    s.errors["get_chat_summary"] = { code: "PGRST202", message: "Could not find the function public.get_chat_summary" };
    await expect(s.backend.connect(inboxEvents())).rejects.toMatchObject({ code: "PGRST202" });
    expect(s.channels).toHaveLength(0);
  });

  it("listens on the person's own private inbox only, and reports each kind of poke", async () => {
    const s = inbox();
    const e = inboxEvents();
    await s.backend.connect(e);
    expect(s.channels).toHaveLength(1);
    expect(s.channels[0]!.topic).toBe(`realtime:inbox:${ME}`);
    expect(s.channels[0]!.options).toEqual({ config: { private: true } });
    s.channels[0]!.emit("notification", {});
    s.channels[0]!.emit("dm", {});
    s.channels[0]!.emit("read", {});
    expect((e.onEvent as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0])).toEqual(["notification", "dm", "read"]);
  });

  it("calls the right functions, and only ever acts as me", async () => {
    const s = inbox();
    await s.backend.connect(inboxEvents());
    s.results["get_chat_summary"] = { notifications: 1, directUnread: 2, rooms: [{ roomId: ROOM, unread: 3 }] };
    s.results["list_conversations"] = [conversation()];
    s.results["get_conversation"] = conversation();
    s.results["get_or_create_conversation"] = CONVERSATION;
    s.results["list_notifications"] = { items: [], hasMore: false };
    s.results["get_notification_preferences"] = { directMessages: true, roomMessages: false, mentions: true, reactions: true };
    s.results["set_notification_preferences"] = { directMessages: true, roomMessages: true, mentions: false, reactions: true };
    s.results["search_messages"] = { results: [], hasMore: false };
    s.results["list_shared_files"] = { files: [], hasMore: false };
    expect(await s.backend.summary()).toEqual({ notifications: 1, directUnread: 2, rooms: { [ROOM]: 3 } });
    expect(await s.backend.conversations("be")).toHaveLength(1);
    expect((await s.backend.conversation(CONVERSATION)).id).toBe(CONVERSATION);
    expect(await s.backend.openConversation(OTHER)).toBe(CONVERSATION);
    await s.backend.notifications();
    await s.backend.markNotificationsRead(["n1"]);
    await s.backend.markNotificationsRead(null);
    expect((await s.backend.preferences()).roomMessages).toBe(false);
    await s.backend.setPreferences({ mentions: false });
    await s.backend.setPreferences({ follows: false, recommendations: true });
    await s.backend.setPreferences({ achievements: false, community: false });
    await s.backend.setPreferences({ recommendations: false });
    await s.backend.touchPresence();
    await s.backend.search("hello", { roomId: ROOM }, 40);
    await s.backend.sharedFiles({ kind: "conversation", conversationId: CONVERSATION }, null);
    const byName = (name: string) => s.rpc.mock.calls.filter(([n]) => n === name).map(([, args]) => args);
    expect(byName("list_conversations")).toEqual([{ p_search: "be", p_limit: 50 }]);
    expect(byName("get_or_create_conversation")).toEqual([{ p_other: OTHER }]);
    expect(byName("mark_notifications_read")).toEqual([{ p_ids: ["n1"] }, { p_ids: null }]);
    // The four newer switches are sent only when one of them was changed.
    expect(byName("set_notification_preferences")).toEqual([
      { p_direct_messages: null, p_room_messages: null, p_mentions: false, p_reactions: null },
      { p_direct_messages: null, p_room_messages: null, p_mentions: null, p_reactions: null, p_follows: false, p_recommendations: true },
      { p_direct_messages: null, p_room_messages: null, p_mentions: null, p_reactions: null, p_achievements: false, p_community: false },
      { p_direct_messages: null, p_room_messages: null, p_mentions: null, p_reactions: null, p_recommendations: false }, // "off" is sent too
    ]);
    expect(byName("search_messages")).toEqual([{ p_query: "hello", p_room_id: ROOM, p_conversation_id: null, p_before_seq: 40, p_limit: 20 }]);
    expect(byName("list_shared_files")).toEqual([{ p_room_id: null, p_conversation_id: CONVERSATION, p_before_seq: null, p_limit: 20 }]);
    for (const [, args] of s.rpc.mock.calls) expect(Object.keys(args ?? {}).some((key) => /user|sender|owner/i.test(key) && key !== "p_other")).toBe(false);
  });

  it("refuses an answer that is not a conversation", async () => {
    const s = inbox();
    await s.backend.connect(inboxEvents());
    s.results["get_conversation"] = { nonsense: 1 };
    await expect(s.backend.conversation(CONVERSATION)).rejects.toThrow(/unexpected/);
    s.results["get_or_create_conversation"] = { id: 5 };
    await expect(s.backend.openConversation(OTHER)).rejects.toThrow(/unexpected/);
  });

  it("leaves its channel and gives the connection back", async () => {
    const s = inbox();
    await s.backend.connect(inboxEvents());
    s.backend.close();
    s.backend.close();
    expect(s.removeChannel).toHaveBeenCalledTimes(1);
  });
});
