import { describe, expect, it } from "vitest";

import { InboxController } from "@/features/messaging/engine/inbox-controller";
import { PRESENCE_INTERVAL_MS } from "@/lib/messaging/limits";
import type { ChatNotification } from "@/lib/messaging/types";

import { FakeClock, FakeInboxBackend, deferred, flush, inboxDeps } from "./messaging-engine-fakes";
import { CONVERSATION, OTHER, ROOM, conversation } from "./messaging-fakes";

function setup() {
  const clock = new FakeClock();
  const backend = new FakeInboxBackend();
  const state = { visible: true };
  const deps = inboxDeps(clock, state);
  const controller = new InboxController(() => backend, deps);
  return { clock, backend, deps, state, controller, snap: () => controller.getSnapshot() };
}
async function ready(s = setup()) {
  s.controller.activate();
  await flush();
  return s;
}
const note = (id: string, extra: Partial<ChatNotification> = {}): ChatNotification => ({
  id,
  kind: "room_message",
  count: 1,
  preview: "hi",
  createdAt: "2026-12-14T12:00:00Z",
  readAt: null,
  actor: null,
  roomId: ROOM,
  roomName: "Friday vibes",
  conversationId: null,
  messageId: null,
  messageSeq: null,
  code: null,
  eventId: null,
  subjectRoomId: null,
  subjectRoomName: null,
  ...extra,
});

describe("starting", () => {
  it("connects, loads the numbers and says I am online", async () => {
    const s = setup();
    s.backend.summaryValue = { notifications: 2, directUnread: 3, rooms: { [ROOM]: 4 } };
    s.controller.activate();
    expect(s.snap().status).toBe("idle");
    await flush();
    expect(s.snap().status).toBe("ready");
    expect(s.snap().summary).toEqual({ notifications: 2, directUnread: 3, rooms: { [ROOM]: 4 } });
    expect(s.backend.touches).toBe(1);
    expect(s.backend.connects).toBe(1);
  });

  it("repeats 'I am online' every 45 seconds while the tab is visible, and stays quiet while hidden", async () => {
    const s = await ready();
    await s.clock.advance(PRESENCE_INTERVAL_MS);
    expect(s.backend.touches).toBe(2);
    s.state.visible = false;
    await s.clock.advance(PRESENCE_INTERVAL_MS * 3);
    expect(s.backend.touches).toBe(2);
    s.state.visible = true;
    s.deps.becomeVisible();
    await flush();
    expect(s.backend.touches).toBe(3);
  });

  it("stops everything when the server has no chat support, instead of asking again and again", async () => {
    const s = setup();
    s.backend.connectError = { code: "PGRST202", message: "Could not find the function public.get_chat_summary" };
    s.controller.activate();
    await flush();
    expect(s.snap().status).toBe("unavailable");
    expect(s.clock.pending).toBe(0);
    await s.clock.advance(PRESENCE_INTERVAL_MS * 4);
    expect(s.backend.touches).toBe(0);
    expect(s.backend.summaryCalls).toBe(0);
    await s.controller.refreshAll();
    expect(s.backend.summaryCalls).toBe(0);
  });

  it("tries again by itself when the first connection fails, and then carries on normally", async () => {
    const s = setup();
    s.backend.connectError = new Error("channel timed out");
    s.controller.activate();
    await flush();
    expect(s.snap().status).toBe("error");
    s.backend.connectError = null; // the next try works
    await s.clock.advance(2_000);
    expect(s.snap().status).toBe("ready");
    expect(s.backend.connects).toBe(2);
    expect(s.backend.touches).toBeGreaterThan(0);
  });

  it("gives up after three more tries, and never retries after dispose or a missing feature", async () => {
    const s = setup();
    s.backend.connectError = new Error("channel timed out");
    s.controller.activate();
    await flush();
    await s.clock.advance(2_000);
    await s.clock.advance(6_000);
    await s.clock.advance(20_000);
    expect(s.backend.connects).toBe(4); // the first try and three more
    await s.clock.advance(120_000);
    expect(s.backend.connects).toBe(4);
    expect(s.snap().status).toBe("error");

    const t = setup();
    t.backend.connectError = new Error("channel timed out");
    t.controller.activate();
    await flush();
    t.controller.dispose();
    await t.clock.advance(60_000);
    expect(t.backend.connects).toBe(1);

    const u = setup();
    u.backend.connectError = { code: "PGRST202", message: "Could not find the function public.get_chat_summary" };
    u.controller.activate();
    await flush();
    await u.clock.advance(60_000);
    expect(u.backend.connects).toBe(1);
    expect(u.snap().status).toBe("unavailable");
  });

  it("is restartable and leaves nothing running when disposed", async () => {
    const s = await ready();
    s.controller.dispose();
    expect(s.clock.pending).toBe(0);
    expect(s.backend.closes).toBe(1);
    s.controller.activate();
    s.controller.dispose();
    s.controller.activate();
    await flush();
    expect(s.snap().status).toBe("ready");
    expect(s.backend.connects).toBe(3);
    const touches = s.backend.touches;
    await s.clock.advance(PRESENCE_INTERVAL_MS);
    expect(s.backend.touches).toBe(touches + 1); // only the live one is running
  });

  it("ignores answers that arrive after dispose", async () => {
    const s = setup();
    s.backend.summaryValue = { notifications: 9, directUnread: 0, rooms: {} };
    s.controller.activate();
    s.controller.dispose();
    await flush();
    expect(s.snap().summary.notifications).toBe(0);
  });
});

describe("live pokes", () => {
  it("refreshes the numbers once for a burst of events", async () => {
    const s = await ready();
    s.backend.summaryValue = { notifications: 1, directUnread: 1, rooms: {} };
    const before = s.backend.summaryCalls;
    s.backend.events.onEvent("dm");
    s.backend.events.onEvent("notification");
    s.backend.events.onEvent("dm");
    await s.clock.advance(100);
    expect(s.backend.summaryCalls).toBe(before); // still waiting
    await s.clock.advance(300);
    expect(s.backend.summaryCalls).toBe(before + 1);
    expect(s.snap().summary.notifications).toBe(1);
  });

  it("also refreshes the conversation list and the notification list when they are on screen", async () => {
    const s = await ready();
    await s.controller.loadConversations("");
    await s.controller.loadNotifications();
    const conversationCalls = s.backend.conversationCalls.length;
    const notificationCalls = s.backend.notificationCalls;
    s.backend.conversationsValue = [conversation({ unread: 2 })];
    s.backend.events.onEvent("dm");
    await s.clock.advance(400);
    expect(s.backend.conversationCalls.length).toBe(conversationCalls + 1);
    expect(s.backend.notificationCalls).toBe(notificationCalls + 1);
    expect(s.snap().conversations).toHaveLength(1);
  });

  it("does not load lists nobody asked for", async () => {
    const s = await ready();
    s.backend.events.onEvent("notification");
    await s.clock.advance(400);
    expect(s.backend.conversationCalls).toEqual([]);
    expect(s.backend.notificationCalls).toBe(0);
  });

  it("catches up after the connection drops and returns", async () => {
    const s = await ready();
    const before = s.backend.summaryCalls;
    s.backend.events.onReconnected();
    await s.clock.advance(400);
    expect(s.backend.summaryCalls).toBe(before + 1);
  });
});

describe("conversations", () => {
  it("loads the list and searches it, ignoring an answer to an older search", async () => {
    const s = await ready();
    s.backend.conversationsValue = [conversation()];
    await s.controller.loadConversations("");
    expect(s.snap().conversations).toHaveLength(1);
    expect(s.backend.conversationCalls).toEqual([null]);
    await s.controller.loadConversations("  ben ");
    expect(s.backend.conversationCalls).toEqual([null, "ben"]);
    expect(s.snap().conversationSearch).toBe("  ben ");
    expect(s.snap().conversationsLoading).toBe(false);
  });

  it("keeps the newest search when an older, slower one answers last", async () => {
    const s = await ready();
    const slow = deferred<ReturnType<typeof conversation>[]>();
    s.backend.conversationsImpl = (search) => (search === "b" ? slow.promise : Promise.resolve([conversation({ unread: 7 })]));
    const older = s.controller.loadConversations("b");
    await s.controller.loadConversations("be");
    expect(s.snap().conversations![0]!.unread).toBe(7);
    slow.resolve([conversation({ unread: 1 }), conversation({ unread: 2 })]);
    await older;
    expect(s.snap().conversations).toHaveLength(1);
    expect(s.snap().conversationSearch).toBe("be");
  });

  it("starts a conversation with a friend, or explains why not", async () => {
    const s = await ready();
    s.backend.openImpl = async () => CONVERSATION;
    expect(await s.controller.openConversation(OTHER)).toBe(CONVERSATION);
    s.backend.openImpl = async () => {
      throw { message: "not_friends" };
    };
    expect(await s.controller.openConversation(OTHER)).toBeNull();
    expect(s.snap().notice).toMatch(/only message friends/);
    s.controller.dismissNotice();
    expect(s.snap().notice).toBeNull();
  });

  it("falls back to the listed row when one conversation cannot be fetched", async () => {
    const s = await ready();
    s.backend.conversationsValue = [conversation({ unread: 5 })];
    await s.controller.loadConversations("");
    expect((await s.controller.getConversation(CONVERSATION))?.unread).toBe(5);
    s.backend.conversationValue = conversation({ unread: 1 });
    expect((await s.controller.getConversation(CONVERSATION))?.unread).toBe(1);
  });
});

describe("notifications", () => {
  it("lowers the badge at once when notifications are read, and puts it back if that fails", async () => {
    const s = setup();
    s.backend.summaryValue = { notifications: 2, directUnread: 0, rooms: {} };
    s.backend.notificationsValue = { items: [note("n1"), note("n2")], hasMore: false };
    await ready(s);
    await s.controller.loadNotifications();
    const marking = s.controller.markRead(["n1"]);
    expect(s.snap().summary.notifications).toBe(1);
    expect(s.snap().notifications!.map((n) => n.readAt !== null)).toEqual([true, false]);
    await marking;
    expect(s.backend.markReads).toEqual([["n1"]]);

    s.backend.markError = { message: "rate_limited" };
    await s.controller.markRead(null);
    expect(s.snap().summary.notifications).toBe(1);
    expect(s.snap().notifications!.map((n) => n.readAt !== null)).toEqual([true, false]);
    expect(s.snap().notice).toMatch(/too fast/);
  });

  it("marks everything read", async () => {
    const s = setup();
    s.backend.summaryValue = { notifications: 2, directUnread: 0, rooms: {} };
    s.backend.notificationsValue = { items: [note("n1"), note("n2")], hasMore: false };
    await ready(s);
    await s.controller.loadNotifications();
    await s.controller.markRead(null);
    expect(s.snap().summary.notifications).toBe(0);
    expect(s.snap().notifications!.every((n) => n.readAt !== null)).toBe(true);
    expect(s.backend.markReads).toEqual([null]);
  });
});

describe("preferences", () => {
  it("loads them and changes one at a time, undoing a change that could not be saved", async () => {
    const s = await ready();
    await s.controller.loadPreferences();
    expect(s.snap().preferences).toEqual({ directMessages: true, roomMessages: true, mentions: true, reactions: true, follows: true, achievements: true, community: true, recommendations: false, extended: false });
    const saving = s.controller.setPreference("roomMessages", false);
    expect(s.snap().preferences!.roomMessages).toBe(false);
    await saving;
    expect(s.backend.prefCalls).toEqual([{ roomMessages: false }]);
    s.backend.prefError = { message: "rate_limited" };
    await s.controller.setPreference("mentions", false);
    expect(s.snap().preferences!.mentions).toBe(true);
    expect(s.snap().notice).toMatch(/not saved/);
  });

  it("changes one of the newer switches the same way", async () => {
    const s = await ready();
    await s.controller.loadPreferences();
    await s.controller.setPreference("recommendations", true);
    expect(s.snap().preferences!.recommendations).toBe(true);
    expect(s.backend.prefCalls).toEqual([{ recommendations: true }]);
    s.backend.prefError = { message: "rate_limited" };
    await s.controller.setPreference("follows", false);
    expect(s.snap().preferences!.follows).toBe(true);
    expect(s.snap().notice).toMatch(/not saved/);
  });

  it("ignores a change before the preferences have loaded", async () => {
    const s = await ready();
    await s.controller.setPreference("mentions", false);
    expect(s.backend.prefCalls).toEqual([]);
  });
});
