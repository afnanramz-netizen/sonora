import { describe, expect, it } from "vitest";

import { describeNotification } from "@/lib/messaging/notifications";
import { NOTIFICATION_KINDS, type ChatNotification } from "@/lib/messaging/types";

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
  code: null,
  eventId: null,
  subjectRoomId: null,
  subjectRoomName: null,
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

  it("describes a new follower, one or several, and opens the right profile", () => {
    expect(describeNotification(note({ kind: "follow", roomId: null, roomName: null, messageId: null, messageSeq: null, preview: "", actor: { ...person(OTHER, "Ben"), username: "ben_b" } }))).toEqual({ title: "Ben started following you", body: "", href: "/u/ben_b" });
    expect(describeNotification(note({ kind: "follow", count: 4, roomId: null, messageId: null, messageSeq: null, preview: "" }))).toEqual({ title: "4 new followers", body: "Latest: Ben", href: "/profile" });
    expect(describeNotification(note({ kind: "follow", actor: null, roomId: null, preview: "" })).title).toBe("Someone started following you");
  });

  it("describes an unlock with its name and opens the Achievements page", () => {
    expect(describeNotification(note({ kind: "achievement", actor: null, roomId: null, roomName: null, preview: "First Listen", code: "first_listen" }))).toEqual({ title: "You unlocked First Listen", body: "", href: "/achievements" });
    expect(describeNotification(note({ kind: "achievement", actor: null, preview: "" })).title).toBe("You unlocked an achievement");
  });

  it("describes reactions on your feed, one or several, and opens the feed", () => {
    expect(describeNotification(note({ kind: "feed_reaction", preview: "🔥", roomId: null, eventId: MESSAGE }))).toEqual({ title: "Ben reacted 🔥 to your feed item", body: "", href: "/feed" });
    expect(describeNotification(note({ kind: "feed_reaction", count: 5, preview: "🔥", roomId: null, eventId: MESSAGE }))).toEqual({ title: "5 reactions to your feed item", body: "Latest: Ben", href: "/feed" });
  });

  it("describes a report without ever naming anyone, and opens the room", () => {
    const one = describeNotification(note({ kind: "room_report", actor: null, preview: "", code: "harassment" }));
    expect(one).toEqual({ title: "Your room Friday vibes was reported", body: "Harassment or bullying", href: `/rooms/${ROOM}` });
    const many = describeNotification(note({ kind: "room_report", actor: person(OTHER, "Ben"), count: 3, preview: "", code: "spam" }));
    expect(many).toEqual({ title: "Your room Friday vibes has 3 new reports", body: "Open the room's settings to read them.", href: `/rooms/${ROOM}` });
    expect(describeNotification(note({ kind: "room_report", actor: null, preview: "", code: "nonsense" })).body).toBe("");
    expect(JSON.stringify(one)).not.toContain("Ben");
  });

  it("describes people joining your room", () => {
    expect(describeNotification(note({ kind: "room_join", preview: "" }))).toEqual({ title: "Ben joined Friday vibes", body: "", href: `/rooms/${ROOM}` });
    expect(describeNotification(note({ kind: "room_join", count: 6, preview: "" }))).toEqual({ title: "6 joins in Friday vibes", body: "Latest: Ben", href: `/rooms/${ROOM}` });
  });

  it("describes a room suggestion with its reason and opens that room (not one you are in)", () => {
    const friends = describeNotification(note({ kind: "recommendation", actor: null, roomId: null, roomName: null, preview: "2 friends are in this room", code: "friends", subjectRoomId: ROOM, subjectRoomName: "Late Night Lo-Fi" }));
    expect(friends).toEqual({ title: "A room you might like: Late Night Lo-Fi", body: "2 friends are in this room", href: `/rooms/${ROOM}` });
    const tags = describeNotification(note({ kind: "recommendation", actor: null, roomId: null, preview: "jazz, lo-fi", code: "tags", subjectRoomId: ROOM, subjectRoomName: "Smooth" }));
    expect(tags.body).toBe("Matches your taste: jazz, lo-fi");
    const gone = describeNotification(note({ kind: "recommendation", actor: null, roomId: null, preview: "jazz", code: "tags", subjectRoomId: null, subjectRoomName: null }));
    expect(gone).toMatchObject({ title: "A room you might like: a public room", href: "/rooms" });
  });

  it("falls back to the chat itself when the message is gone, and copes with missing names", () => {
    expect(describeNotification(note({ kind: "mention", messageId: null, messageSeq: null })).href).toBe(`/rooms/${ROOM}`);
    const anonymous = describeNotification(note({ kind: "mention", actor: null, roomName: null }));
    expect(anonymous.title).toBe("Someone mentioned you in a room");
  });

  it("always links to a path on this site, whatever the preview says", () => {
    for (const kind of NOTIFICATION_KINDS) {
      const text = describeNotification(note({ kind, preview: "https://evil.example/ javascript:alert(1)", conversationId: CONVERSATION }));
      expect(text.href.startsWith("/")).toBe(true);
      expect(text.href.startsWith("//")).toBe(false);
    }
  });

  it("shortens a long preview", () => {
    expect(describeNotification(note({ kind: "mention", preview: "x".repeat(300) })).body.length).toBeLessThanOrEqual(120);
  });
});
