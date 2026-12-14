/**
 * What a notification says and where it leads. Written in plain words from the
 * facts the database stores (who, what kind, how many, where), never from markup.
 */
import { shorten } from "./thread-state";
import type { ChatNotification } from "./types";

export interface NotificationText {
  readonly title: string;
  readonly body: string;
  /** A path on this site. */
  readonly href: string;
}

const who = (note: ChatNotification) => note.actor?.displayName ?? "Someone";
const where = (note: ChatNotification) => note.roomName ?? "a room";

function messageHref(note: ChatNotification): string {
  if (note.roomId) {
    return note.messageId && note.messageSeq ? `/rooms/${note.roomId}?message=${note.messageId}&seq=${note.messageSeq}` : `/rooms/${note.roomId}`;
  }
  if (note.conversationId) {
    return note.messageId && note.messageSeq ? `/messages/${note.conversationId}?message=${note.messageId}&seq=${note.messageSeq}` : `/messages/${note.conversationId}`;
  }
  return "/messages";
}

export function describeNotification(note: ChatNotification): NotificationText {
  const preview = shorten(note.preview, 120);
  switch (note.kind) {
    case "direct_message":
      return {
        title: note.count > 1 ? `${who(note)} sent you ${note.count} messages` : `${who(note)} sent you a message`,
        body: preview,
        // Opening the conversation shows where the new messages start.
        href: note.conversationId ? `/messages/${note.conversationId}` : "/messages",
      };
    case "room_message":
      return {
        title: note.count > 1 ? `${note.count} new messages in ${where(note)}` : `New message in ${where(note)}`,
        body: preview ? `${who(note)}: ${preview}` : "",
        href: note.roomId ? `/rooms/${note.roomId}` : "/rooms",
      };
    case "mention":
      return { title: `${who(note)} mentioned you in ${where(note)}`, body: preview, href: messageHref(note) };
    case "reaction":
      return {
        title: note.count > 1 ? `${note.count} reactions to your message` : `${who(note)} reacted ${note.preview} to your message`,
        body: "",
        href: messageHref(note),
      };
  }
}
