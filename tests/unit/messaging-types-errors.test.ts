import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { describeChatError } from "@/lib/messaging/errors";
import {
  NOTIFICATION_KINDS,
  SOCIAL_PREFERENCE_KEYS,
  parseConversations,
  parseFiles,
  parseMessage,
  parseMessages,
  parseNotifications,
  parsePage,
  parsePreferences,
  parseSearch,
  parseSummary,
} from "@/lib/messaging/types";

import { CONVERSATION, ME, OTHER, ROOM, conversation, message } from "./messaging-fakes";

describe("parsing messages from the database", () => {
  it("accepts a well-formed message and drops one that is not", () => {
    const good = message(1);
    expect(parseMessage(good)).toEqual(good);
    expect(parseMessage({ ...good, id: "not-a-uuid" })).toBeNull();
    expect(parseMessage({ ...good, seq: "1" })).toBeNull();
    expect(parseMessage(null)).toBeNull();
    expect(parseMessage("text")).toBeNull();
    expect(parseMessages([good, { nope: true }, 5, null, message(2)])).toHaveLength(2);
    expect(parseMessages("not a list")).toEqual([]);
  });

  it("fills in what the database may leave out", () => {
    const parsed = parseMessage({ ...message(1), pinnedBy: undefined, sender: { id: OTHER, username: "ben", displayName: "Ben" } });
    expect(parsed?.pinnedBy).toBeNull();
    expect(parsed?.sender.avatarPath).toBeNull();
  });

  it("turns a page into messages plus the read position, with safe defaults", () => {
    expect(parsePage({ messages: [message(1)], hasMore: true, readSeq: 4, muted: true })).toMatchObject({ hasMore: true, readSeq: 4, muted: true });
    expect(parsePage(null)).toEqual({ messages: [], hasMore: false, readSeq: 0, muted: false });
    expect(parsePage({ messages: "x", hasMore: "yes", readSeq: "5" })).toEqual({ messages: [], hasMore: false, readSeq: 0, muted: false });
  });
});

describe("parsing conversations, notifications and counts", () => {
  it("keeps good conversations and drops bad ones", () => {
    expect(parseConversations([conversation(), { id: "bad" }, null])).toHaveLength(1);
    expect(parseConversations(undefined)).toEqual([]);
  });

  it("parses a notification list and ignores unknown kinds", () => {
    const item = { id: CONVERSATION, kind: "mention", count: 1, preview: "hi", createdAt: "2026-12-14T12:00:00Z", readAt: null, actor: null, roomId: ROOM, roomName: null, conversationId: null, messageId: null, messageSeq: 7 };
    const parsed = parseNotifications({ items: [item, { ...item, kind: "advert" }, "x"], hasMore: true });
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0]!.messageSeq).toBe(7);
    expect(parseNotifications({ items: [{ ...item, messageSeq: undefined }] }).items[0]!.messageSeq).toBeNull();
    expect(parsed.hasMore).toBe(true);
    expect(parseNotifications(null)).toEqual({ items: [], hasMore: false });
  });

  it("parses the unread summary and leaves out empty rooms", () => {
    expect(parseSummary({ notifications: 3, directUnread: 2, rooms: [{ roomId: ROOM, unread: 4 }, { roomId: OTHER, unread: 0 }, { roomId: 5 }] })).toEqual({
      notifications: 3,
      directUnread: 2,
      rooms: { [ROOM]: 4 },
    });
    expect(parseSummary(null)).toEqual({ notifications: 0, directUnread: 0, rooms: {} });
  });

  it("reads the newer fields of a notification, and ignores them when an older server sends none", () => {
    const base = { id: "22222222-2222-4222-8222-222222222222", kind: "recommendation", count: 1, preview: "jazz", createdAt: "2026-12-15T10:00:00Z", readAt: null, actor: null, roomId: null, conversationId: null, messageId: null };
    const full = parseNotifications({ items: [{ ...base, code: "tags", eventId: null, subjectRoomId: "33333333-3333-4333-8333-333333333333", subjectRoomName: "Smooth Jazz" }] }).items[0]!;
    expect(full).toMatchObject({ code: "tags", subjectRoomId: "33333333-3333-4333-8333-333333333333", subjectRoomName: "Smooth Jazz", eventId: null });
    const old = parseNotifications({ items: [{ ...base, kind: "room_message" }] }).items[0]!;
    expect(old).toMatchObject({ code: null, eventId: null, subjectRoomId: null, subjectRoomName: null });
    expect(parseNotifications({ items: [{ ...base, subjectRoomId: "not-an-id" }] }).items).toEqual([]);
    expect(parseNotifications({ items: [{ ...base, eventId: "not-an-id" }] }).items).toEqual([]);
    expect(parseNotifications({ items: [{ ...base, eventId: "44444444-4444-4444-8444-444444444444" }] }).items[0]!.eventId).toBe("44444444-4444-4444-8444-444444444444");
    for (const kind of ["follow", "achievement", "feed_reaction", "room_report", "room_join", "recommendation"]) expect(parseNotifications({ items: [{ ...base, kind }] }).items, kind).toHaveLength(1);
    expect(parseNotifications({ items: [{ ...base, kind: "advert" }] }).items).toEqual([]);
  });

  it("knows exactly the kinds the database allows", () => {
    const sql = readFileSync("supabase/migrations/20261214300000_notifications.sql", "utf8");
    const match = sql.match(/add constraint notifications_kind check \(\s*kind in \(([^)]*)\)/);
    const kinds = [...(match?.[1] ?? "").matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(kinds.sort()).toEqual([...NOTIFICATION_KINDS].sort());
  });

  it("reads the four newer switches, and says when the server does not know them", () => {
    const all = { directMessages: true, roomMessages: true, mentions: true, reactions: false, follows: false, achievements: true, community: false, recommendations: true };
    expect(parsePreferences(all)).toEqual({ ...all, extended: true });
    const flipped = { directMessages: false, roomMessages: false, mentions: false, reactions: false, follows: false, achievements: false, community: false, recommendations: true };
    expect(parsePreferences(flipped)).toEqual({ ...flipped, extended: true });
    expect(parsePreferences({ ...all, follows: true, achievements: true, community: true, recommendations: false })).toMatchObject({ follows: true, achievements: true, community: true, recommendations: false });
    expect(parsePreferences({ directMessages: true, roomMessages: true, mentions: true, reactions: true }).extended).toBe(false);
    expect(parsePreferences({ follows: true }).extended).toBe(false); // half an answer is not an update
    expect(parsePreferences({ follows: "no", recommendations: "yes" })).toMatchObject({ follows: true, recommendations: false, extended: false });
    expect(SOCIAL_PREFERENCE_KEYS).toEqual(["follows", "achievements", "community", "recommendations"]);
  });

  it("defaults every preference to on", () => {
    expect(parsePreferences({})).toEqual({ directMessages: true, roomMessages: true, mentions: true, reactions: true, follows: true, achievements: true, community: true, recommendations: false, extended: false });
    expect(parsePreferences({ roomMessages: false, mentions: "no" })).toEqual({ directMessages: true, roomMessages: false, mentions: true, reactions: true, follows: true, achievements: true, community: true, recommendations: false, extended: false });
  });

  it("parses search results and file lists, skipping broken entries", () => {
    const hit = { message: message(1), context: { kind: "direct", roomId: null, roomName: null, conversationId: CONVERSATION, otherName: "Ben" } };
    const search = parseSearch({ results: [hit, { message: { bad: true }, context: {} }, { message: message(2) }], hasMore: false });
    expect(search.results).toHaveLength(1);
    expect(search.results[0]!.context).toMatchObject({ kind: "direct", otherName: "Ben" });
    const files = parseFiles({ files: [{ id: "f1", fileName: "a.pdf", mimeType: "application/pdf", sizeBytes: 10, messageId: "m1", seq: 3 }, { id: 5 }], hasMore: true });
    expect(files.files).toHaveLength(1);
    expect(files.hasMore).toBe(true);
  });
});

describe("describing errors", () => {
  const err = (message: string, code = "P0001") => ({ message, code });

  it("explains each database refusal in plain words", () => {
    const cases: [string, string][] = [
      ["not_friends", "not_friends"], ["not_allowed", "not_allowed"], ["room_closed", "room_closed"], ["rate_limited", "rate_limited"],
      ["too_long", "too_long"], ["empty_message", "empty"], ["invalid_reply", "invalid_reply"], ["invalid_attachment", "invalid_attachment"],
      ["too_many_attachments", "too_many_attachments"], ["file_type_not_allowed", "file_type"], ["too_many_pins", "too_many_pins"],
      ["not_found", "not_found"], ["upload_missing", "upload_failed"], ["upload_mismatch", "upload_failed"],
    ];
    for (const [message, kind] of cases) {
      const failure = describeChatError(err(message));
      expect(failure.kind, message).toBe(kind);
      expect(failure.message.length, message).toBeGreaterThan(10);
      expect(failure.message, message).not.toMatch(/_/); // no raw codes shown to people
    }
  });

  it("says chat is not set up when the functions are missing, and sign-in problems separately", () => {
    expect(describeChatError({ code: "PGRST202", message: "Could not find the function public.list_room_messages" }).kind).toBe("not_set_up");
    expect(describeChatError({ code: "42883", message: "x" }).kind).toBe("not_set_up");
    expect(describeChatError({ code: "PGRST301", message: "JWT expired" }).kind).toBe("not_signed_in");
    expect(describeChatError(err("not_signed_in", "28000")).kind).toBe("not_signed_in");
  });

  it("offers a retry for temporary problems only", () => {
    expect(describeChatError(err("rate_limited")).retryable).toBe(true);
    expect(describeChatError(new TypeError("Failed to fetch")).kind).toBe("network");
    expect(describeChatError(new TypeError("Failed to fetch")).retryable).toBe(true);
    expect(describeChatError(err("not_allowed", "42501")).retryable).toBe(false);
    expect(describeChatError(err("too_long", "22001")).retryable).toBe(false);
  });

  it("tells a failed live connection from a missing feature", () => {
    for (const text of ["channel timed out", "channel channel_error", "channel closed"]) {
      expect(describeChatError(new Error(text)), text).toMatchObject({ kind: "network", retryable: true, message: expect.stringMatching(/Live chat could not connect/) });
    }
    expect(describeChatError(new TypeError("anything")).kind).toBe("network");
  });

  it("never leaks technical text for unknown errors", () => {
    const failure = describeChatError({ code: "XX000", message: "internal: relation public.messages exploded at /var/lib/pg" });
    expect(failure.kind).toBe("other");
    expect(failure.message).not.toContain("relation");
    expect(describeChatError("weird").kind).toBe("other");
    expect(describeChatError(new Error("something odd")).kind).toBe("other");
    expect(ME).toBeTruthy();
  });
});
