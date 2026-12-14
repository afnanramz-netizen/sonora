/**
 * The small pure rules a chat thread runs on: keeping a list of messages in
 * order without duplicates, optimistic reactions and sending, read markers,
 * "is typing", and how messages are grouped for display. No React, no network:
 * the thread controller and the screens call these, and tests call them directly.
 */
import type { ChatAttachment, ChatMessage, ChatReaction } from "./types";

// ---------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------
const bySeq = (a: ChatMessage, b: ChatMessage) => a.seq - b.seq;

/**
 * Adds a message, or replaces the one with the same id. The list stays in
 * message-number order. A live announcement and the reply to a send can both
 * deliver the same message: the second one is simply a replacement.
 */
export function upsertMessage(list: readonly ChatMessage[], message: ChatMessage): ChatMessage[] {
  const index = list.findIndex((item) => item.id === message.id);
  if (index >= 0) {
    const next = list.slice();
    next[index] = message;
    return next;
  }
  const next = list.slice();
  // Most messages are the newest one: check the end before sorting.
  next.push(message);
  if (next.length > 1 && next[next.length - 2]!.seq > message.seq) next.sort(bySeq);
  return next;
}

/** An older page placed before the current list (duplicates dropped, the newer copy wins). */
export function mergePage(list: readonly ChatMessage[], page: readonly ChatMessage[]): ChatMessage[] {
  const known = new Map<string, ChatMessage>();
  for (const message of page) known.set(message.id, message);
  for (const message of list) known.set(message.id, message);
  return [...known.values()].sort(bySeq);
}

export function replaceReactions(list: readonly ChatMessage[], messageId: string, reactions: readonly ChatReaction[]): ChatMessage[] {
  return list.map((message) => (message.id === messageId ? { ...message, reactions: [...reactions] } : message));
}

/** Pinned messages follow the messages: pinning one in the list pins it in the bar too. */
export function applyPin(pinned: readonly ChatMessage[], message: ChatMessage): ChatMessage[] {
  const without = pinned.filter((item) => item.id !== message.id);
  if (!message.pinnedAt || message.deletedAt) return without;
  return [message, ...without].sort((a, b) => Date.parse(b.pinnedAt ?? "") - Date.parse(a.pinnedAt ?? ""));
}

// ---------------------------------------------------------------------------
// Reactions
// ---------------------------------------------------------------------------
/** What the reactions will look like once this person toggles one (shown at once, confirmed by the server). */
export function toggleReactionLocally(reactions: readonly ChatReaction[], emoji: string, userId: string): ChatReaction[] {
  const existing = reactions.find((reaction) => reaction.emoji === emoji);
  if (!existing) return [...reactions, { emoji, userIds: [userId] }];
  if (existing.userIds.includes(userId)) {
    const remaining = existing.userIds.filter((id) => id !== userId);
    return remaining.length === 0
      ? reactions.filter((reaction) => reaction.emoji !== emoji)
      : reactions.map((reaction) => (reaction.emoji === emoji ? { ...reaction, userIds: remaining } : reaction));
  }
  return reactions.map((reaction) => (reaction.emoji === emoji ? { ...reaction, userIds: [...reaction.userIds, userId] } : reaction));
}

export function reactedByMe(reaction: ChatReaction, userId: string): boolean {
  return reaction.userIds.includes(userId);
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------
/** A sticker or a GIF being sent as a message of its own. */
export type OutgoingMedia =
  | { readonly kind: "sticker"; readonly stickerId: string }
  | { readonly kind: "gif"; readonly gif: { readonly id: string; readonly width: number; readonly height: number; readonly title: string | null } };

export interface OutboxItem {
  readonly clientId: string;
  readonly body: string;
  /** Set when this is a sticker or a GIF rather than text. */
  readonly media?: OutgoingMedia | null;
  readonly replyTo: { id: string; senderName: string; preview: string } | null;
  readonly attachments: readonly ChatAttachment[];
  readonly createdAt: number;
  readonly status: "sending" | "failed";
  readonly error: string | null;
}

export function addOutbox(outbox: readonly OutboxItem[], item: OutboxItem): OutboxItem[] {
  return [...outbox, item];
}
export function markOutboxFailed(outbox: readonly OutboxItem[], clientId: string, error: string): OutboxItem[] {
  return outbox.map((item) => (item.clientId === clientId ? { ...item, status: "failed" as const, error } : item));
}
export function markOutboxSending(outbox: readonly OutboxItem[], clientId: string): OutboxItem[] {
  return outbox.map((item) => (item.clientId === clientId ? { ...item, status: "sending" as const, error: null } : item));
}
export function removeOutbox(outbox: readonly OutboxItem[], clientId: string): OutboxItem[] {
  return outbox.filter((item) => item.clientId !== clientId);
}

/** "sending", "failed", "sent" (delivered, not yet read) or "read" (private chats). */
export type Delivery = "sending" | "failed" | "sent" | "read";

export function deliveryOf(message: Pick<ChatMessage, "seq">, otherReadSeq: number | null): Delivery {
  return otherReadSeq !== null && message.seq <= otherReadSeq ? "read" : "sent";
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------
/** The first message from someone else that this person has not read: where "New messages" goes. */
export function firstUnreadSeq(messages: readonly ChatMessage[], readSeq: number, myId: string): number | null {
  const first = messages.find((message) => message.seq > readSeq && message.sender.id !== myId && !message.deletedAt);
  return first ? first.seq : null;
}

/** The newest message number in the list (what "I have read everything" means). */
export function newestSeq(messages: readonly ChatMessage[]): number {
  return messages.length === 0 ? 0 : messages[messages.length - 1]!.seq;
}

// ---------------------------------------------------------------------------
// Typing (presence on the chat channel)
// ---------------------------------------------------------------------------
export type PresenceState = Readonly<Record<string, readonly { typing?: unknown }[]>>;

/** Who is typing right now, from the channel's presence state, not counting me. */
export function typingUserIds(state: PresenceState, myId: string): string[] {
  return Object.entries(state)
    .filter(([userId, metas]) => userId !== myId && metas.some((meta) => meta.typing === true))
    .map(([userId]) => userId)
    .sort();
}

// ---------------------------------------------------------------------------
// Display
// ---------------------------------------------------------------------------
const GROUP_WINDOW_MS = 5 * 60_000;

/** True when a message continues the previous one's author block (no name or avatar repeated). */
export function continuesGroup(previous: ChatMessage | undefined, message: ChatMessage): boolean {
  if (!previous) return false;
  if (previous.sender.id !== message.sender.id) return false;
  if (previous.deletedAt || message.deletedAt) return false;
  if (message.replyTo) return false;
  return Date.parse(message.createdAt) - Date.parse(previous.createdAt) < GROUP_WINDOW_MS;
}

/** True when a message is the first of a new calendar day (a date line goes above it). */
export function startsNewDay(previous: ChatMessage | undefined, message: ChatMessage): boolean {
  if (!previous) return true;
  return new Date(previous.createdAt).toDateString() !== new Date(message.createdAt).toDateString();
}

/** "Today", "Yesterday" or a short date, for the lines between days. */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(date)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return date.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: date.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}

/** The message time shown beside a bubble. */
export function timeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** True when the list is scrolled close enough to the bottom that new messages should keep it there. */
export function isNearBottom(scrollHeight: number, scrollTop: number, clientHeight: number, threshold = 96): boolean {
  return scrollHeight - scrollTop - clientHeight <= threshold;
}

/** The text shown for a conversation or notification preview, shortened. */
export function shorten(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

/** What to call a message in a short line (a reply bar, a pinned list): its text, or what it is. */
export function messageSummary(message: Pick<ChatMessage, "body" | "kind" | "attachments">): string {
  if (message.body) return message.body;
  if (message.kind === "sticker") return "Sticker";
  if (message.kind === "gif") return "GIF";
  return message.attachments.length > 0 ? "Attachment" : "";
}
