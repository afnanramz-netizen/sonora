/** Builders for chat messages used by the messaging tests. */
import type { ChatConversation, ChatMessage, ChatReaction } from "@/lib/messaging/types";

let counter = 0;
const id = () => {
  counter += 1;
  return `00000000-0000-4000-8000-${counter.toString(16).padStart(12, "0")}`;
};

export const ME = "aaaaaaaa-0000-4000-8000-000000000001";
export const OTHER = "bbbbbbbb-0000-4000-8000-000000000002";
export const THIRD = "cccccccc-0000-4000-8000-000000000003";
export const ROOM = "dddddddd-0000-4000-8000-000000000004";
export const CONVERSATION = "eeeeeeee-0000-4000-8000-000000000005";

export function person(userId: string, name = "Someone") {
  return { id: userId, username: name.toLowerCase().replace(/\s+/g, "_"), displayName: name, avatarPath: null };
}

export function message(seq: number, overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: id(),
    seq,
    roomId: ROOM,
    conversationId: null,
    sender: person(OTHER, "Ben"),
    kind: "text",
    sticker: null,
    gif: null,
    body: `message ${seq}`,
    createdAt: new Date(Date.UTC(2026, 11, 14, 12, seq)).toISOString(),
    editedAt: null,
    deletedAt: null,
    pinnedAt: null,
    pinnedBy: null,
    replyTo: null,
    reactions: [],
    attachments: [],
    mentions: [],
    ...overrides,
  };
}

export function reaction(emoji: string, ...userIds: string[]): ChatReaction {
  return { emoji, userIds };
}

export function conversation(overrides: Partial<ChatConversation> = {}): ChatConversation {
  return {
    id: CONVERSATION,
    other: person(OTHER, "Ben"),
    isFriend: true,
    lastSeenAt: null,
    online: false,
    muted: false,
    readSeq: 0,
    otherReadSeq: 0,
    unread: 0,
    lastMessageAt: null,
    lastMessage: null,
    ...overrides,
  };
}
