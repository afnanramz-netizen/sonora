/**
 * What a notification says and where it leads. Written in plain words from the
 * facts the database stores (who, what kind, how many, where), never from markup.
 */
import { REPORT_REASONS } from "@/lib/rooms/settings";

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
    case "follow":
      return {
        title: note.count > 1 ? `${note.count} new followers` : `${who(note)} started following you`,
        body: note.count > 1 ? `Latest: ${who(note)}` : "",
        // One follower: their profile. Several: your own profile, which lists them.
        href: note.count === 1 && note.actor ? `/u/${note.actor.username}` : "/profile",
      };
    case "achievement":
      return { title: `You unlocked ${preview || "an achievement"}`, body: "", href: "/achievements" };
    case "feed_reaction":
      return {
        title: note.count > 1 ? `${note.count} reactions to your feed item` : `${who(note)} reacted ${note.preview} to your feed item`,
        body: note.count > 1 ? `Latest: ${who(note)}` : "",
        href: "/feed",
      };
    case "room_report":
      return {
        // Never says who reported: the line carries no person.
        title: note.count > 1 ? `Your room ${where(note)} has ${note.count} new reports` : `Your room ${where(note)} was reported`,
        body: note.count > 1 ? "Open the room's settings to read them." : (REPORT_REASONS.find((reason) => reason.value === note.code)?.label ?? ""),
        href: note.roomId ? `/rooms/${note.roomId}` : "/rooms",
      };
    case "room_join":
      return {
        title: note.count > 1 ? `${note.count} joins in ${where(note)}` : `${who(note)} joined ${where(note)}`,
        body: note.count > 1 ? `Latest: ${who(note)}` : "",
        href: note.roomId ? `/rooms/${note.roomId}` : "/rooms",
      };
    case "recommendation":
      return {
        title: `A room you might like: ${note.subjectRoomName ?? "a public room"}`,
        body: note.code === "friends" ? preview : preview ? `Matches your taste: ${preview}` : "",
        href: note.subjectRoomId ? `/rooms/${note.subjectRoomId}` : "/rooms",
      };
  }
}
