import { describe, expect, it } from "vitest";

import {
  addOutbox,
  applyPin,
  continuesGroup,
  dayLabel,
  deliveryOf,
  firstUnreadSeq,
  isNearBottom,
  markOutboxFailed,
  markOutboxSending,
  mergePage,
  newestSeq,
  reactedByMe,
  removeOutbox,
  replaceReactions,
  shorten,
  startsNewDay,
  toggleReactionLocally,
  typingUserIds,
  upsertMessage,
  type OutboxItem,
} from "@/lib/messaging/thread-state";

import { ME, OTHER, THIRD, message, person, reaction } from "./messaging-fakes";

describe("the message list", () => {
  it("adds new messages at the end and keeps message-number order", () => {
    let list = [message(1), message(2)];
    list = upsertMessage(list, message(5));
    list = upsertMessage(list, message(4)); // arrives late
    expect(list.map((m) => m.seq)).toEqual([1, 2, 4, 5]);
  });

  it("replaces a message with the same id instead of adding it twice", () => {
    const first = message(1, { body: "before" });
    const list = upsertMessage([first], { ...first, body: "after", editedAt: "2026-12-14T12:00:00Z" });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ body: "after" });
  });

  it("does not change the list it was given", () => {
    const list = [message(1)];
    const next = upsertMessage(list, message(2));
    expect(list).toHaveLength(1);
    expect(next).not.toBe(list);
  });

  it("puts an older page in front without duplicates, keeping the newer copy of a message", () => {
    const newest = [message(10, { body: "newer copy" }), message(11)];
    const older = [message(8), message(9), { ...newest[0]!, body: "stale copy" }];
    const merged = mergePage(newest, older);
    expect(merged.map((m) => m.seq)).toEqual([8, 9, 10, 11]);
    expect(merged.find((m) => m.seq === 10)!.body).toBe("newer copy");
  });

  it("swaps a message's reactions", () => {
    const [a, b] = [message(1), message(2)];
    const list = replaceReactions([a, b], b.id, [reaction("👍", ME)]);
    expect(list[0]!.reactions).toEqual([]);
    expect(list[1]!.reactions).toEqual([reaction("👍", ME)]);
  });

  it("knows the newest message number", () => {
    expect(newestSeq([])).toBe(0);
    expect(newestSeq([message(3), message(7)])).toBe(7);
  });
});

describe("pins", () => {
  it("adds a pinned message newest pin first, replaces it, and drops it when unpinned or deleted", () => {
    const a = message(1, { pinnedAt: "2026-12-14T10:00:00Z" });
    const b = message(2, { pinnedAt: "2026-12-14T11:00:00Z" });
    let pinned = applyPin([], a);
    pinned = applyPin(pinned, b);
    expect(pinned.map((m) => m.id)).toEqual([b.id, a.id]);
    pinned = applyPin(pinned, { ...a, body: "edited" });
    expect(pinned.find((m) => m.id === a.id)!.body).toBe("edited");
    expect(applyPin(pinned, { ...a, pinnedAt: null }).map((m) => m.id)).toEqual([b.id]);
    expect(applyPin(pinned, { ...b, deletedAt: "2026-12-14T12:00:00Z" }).map((m) => m.id)).toEqual([a.id]);
  });
});

describe("reactions", () => {
  it("adds, joins and removes a person's reaction without touching anyone else's", () => {
    let reactions = toggleReactionLocally([], "👍", ME);
    expect(reactions).toEqual([reaction("👍", ME)]);
    reactions = toggleReactionLocally(reactions, "👍", OTHER);
    expect(reactions).toEqual([reaction("👍", ME, OTHER)]);
    reactions = toggleReactionLocally(reactions, "🔥", ME);
    expect(reactions.map((r) => r.emoji)).toEqual(["👍", "🔥"]);
    reactions = toggleReactionLocally(reactions, "👍", ME);
    expect(reactions).toEqual([reaction("👍", OTHER), reaction("🔥", ME)]);
    reactions = toggleReactionLocally(reactions, "🔥", ME);
    expect(reactions).toEqual([reaction("👍", OTHER)]);
  });
  it("never lists a person twice for one emoji, however many times it is toggled", () => {
    let reactions = toggleReactionLocally([], "🎉", ME);
    reactions = toggleReactionLocally(reactions, "🎉", ME);
    reactions = toggleReactionLocally(reactions, "🎉", ME);
    expect(reactions).toEqual([reaction("🎉", ME)]);
  });
  it("says whether a reaction is mine", () => {
    expect(reactedByMe(reaction("👍", ME, OTHER), ME)).toBe(true);
    expect(reactedByMe(reaction("👍", OTHER), ME)).toBe(false);
  });
});

describe("sending", () => {
  const item = (clientId: string): OutboxItem => ({ clientId, body: "hello", replyTo: null, attachments: [], createdAt: 1, status: "sending", error: null });

  it("tracks a message from sending to failed to sending again to gone", () => {
    let outbox = addOutbox([], item("a"));
    outbox = addOutbox(outbox, item("b"));
    outbox = markOutboxFailed(outbox, "a", "No connection");
    expect(outbox.map((i) => [i.clientId, i.status, i.error])).toEqual([["a", "failed", "No connection"], ["b", "sending", null]]);
    outbox = markOutboxSending(outbox, "a");
    expect(outbox[0]).toMatchObject({ status: "sending", error: null });
    outbox = removeOutbox(outbox, "a");
    expect(outbox.map((i) => i.clientId)).toEqual(["b"]);
  });

  it("shows a message as read once the other person has read up to it", () => {
    expect(deliveryOf({ seq: 5 }, 4)).toBe("sent");
    expect(deliveryOf({ seq: 5 }, 5)).toBe("read");
    expect(deliveryOf({ seq: 5 }, 9)).toBe("read");
    expect(deliveryOf({ seq: 5 }, null)).toBe("sent");
  });
});

describe("reading", () => {
  it("finds where the new messages begin, ignoring my own, deleted ones and ones already read", () => {
    const list = [
      message(1),
      message(2),
      message(3, { sender: person(ME, "Me") }),
      message(4, { deletedAt: "2026-12-14T12:00:00Z", body: "" }),
      message(5),
    ];
    expect(firstUnreadSeq(list, 1, ME)).toBe(2);
    expect(firstUnreadSeq(list, 2, ME)).toBe(5);
    expect(firstUnreadSeq(list, 5, ME)).toBeNull();
    expect(firstUnreadSeq([], 0, ME)).toBeNull();
  });
});

describe("typing", () => {
  it("lists the other people whose presence says they are typing", () => {
    const state = {
      [ME]: [{ typing: true }],
      [OTHER]: [{ typing: false }, { typing: true }], // two tabs, one typing
      [THIRD]: [{ typing: false }],
      "dddddddd-0000-4000-8000-000000000009": [{ typing: "yes" }], // not exactly true: ignored
    };
    expect(typingUserIds(state, ME)).toEqual([OTHER]);
    expect(typingUserIds({}, ME)).toEqual([]);
  });
});

describe("display rules", () => {
  const at = (minutes: number, sender = OTHER, extra = {}) => message(1, { sender: person(sender), createdAt: new Date(Date.UTC(2026, 11, 14, 12, minutes)).toISOString(), ...extra });

  it("groups a person's messages sent within five minutes", () => {
    expect(continuesGroup(at(0), at(3))).toBe(true);
    expect(continuesGroup(at(0), at(6))).toBe(false);
    expect(continuesGroup(at(0), at(1, ME))).toBe(false);
    expect(continuesGroup(undefined, at(1))).toBe(false);
    expect(continuesGroup(at(0), at(1, OTHER, { deletedAt: "2026-12-14T12:00:00Z" }))).toBe(false);
    expect(continuesGroup(at(0), at(1, OTHER, { replyTo: { id: "x", seq: 1, senderName: "A", preview: "", deleted: false } }))).toBe(false);
  });

  it("starts a new day line on the first message and when the date changes", () => {
    expect(startsNewDay(undefined, at(0))).toBe(true);
    const day1 = message(1, { createdAt: new Date(2026, 11, 14, 10, 0).toISOString() });
    const sameDay = message(2, { createdAt: new Date(2026, 11, 14, 23, 59).toISOString() });
    const nextDay = message(3, { createdAt: new Date(2026, 11, 15, 0, 1).toISOString() });
    expect(startsNewDay(day1, sameDay)).toBe(false);
    expect(startsNewDay(sameDay, nextDay)).toBe(true);
  });

  it("labels days", () => {
    const now = new Date(2026, 11, 14, 15, 0);
    expect(dayLabel(new Date(2026, 11, 14, 1, 0).toISOString(), now)).toBe("Today");
    expect(dayLabel(new Date(2026, 11, 13, 23, 0).toISOString(), now)).toBe("Yesterday");
    expect(dayLabel(new Date(2026, 11, 1, 12, 0).toISOString(), now)).toMatch(/1/);
  });

  it("keeps the list pinned to the bottom only when the reader is already near it", () => {
    expect(isNearBottom(1000, 500, 450)).toBe(true);
    expect(isNearBottom(1000, 100, 450)).toBe(false);
    expect(isNearBottom(300, 0, 300)).toBe(true);
  });

  it("shortens long text on one line", () => {
    expect(shorten("  a   b \n c  ", 20)).toBe("a b c");
    expect(shorten("abcdefghij", 5)).toBe("abcd…");
  });
});
