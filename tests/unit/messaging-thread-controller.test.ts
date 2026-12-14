import { beforeEach, describe, expect, it } from "vitest";

import { ThreadController } from "@/features/messaging/engine/thread-controller";
import type { ThreadScope } from "@/lib/messaging/types";

import { FakeClock, FakeThreadBackend, FakeTransport, deferred, emptyPage, flush, threadDeps } from "./messaging-engine-fakes";
import { CONVERSATION, ME, OTHER, ROOM, THIRD, message, person, reaction } from "./messaging-fakes";

const roomScope: ThreadScope = { kind: "room", roomId: ROOM };
const convScope: ThreadScope = { kind: "conversation", conversationId: CONVERSATION };

function setup(scope: ThreadScope = roomScope, options: { maxFileBytes?: number } = {}) {
  const clock = new FakeClock();
  const backend = new FakeThreadBackend();
  const transport = new FakeTransport();
  const deps = threadDeps(clock);
  const controller = new ThreadController(scope, ME, () => backend, transport, options, deps);
  return { clock, backend, transport, deps, controller, snap: () => controller.getSnapshot() };
}
async function ready(s = setup(), page = emptyPage()) {
  s.backend.pagesByCursor.set(null, page);
  s.controller.activate();
  await flush();
  return s;
}
const mine = (seq: number, extra = {}) => message(seq, { sender: person(ME, "Me"), ...extra });

describe("opening a chat", () => {
  it("connects, loads the newest page and works out where the unread messages start", async () => {
    const s = setup();
    s.backend.pagesByCursor.set(null, emptyPage({ messages: [message(1), message(2), message(3), mine(4)], hasMore: true, readSeq: 1, muted: true }));
    s.backend.pinned = [message(2, { pinnedAt: "2026-12-14T12:00:00Z" })];
    expect(s.snap().status).toBe("idle");
    s.controller.activate();
    expect(s.snap().status).toBe("loading");
    await flush();
    expect(s.snap()).toMatchObject({ status: "ready", hasMore: true, readSeq: 1, muted: true, unreadFromSeq: 2 });
    expect(s.snap().messages.map((m) => m.seq)).toEqual([1, 2, 3, 4]);
    expect(s.snap().pinned).toHaveLength(1);
    expect(s.backend.connects).toBe(1);
  });

  it("does not ask for pinned messages in a private conversation", async () => {
    const s = setup(convScope);
    s.backend.pinned = [message(1)];
    s.backend.pagesByCursor.set(null, emptyPage({ otherReadSeq: 3 }));
    s.controller.activate();
    await flush();
    expect(s.snap().pinned).toEqual([]);
    expect(s.snap().otherReadSeq).toBe(3);
  });

  it("says chat is not available when the server has no chat support, and offers a retry for other failures", async () => {
    const s = setup();
    s.backend.connectError = { code: "PGRST202", message: "Could not find the function public.list_room_messages" };
    s.controller.activate();
    await flush();
    expect(s.snap().status).toBe("unavailable");
    expect(s.snap().error).toMatch(/not available yet/);

    const t = setup();
    t.backend.listError = new TypeError("Failed to fetch");
    t.controller.activate();
    await flush();
    expect(t.snap().status).toBe("error");
    t.backend.listError = null;
    t.backend.pagesByCursor.set(null, emptyPage({ messages: [message(1)] }));
    t.controller.retryLoad();
    await flush();
    expect(t.snap().status).toBe("ready");
    expect(t.snap().messages).toHaveLength(1);
    expect(t.backend.closes).toBe(1); // the failed attempt's connection was let go
  });

  it("keeps live messages that arrive while the first page is still loading", async () => {
    const s = setup();
    const gate = deferred<void>();
    const original = s.backend.list.bind(s.backend);
    s.backend.list = async (before) => {
      await gate.promise;
      return original(before);
    };
    s.backend.pagesByCursor.set(null, emptyPage({ messages: [message(1), message(2)] }));
    s.controller.activate();
    await flush();
    s.backend.events.onMessage(message(3));
    gate.resolve();
    await flush();
    expect(s.snap().messages.map((m) => m.seq)).toEqual([1, 2, 3]);
  });

  it("ignores everything that comes back after dispose", async () => {
    const s = setup();
    const gate = deferred<void>();
    const original = s.backend.list.bind(s.backend);
    s.backend.list = async (before) => {
      await gate.promise;
      return original(before);
    };
    s.backend.pagesByCursor.set(null, emptyPage({ messages: [message(1)] }));
    s.controller.activate();
    await flush();
    s.controller.dispose();
    gate.resolve();
    await flush();
    expect(s.snap().messages).toEqual([]);
    expect(s.backend.closes).toBe(1);
  });

  it("can be stopped and started again, any number of times (React runs effects twice)", async () => {
    const s = await ready(setup(), emptyPage({ messages: [message(1)] }));
    s.controller.dispose();
    s.controller.activate();
    s.controller.dispose();
    s.controller.activate();
    await flush();
    expect(s.snap().status).toBe("ready");
    expect(s.snap().messages).toHaveLength(1);
    expect(s.backend.connects).toBe(3);
    s.backend.events.onMessage(message(2));
    expect(s.snap().messages).toHaveLength(2);
    s.controller.activate(); // a second activate in a row changes nothing
    expect(s.backend.connects).toBe(3);
  });

  it("stops listening to a backend that was closed", async () => {
    const s = await ready();
    const stale = s.backend.events;
    s.controller.dispose();
    stale.onMessage(message(5));
    stale.onReactions("x", []);
    expect(s.snap().messages).toEqual([]);
  });
});

describe("live messages", () => {
  it("adds, edits, deletes, reacts and pins from the channel, and never lists a message twice", async () => {
    const first = message(1);
    const s = await ready(setup(), emptyPage({ messages: [first] }));
    const e = s.backend.events;
    const second = message(2);
    e.onMessage(second);
    e.onMessage(second);
    expect(s.snap().messages.map((m) => m.seq)).toEqual([1, 2]);
    e.onEdited({ ...second, body: "changed", editedAt: "2026-12-14T12:30:00Z" });
    expect(s.snap().messages[1]).toMatchObject({ body: "changed" });
    e.onReactions(second.id, [reaction("🔥", OTHER)]);
    expect(s.snap().messages[1]!.reactions).toEqual([reaction("🔥", OTHER)]);
    e.onPinned({ ...second, pinnedAt: "2026-12-14T12:40:00Z" });
    expect(s.snap().pinned.map((m) => m.id)).toEqual([second.id]);
    e.onDeleted({ ...second, body: "", deletedAt: "2026-12-14T12:50:00Z", pinnedAt: null });
    expect(s.snap().messages[1]).toMatchObject({ body: "", deletedAt: "2026-12-14T12:50:00Z" });
    expect(s.snap().pinned).toEqual([]);
  });

  it("ignores messages that belong to another room or conversation", async () => {
    const s = await ready();
    s.backend.events.onMessage(message(1, { roomId: "ffffffff-0000-4000-8000-000000000009" }));
    s.backend.events.onMessage(message(2, { roomId: null, conversationId: CONVERSATION }));
    expect(s.snap().messages).toEqual([]);
  });

  it("shows who is typing, never counting me", async () => {
    const s = await ready();
    s.backend.events.onTyping([OTHER, ME, THIRD]);
    expect(s.snap().typing).toEqual([OTHER, THIRD]);
    s.backend.events.onTyping([]);
    expect(s.snap().typing).toEqual([]);
  });

  it("moves the other person's read position forward only", async () => {
    const s = await ready(setup(convScope), emptyPage({ otherReadSeq: 5 }));
    s.backend.events.onRead(OTHER, 3);
    expect(s.snap().otherReadSeq).toBe(5);
    s.backend.events.onRead(OTHER, 8);
    expect(s.snap().otherReadSeq).toBe(8);
    s.backend.events.onRead(ME, 99);
    expect(s.snap().otherReadSeq).toBe(8);
  });

  it("catches up after the connection drops and returns, taking the fresh copy of each message", async () => {
    const s = await ready(setup(), emptyPage({ messages: [message(1, { body: "old" }), message(2)] }));
    const fresh = { ...s.snap().messages[0]!, body: "edited while away", editedAt: "2026-12-14T13:00:00Z" };
    s.backend.pagesByCursor.set(null, emptyPage({ messages: [fresh, s.snap().messages[1]!, message(3)] }));
    s.backend.events.onReconnected();
    await flush();
    expect(s.snap().messages.map((m) => m.body)).toEqual(["edited while away", "message 2", "message 3"]);
  });
});

describe("older messages", () => {
  it("pages back from the oldest message and stops when there are no more", async () => {
    const s = setup();
    s.backend.pagesByCursor.set(10, emptyPage({ messages: [message(7), message(8), message(9)], hasMore: true }));
    s.backend.pagesByCursor.set(7, emptyPage({ messages: [message(5), message(6)], hasMore: false }));
    await ready(s, emptyPage({ messages: [message(10), message(11)], hasMore: true }));
    await s.controller.loadOlder();
    expect(s.snap().messages.map((m) => m.seq)).toEqual([7, 8, 9, 10, 11]);
    expect(s.snap().hasMore).toBe(true);
    await s.controller.loadOlder();
    expect(s.snap().messages.map((m) => m.seq)).toEqual([5, 6, 7, 8, 9, 10, 11]);
    expect(s.snap().hasMore).toBe(false);
    const calls = s.backend.listCalls.length;
    await s.controller.loadOlder();
    expect(s.backend.listCalls.length).toBe(calls); // nothing more to ask for
  });

  it("asks once even if the person scrolls twice", async () => {
    const s = setup();
    await ready(s, emptyPage({ messages: [message(10)], hasMore: true }));
    const gate = deferred<void>();
    const original = s.backend.list.bind(s.backend);
    s.backend.list = async (before) => {
      await gate.promise;
      return original(before);
    };
    const first = s.controller.loadOlder();
    const second = s.controller.loadOlder();
    expect(s.snap().loadingOlder).toBe(true);
    gate.resolve();
    await Promise.all([first, second]);
    expect(s.backend.listCalls.filter((c) => c === 10)).toHaveLength(1);
    expect(s.snap().loadingOlder).toBe(false);
  });

  it("shows a notice and lets the person try again when an older page fails", async () => {
    const s = await ready(setup(), emptyPage({ messages: [message(10)], hasMore: true }));
    s.backend.listError = new TypeError("Failed to fetch");
    await s.controller.loadOlder();
    expect(s.snap().loadingOlder).toBe(false);
    expect(s.snap().notice).toMatch(/Couldn't reach SONORA/);
    s.backend.listError = null;
    await s.controller.loadOlder();
    expect(s.snap().hasMore).toBe(false);
  });

  it("jumps to an older message by loading the page that ends after it", async () => {
    const s = setup();
    s.backend.pagesByCursor.set(21, emptyPage({ messages: [message(18), message(19), message(20)], hasMore: true }));
    await ready(s, emptyPage({ messages: [message(50), message(51)], hasMore: true }));
    expect(await s.controller.showAround(20)).toBe(true);
    expect(s.snap().messages.map((m) => m.seq)).toEqual([18, 19, 20, 50, 51]);
    expect(await s.controller.showAround(51)).toBe(true); // already there
    expect(await s.controller.showAround(2)).toBe(false); // nothing around it
  });
});

describe("sending", () => {
  it("shows the message at once as sending, then replaces it with the real one", async () => {
    const s = await ready();
    const gate = deferred<ReturnType<typeof mine>>();
    s.backend.sendImpl = () => gate.promise;
    expect(s.controller.send("  Hello there  ")).toEqual({ ok: true });
    expect(s.snap().outbox).toMatchObject([{ body: "Hello there", status: "sending" }]);
    expect(s.snap().scrollToEnd).toBe(1);
    const real = mine(20, { body: "Hello there" });
    gate.resolve(real);
    await flush();
    expect(s.snap().outbox).toEqual([]);
    expect(s.snap().messages).toEqual([real]);
    expect(s.snap().readSeq).toBe(20);
    expect(s.backend.sends).toEqual([{ body: "Hello there", replyTo: null, attachmentIds: [] }]);
  });

  it("drops the sending line when the live announcement of my own message arrives first", async () => {
    const s = await ready();
    const gate = deferred<ReturnType<typeof mine>>();
    s.backend.sendImpl = () => gate.promise;
    s.controller.send("Hi");
    const real = mine(5, { body: "Hi" });
    s.backend.events.onMessage(real);
    expect(s.snap().outbox).toEqual([]);
    expect(s.snap().messages).toEqual([real]);
    gate.resolve(real);
    await flush();
    expect(s.snap().messages).toHaveLength(1); // not twice
  });

  it("turns a failed send into a visible 'not sent' line that can be retried or removed", async () => {
    const s = await ready();
    s.backend.sendImpl = async () => {
      throw { message: "rate_limited", code: "54000" };
    };
    s.controller.send("Too fast");
    await flush();
    expect(s.snap().outbox).toMatchObject([{ body: "Too fast", status: "failed", error: expect.stringMatching(/too fast/) }]);
    expect(s.snap().messages).toEqual([]);
    const clientId = s.snap().outbox[0]!.clientId;
    s.backend.sendImpl = async () => mine(9, { body: "Too fast" });
    s.controller.retry(clientId);
    expect(s.snap().outbox[0]!.status).toBe("sending");
    await flush();
    expect(s.snap().outbox).toEqual([]);
    expect(s.snap().messages.map((m) => m.body)).toEqual(["Too fast"]);
  });

  it("removes a failed message when the person gives up on it, and frees its files", async () => {
    const s = await ready();
    s.backend.sendImpl = async () => {
      throw new TypeError("Failed to fetch");
    };
    s.controller.addFiles([new File(["x"], "a.png", { type: "image/png" })]);
    await flush();
    s.controller.send("with a file");
    await flush();
    const failed = s.snap().outbox[0]!;
    expect(failed.status).toBe("failed");
    s.controller.discardUnsent(failed.clientId);
    expect(s.snap().outbox).toEqual([]);
    expect(s.transport.discards).toEqual(["att-1"]);
  });

  it("sends messages in the order they were written, even if the first is slow", async () => {
    const s = await ready();
    const first = deferred<ReturnType<typeof mine>>();
    const order: string[] = [];
    s.backend.sendImpl = async (input) => {
      order.push(input.body);
      if (input.body === "one") return first.promise;
      return mine(2, { body: input.body });
    };
    s.controller.send("one");
    s.controller.send("two");
    await flush();
    expect(order).toEqual(["one"]); // two waits its turn
    first.resolve(mine(1, { body: "one" }));
    await flush();
    expect(order).toEqual(["one", "two"]);
    expect(s.snap().messages.map((m) => m.body)).toEqual(["one", "two"]);
  });

  it("refuses an empty message, an over-long one, and sending before the chat is ready", async () => {
    const s = setup();
    expect(s.controller.send("hello")).toMatchObject({ ok: false });
    await ready(s);
    expect(s.controller.send("   ")).toMatchObject({ ok: false, reason: expect.stringMatching(/Write something/) });
    expect(s.controller.send("x".repeat(4001))).toMatchObject({ ok: false, reason: expect.stringMatching(/too long/) });
    expect(s.controller.send("x".repeat(4000))).toEqual({ ok: true });
    await flush();
    expect(s.backend.sends).toHaveLength(1);
  });

  it("sends a reply with the id of the message it answers, then clears the reply", async () => {
    const original = message(1, { body: "the question" });
    const s = await ready(setup(), emptyPage({ messages: [original] }));
    s.controller.setReplyTo(original);
    expect(s.snap().replyTo?.id).toBe(original.id);
    s.controller.send("the answer");
    expect(s.snap().replyTo).toBeNull();
    expect(s.snap().outbox[0]!.replyTo).toMatchObject({ id: original.id, preview: "the question" });
    await flush();
    expect(s.backend.sends[0]).toMatchObject({ replyTo: original.id });
  });

  it("will not reply to a deleted message or one from another chat", async () => {
    const s = await ready();
    s.controller.setReplyTo(message(1, { deletedAt: "2026-12-14T12:00:00Z" }));
    s.controller.setReplyTo(message(2, { roomId: "ffffffff-0000-4000-8000-000000000009" }));
    expect(s.snap().replyTo).toBeNull();
  });
});

describe("stickers and GIFs", () => {
  const gif = { id: "aaaaa11111", width: 200, height: 120, title: "Dancing cat" };

  it("sends a sticker at once as its own message, without touching what is typed or attached", async () => {
    const s = await ready();
    const gate = deferred<ReturnType<typeof mine>>();
    s.backend.sendImpl = () => gate.promise;
    s.controller.addFiles([new File(["x"], "a.png", { type: "image/png" })]);
    await flush();
    expect(s.controller.sendMedia({ kind: "sticker", stickerId: "yo" })).toEqual({ ok: true });
    expect(s.snap().outbox).toMatchObject([{ body: "", media: { kind: "sticker", stickerId: "yo" }, status: "sending", attachments: [] }]);
    expect(s.snap().scrollToEnd).toBe(1);
    expect(s.snap().drafts).toHaveLength(1); // the picture waiting to be sent is still waiting
    await flush();
    expect(s.backend.sends).toEqual([{ body: "", replyTo: null, attachmentIds: [], media: { kind: "sticker", stickerId: "yo" } }]);
    const real = mine(30, { kind: "sticker", sticker: "yo" });
    gate.resolve(real);
    await flush();
    expect(s.snap().outbox).toEqual([]);
    expect(s.snap().messages).toEqual([real]);
  });

  it("sends a GIF with its id, size and title, and answers a message when replying", async () => {
    const original = message(1, { body: "look at this" });
    const s = await ready(setup(), emptyPage({ messages: [original] }));
    s.controller.setReplyTo(original);
    s.controller.sendMedia({ kind: "gif", gif });
    expect(s.snap().replyTo).toBeNull();
    expect(s.snap().outbox[0]!.replyTo).toMatchObject({ id: original.id, preview: "look at this" });
    await flush();
    expect(s.backend.sends[0]).toEqual({ body: "", replyTo: original.id, attachmentIds: [], media: { kind: "gif", gif } });
  });

  it("names a sticker or GIF being replied to by what it is", async () => {
    const sticker = message(1, { kind: "sticker", sticker: "fire", body: "" });
    const s = await ready(setup(), emptyPage({ messages: [sticker] }));
    s.controller.setReplyTo(sticker);
    s.controller.send("nice");
    expect(s.snap().outbox[0]!.replyTo).toMatchObject({ preview: "Sticker" });
  });

  it("will not send before the chat is ready", () => {
    const s = setup();
    expect(s.controller.sendMedia({ kind: "sticker", stickerId: "yo" })).toMatchObject({ ok: false });
    expect(s.snap().outbox).toEqual([]);
  });

  it("keeps a failed sticker visible with Retry, and says plainly when the server has no stickers yet", async () => {
    const s = await ready();
    s.backend.sendImpl = async () => {
      throw { code: "PGRST202", message: "Could not find the function public.send_room_message(p_attachment_ids, p_body, p_kind, p_reply_to, p_room_id, p_sticker_id) in the schema cache" };
    };
    s.controller.sendMedia({ kind: "sticker", stickerId: "yo" });
    await flush();
    expect(s.snap().outbox[0]).toMatchObject({ status: "failed", error: "Stickers and GIFs are not available yet on this server." });
    s.backend.sendImpl = async () => mine(40, { kind: "sticker", sticker: "yo" });
    s.controller.retry(s.snap().outbox[0]!.clientId);
    await flush();
    expect(s.snap().outbox).toEqual([]);
    expect(s.backend.sends.at(-1)).toMatchObject({ media: { kind: "sticker", stickerId: "yo" } }); // retried as a sticker
  });

  it("does not use the 'stickers' wording for a plain text message that fails the same way", async () => {
    const s = await ready();
    s.backend.sendImpl = async () => {
      throw { code: "PGRST202", message: "Could not find the function" };
    };
    s.controller.send("hello");
    await flush();
    expect(s.snap().outbox[0]!.error).toMatch(/Chat is not available/);
  });

  it("will not edit a sticker or a GIF", async () => {
    const sticker = mine(1, { kind: "sticker", sticker: "yo", body: "" });
    const s = await ready(setup(), emptyPage({ messages: [sticker] }));
    s.controller.startEdit(sticker.id);
    expect(s.snap().editingId).toBeNull();
    let asked = 0;
    s.backend.editImpl = async (id, body) => {
      asked += 1;
      return { ...sticker, id, body };
    };
    expect((await s.controller.saveEdit(sticker.id, "words")).ok).toBe(false);
    expect(asked).toBe(0);
    expect(s.snap().messages[0]).toMatchObject({ kind: "sticker", body: "" }); // nothing was changed, or asked of the server
  });
});

describe("edit, delete, react, pin", () => {
  it("edits my own message at once and puts it back with a notice if the server refuses", async () => {
    const original = mine(1, { body: "typo" });
    const s = await ready(setup(), emptyPage({ messages: [original] }));
    s.controller.startEdit(original.id);
    expect(s.snap().editingId).toBe(original.id);
    s.backend.editImpl = async () => {
      throw { message: "rate_limited" };
    };
    const outcome = await s.controller.saveEdit(original.id, "fixed");
    expect(outcome.ok).toBe(false);
    expect(s.snap().messages[0]).toMatchObject({ body: "typo" });
    expect(s.snap().notice).toMatch(/edit was not saved/);

    s.backend.editImpl = async (_id, body) => ({ ...original, body, editedAt: "2026-12-14T13:00:00Z" });
    const second = await s.controller.saveEdit(original.id, "fixed");
    expect(second.ok).toBe(true);
    expect(s.snap().messages[0]).toMatchObject({ body: "fixed", editedAt: "2026-12-14T13:00:00Z" });
  });

  it("only lets me edit my own, undeleted messages, and checks the new text", async () => {
    const theirs = message(1);
    const gone = mine(2, { deletedAt: "2026-12-14T12:00:00Z", body: "" });
    const own = mine(3, { body: "same" });
    const s = await ready(setup(), emptyPage({ messages: [theirs, gone, own] }));
    s.controller.startEdit(theirs.id);
    s.controller.startEdit(gone.id);
    expect(s.snap().editingId).toBeNull();
    expect((await s.controller.saveEdit(theirs.id, "mine now")).ok).toBe(false);
    expect((await s.controller.saveEdit(own.id, "   ")).reason).toMatch(/can't be empty/);
    expect((await s.controller.saveEdit(own.id, "x".repeat(4001))).reason).toMatch(/too long/);
    s.controller.startEdit(own.id);
    expect((await s.controller.saveEdit(own.id, "same")).ok).toBe(true); // unchanged: just closes
    expect(s.snap().editingId).toBeNull();
  });

  it("deletes at once, and brings the message back with a notice if it could not be deleted", async () => {
    const m = mine(1, { body: "keep?", reactions: [reaction("👍", OTHER)], pinnedAt: "2026-12-14T11:00:00Z" });
    const s = await ready(setup(), emptyPage({ messages: [m] }));
    s.backend.pinned = [m];
    s.controller.activate();
    const gate = deferred<void>();
    s.backend.removeImpl = () => gate.promise;
    const pending = s.controller.remove(m.id);
    expect(s.snap().messages[0]).toMatchObject({ body: "", reactions: [], attachments: [] });
    expect(s.snap().messages[0]!.deletedAt).not.toBeNull();
    gate.reject({ message: "not_allowed" });
    await pending;
    expect(s.snap().messages[0]).toMatchObject({ body: "keep?" });
    expect(s.snap().notice).toMatch(/not deleted/);
  });

  it("toggles a reaction at once, confirms it with the server's list, and undoes it on failure", async () => {
    const m = message(1);
    const s = await ready(setup(), emptyPage({ messages: [m] }));
    const gate = deferred<ReturnType<typeof reaction>[]>();
    s.backend.reactImpl = () => gate.promise;
    const pending = s.controller.react(m.id, "🎉");
    expect(s.snap().messages[0]!.reactions).toEqual([reaction("🎉", ME)]);
    gate.resolve([reaction("🎉", ME, OTHER)]);
    await pending;
    expect(s.snap().messages[0]!.reactions).toEqual([reaction("🎉", ME, OTHER)]);

    s.backend.reactImpl = async () => {
      throw { message: "room_closed" };
    };
    await s.controller.react(m.id, "🔥");
    expect(s.snap().messages[0]!.reactions).toEqual([reaction("🎉", ME, OTHER)]);
    expect(s.snap().notice).toMatch(/reaction was not saved/);
  });

  it("does not react to a deleted message", async () => {
    const m = message(1, { deletedAt: "2026-12-14T12:00:00Z", body: "" });
    const s = await ready(setup(), emptyPage({ messages: [m] }));
    await s.controller.react(m.id, "👍");
    expect(s.snap().messages[0]!.reactions).toEqual([]);
  });

  it("pins and unpins in a room, and says why when it cannot", async () => {
    const m = message(1);
    const s = await ready(setup(), emptyPage({ messages: [m] }));
    s.backend.pinImpl = async (id, pinned) => ({ ...m, id, pinnedAt: pinned ? "2026-12-14T12:00:00Z" : null });
    await s.controller.pin(m.id, true);
    expect(s.snap().pinned.map((p) => p.id)).toEqual([m.id]);
    expect(s.snap().messages[0]!.pinnedAt).not.toBeNull();
    await s.controller.pin(m.id, false);
    expect(s.snap().pinned).toEqual([]);
    s.backend.pinImpl = async () => {
      throw { message: "too_many_pins" };
    };
    await s.controller.pin(m.id, true);
    expect(s.snap().notice).toMatch(/up to 10 pinned/);
  });

  it("never pins in a private conversation", async () => {
    const m = message(1, { roomId: null, conversationId: CONVERSATION });
    const s = await ready(setup(convScope), emptyPage({ messages: [m] }));
    let called = false;
    s.backend.pinImpl = async () => {
      called = true;
      return m;
    };
    await s.controller.pin(m.id, true);
    expect(called).toBe(false);
  });

  it("mutes and unmutes, undoing the switch if it could not be saved", async () => {
    const s = await ready();
    await s.controller.setMuted(true);
    expect(s.snap().muted).toBe(true);
    s.backend.mutedError = { message: "not_allowed" };
    await s.controller.setMuted(false);
    expect(s.snap().muted).toBe(true);
    expect(s.snap().notice).not.toBeNull();
    s.controller.dismissNotice();
    expect(s.snap().notice).toBeNull();
  });
});

describe("reading and typing", () => {
  it("marks messages read only while the person is looking, and again as new ones arrive", async () => {
    const s = await ready(setup(), emptyPage({ messages: [message(1), message(2)] }));
    await s.clock.advance(1000);
    expect(s.backend.reads).toEqual([]); // not looking: nothing is marked
    s.controller.setViewing(true);
    await s.clock.advance(300);
    expect(s.backend.reads).toEqual([{ seq: 2, viewing: true }]);
    expect(s.snap().readSeq).toBe(2);
    s.backend.events.onMessage(message(3));
    s.backend.events.onMessage(message(4));
    await s.clock.advance(300);
    expect(s.backend.reads.slice(1)).toEqual([{ seq: 4, viewing: true }]); // two messages, one call
  });

  it("does not mark my own messages as a reason to read, and ignores a failing save", async () => {
    const s = await ready(setup(), emptyPage({ messages: [message(1)] }));
    s.controller.setViewing(true);
    await s.clock.advance(300);
    const count = s.backend.reads.length;
    s.backend.events.onMessage(mine(2));
    await s.clock.advance(300);
    expect(s.backend.reads.length).toBe(count);
    s.backend.readError = new Error("network");
    s.backend.events.onMessage(message(3));
    await s.clock.advance(300);
    expect(s.snap().notice).toBeNull(); // not worth interrupting anyone
  });

  it("renews 'I am looking at this' every minute and ends it when the person looks away", async () => {
    const s = await ready(setup(), emptyPage({ messages: [message(1)] }));
    s.controller.setViewing(true);
    await s.clock.advance(300);
    const afterFirst = s.backend.reads.length;
    await s.clock.advance(60_000);
    expect(s.backend.reads.length).toBeGreaterThan(afterFirst);
    s.controller.setViewing(false);
    expect(s.backend.reads.at(-1)).toEqual({ seq: null, viewing: false });
    const count = s.backend.reads.length;
    await s.clock.advance(180_000);
    expect(s.backend.reads.length).toBe(count); // no more renewals
    expect(s.clock.pending).toBe(0);
  });

  it("says it is typing once, and that it stopped after a pause", async () => {
    const s = await ready();
    s.controller.noteTyping(true);
    s.controller.noteTyping(true);
    s.controller.noteTyping(true);
    expect(s.backend.typing).toEqual([true]);
    await s.clock.advance(3000);
    s.controller.noteTyping(true); // keeps going: the pause timer restarts
    await s.clock.advance(3000);
    expect(s.backend.typing).toEqual([true]);
    await s.clock.advance(1500);
    expect(s.backend.typing).toEqual([true, false]);
  });

  it("stops typing when the text is cleared, when a message is sent and when the chat is closed", async () => {
    const s = await ready();
    s.controller.noteTyping(true);
    s.controller.noteTyping(false);
    expect(s.backend.typing).toEqual([true, false]);
    s.controller.noteTyping(true);
    s.controller.send("done");
    expect(s.backend.typing).toEqual([true, false, true, false]);
    s.controller.noteTyping(true);
    s.controller.dispose();
    expect(s.backend.typing.at(-1)).toBe(false);
  });
});

describe("sharing files", () => {
  const png = (name = "photo.png") => new File(["x".repeat(100)], name, { type: "image/png" });

  it("uploads a file with progress and leaves it ready to attach", async () => {
    const s = await ready();
    const progress: number[] = [];
    s.transport.putImpl = async (_t, _f, onProgress) => {
      onProgress(0.25);
      progress.push(s.snap().drafts[0]!.progress);
      onProgress(0.75);
      progress.push(s.snap().drafts[0]!.progress);
    };
    s.controller.addFiles([png()]);
    expect(s.snap().drafts).toMatchObject([{ name: "photo.png", status: "preparing", kind: "image", previewUrl: "blob:preview-photo.png" }]);
    await flush();
    expect(progress).toEqual([0.25, 0.75]);
    expect(s.snap().drafts[0]).toMatchObject({ status: "ready", progress: 1, attachment: { id: "att-1" } });
    expect(s.transport.prepares).toEqual([{ name: "photo.png", size: 100 }]);
    expect(s.transport.completes).toEqual(["att-1"]);
  });

  it("sends the files with the message and forgets the drafts without discarding them", async () => {
    const s = await ready();
    s.controller.addFiles([png()]);
    await flush();
    expect(s.controller.send("")).toEqual({ ok: true }); // a file alone is a message
    await flush();
    expect(s.backend.sends[0]).toEqual({ body: "", replyTo: null, attachmentIds: ["att-1"] });
    expect(s.snap().drafts).toEqual([]);
    expect(s.transport.discards).toEqual([]);
    expect(s.deps.revoked).toEqual(["blob:preview-photo.png"]);
  });

  it("will not send while a file is still uploading or has failed", async () => {
    const s = await ready();
    const gate = deferred<void>();
    s.transport.putImpl = () => gate.promise;
    s.controller.addFiles([png()]);
    await flush();
    expect(s.snap().drafts[0]!.status).toBe("uploading");
    expect(s.controller.send("hi")).toMatchObject({ ok: false, reason: expect.stringMatching(/Wait for the files/) });
    gate.reject({ message: "boom" });
    await flush();
    expect(s.snap().drafts[0]!.status).toBe("failed");
    expect(s.controller.send("hi")).toMatchObject({ ok: false, reason: expect.stringMatching(/did not upload/) });
    expect(s.backend.sends).toEqual([]);
  });

  it("refuses a wrong type or an oversized file at once, with the reason, and never uploads it", async () => {
    const s = await ready(setup(roomScope, { maxFileBytes: 1000 }));
    s.controller.addFiles([new File(["x"], "virus.exe"), new File(["x".repeat(2000)], "big.png", { type: "image/png" })]);
    expect(s.snap().drafts.map((d) => [d.name, d.status])).toEqual([["virus.exe", "failed"], ["big.png", "failed"]]);
    expect(s.snap().drafts[0]!.error).toMatch(/can't be shared/);
    expect(s.snap().drafts[1]!.error).toMatch(/too large/);
    await flush();
    expect(s.transport.prepares).toEqual([]);
  });

  it("allows at most four files in a message", async () => {
    const s = await ready();
    s.controller.addFiles([png("1.png"), png("2.png"), png("3.png"), png("4.png"), png("5.png")]);
    expect(s.snap().drafts).toHaveLength(4);
    expect(s.snap().notice).toMatch(/up to 4 files/);
  });

  it("shows a refusal from the server, lets the person retry it, and cleans up after a failure", async () => {
    const s = await ready();
    s.transport.prepareImpl = async () => {
      throw { message: "rate_limited" };
    };
    s.controller.addFiles([png()]);
    await flush();
    expect(s.snap().drafts[0]).toMatchObject({ status: "failed", error: expect.stringMatching(/too fast/) });
    s.transport.prepareImpl = async (file) => ({ attachmentId: "att-9", path: "p", uploadUrl: "u", fileName: file.name, mimeType: "image/png", kind: "image" });
    s.controller.retryDraft(s.snap().drafts[0]!.id);
    await flush();
    expect(s.snap().drafts[0]).toMatchObject({ status: "ready" });

    const t = await ready();
    t.transport.completeImpl = async () => {
      throw { message: "upload_mismatch" };
    };
    t.controller.addFiles([png()]);
    await flush();
    expect(t.snap().drafts[0]!.status).toBe("failed");
    expect(t.transport.discards).toEqual(["att-1"]); // the half-done file is cleaned up
  });

  it("cancels an upload in progress: the request is stopped and the file is discarded", async () => {
    const s = await ready();
    let aborted = false;
    s.transport.putImpl = (_t, _f, _p, signal) =>
      new Promise<void>((_resolve, reject) => {
        signal.addEventListener("abort", () => {
          aborted = true;
          reject(Object.assign(new Error("cancelled"), { name: "AbortError" }));
        });
      });
    s.controller.addFiles([png()]);
    await flush();
    s.controller.removeDraft(s.snap().drafts[0]!.id);
    await flush();
    expect(aborted).toBe(true);
    expect(s.snap().drafts).toEqual([]);
    expect(s.transport.discards).toEqual(["att-1"]);
    expect(s.deps.revoked).toEqual(["blob:preview-photo.png"]);
  });

  it("removes a ready file, discarding it from the server", async () => {
    const s = await ready();
    s.controller.addFiles([png()]);
    await flush();
    s.controller.removeDraft(s.snap().drafts[0]!.id);
    expect(s.snap().drafts).toEqual([]);
    expect(s.transport.discards).toEqual(["att-1"]);
  });

  it("throws away drafts when the chat is closed", async () => {
    const s = await ready();
    s.controller.addFiles([png()]);
    await flush();
    s.controller.dispose();
    expect(s.snap().drafts).toEqual([]);
    expect(s.transport.discards).toEqual(["att-1"]);
  });

  it("does nothing with files before the chat is ready", () => {
    const s = setup();
    s.controller.addFiles([png()]);
    expect(s.snap().drafts).toEqual([]);
  });
});

beforeEach(() => {
  // each test builds its own controller; nothing is shared
});
