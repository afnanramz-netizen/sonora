import { describe, expect, it } from "vitest";

import { describeNotification } from "@/lib/messaging/notifications";
import type { ChatNotification } from "@/lib/messaging/types";

import { CONVERSATION, OTHER, ROOM, person } from "./messaging-fakes";

const MESSAGE = "11111111-1111-4111-8111-111111111111";
const note = (extra: Partial<ChatNotification> = {}): ChatNotification => ({
  id: "22222222-2222-4222-8222-222222222222",
  kind: "room_message",
  count: 1,
  preview: "hello there",
  createdAt: "2026-12-14T12:00:00Z",
  readAt: null,
  actor: person(OTHER, "Ben"),
  roomId: ROOM,
  roomName: "Friday vibes",
  conversationId: null,
  messageId: MESSAGE,
  messageSeq: 12,
  ...extra,
});

describe("notification wording", () => {
  it("describes a private message and opens the conversation", () => {
    expect(describeNotification(note({ kind: "direct_message", roomId: null, roomName: null, conversationId: CONVERSATION }))).toEqual({
      title: "Ben sent you a message",
      body: "hello there",
      href: `/messages/${CONVERSATION}`,
    });
    expect(describeNotification(note({ kind: "direct_message", count: 4, roomId: null, conversationId: CONVERSATION })).title).toBe("Ben sent you 4 messages");
  });

  it("rolls room messages into one line that opens the room", () => {
    expect(describeNotification(note())).toEqual({ title: "New message in Friday vibes", body: "Ben: hello there", href: `/rooms/${ROOM}` });
    expect(describeNotification(note({ count: 7 })).title).toBe("7 new messages in Friday vibes");
  });

  it("describes a mention and opens the exact message", () => {
    expect(describeNotification(note({ kind: "mention" }))).toEqual({
      title: "Ben mentioned you in Friday vibes",
      body: "hello there",
      href: `/rooms/${ROOM}?message=${MESSAGE}&seq=12`,
    });
  });

  it("describes reactions, singly and together, and links to the message", () => {
    expect(describeNotification(note({ kind: "reaction", preview: "🎉" })).title).toBe("Ben reacted 🎉 to your message");
    expect(describeNotification(note({ kind: "reaction", count: 3 })).title).toBe("3 reactions to your message");
    expect(describeNotification(note({ kind: "reaction", roomId: null, conversationId: CONVERSATION })).href).toBe(`/messages/${CONVERSATION}?message=${MESSAGE}&seq=12`);
  });

  it("falls back to the chat itself when the message is gone, and copes with missing names", () => {
    expect(describeNotification(note({ kind: "mention", messageId: null, messageSeq: null })).href).toBe(`/rooms/${ROOM}`);
    const anonymous = describeNotification(note({ kind: "mention", actor: null, roomName: null }));
    expect(anonymous.title).toBe("Someone mentioned you in a room");
  });

  it("always links to a path on this site, whatever the preview says", () => {
    for (const kind of ["direct_message", "room_message", "mention", "reaction"] as const) {
      const text = describeNotification(note({ kind, preview: "https://evil.example/ javascript:alert(1)", conversationId: CONVERSATION }));
      expect(text.href.startsWith("/")).toBe(true);
      expect(text.href.startsWith("//")).toBe(false);
    }
  });

  it("shortens a long preview", () => {
    expect(describeNotification(note({ kind: "mention", preview: "x".repeat(300) })).body.length).toBeLessThanOrEqual(120);
  });
});
