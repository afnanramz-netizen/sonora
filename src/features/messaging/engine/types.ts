/**
 * What the chat engine needs from the outside world, as small interfaces: the
 * real ones talk to Supabase and the app's own routes; tests use fakes.
 */
import type { FileKind } from "@/lib/messaging/files";
import type { OutboxItem, OutgoingMedia } from "@/lib/messaging/thread-state";
import type {
  ChatAttachment,
  ChatConversation,
  ChatMessage,
  ChatNotification,
  ChatReaction,
  ChatSummary,
  MessagePage,
  NotificationPreferences,
  SearchHit,
  SharedFile,
  ThreadScope,
} from "@/lib/messaging/types";

// ---------------------------------------------------------------------------
// A thread: one room's chat or one private conversation
// ---------------------------------------------------------------------------
export interface ThreadEvents {
  onMessage(message: ChatMessage): void;
  onEdited(message: ChatMessage): void;
  onDeleted(message: ChatMessage): void;
  onReactions(messageId: string, reactions: ChatReaction[]): void;
  onPinned(message: ChatMessage): void;
  /** The other person read up to this message number (private chats). */
  onRead(userId: string, seq: number): void;
  /** Everyone else who is typing right now. */
  onTyping(userIds: string[]): void;
  /** The live connection dropped and came back: things may have been missed. */
  onReconnected(): void;
}

export interface ThreadPage extends MessagePage {
  /** How far the other person has read (private chats; null for rooms). */
  readonly otherReadSeq: number | null;
}

export interface SendInput {
  readonly body: string;
  readonly replyTo: string | null;
  readonly attachmentIds: readonly string[];
  /** A sticker or a GIF sent as a message of its own (then there is no text and no files). */
  readonly media?: OutgoingMedia | null;
}

export interface ThreadBackend {
  connect(events: ThreadEvents): Promise<void>;
  list(beforeSeq: number | null, limit: number): Promise<ThreadPage>;
  listPinned(): Promise<ChatMessage[]>;
  send(input: SendInput): Promise<ChatMessage>;
  edit(messageId: string, body: string): Promise<ChatMessage>;
  remove(messageId: string): Promise<void>;
  react(messageId: string, emoji: string): Promise<ChatReaction[]>;
  pin(messageId: string, pinned: boolean): Promise<ChatMessage>;
  /** Save the read position. `viewing` says the person is looking at the chat right now. */
  markRead(seq: number | null, viewing: boolean): Promise<void>;
  setMuted(muted: boolean): Promise<void>;
  /** Tell the channel "I am typing" / "I stopped". Never carries text. */
  setTyping(typing: boolean): void;
  close(): void;
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------
export interface UploadTicket {
  readonly attachmentId: string;
  readonly path: string;
  readonly uploadUrl: string;
  readonly fileName: string;
  readonly mimeType: string;
  readonly kind: FileKind;
}

export interface UploadTransport {
  /** Ask the server (which asks the database) to approve a file. Throws with a person-readable message when refused. */
  prepare(scope: ThreadScope, file: { name: string; size: number }): Promise<UploadTicket>;
  /** Send the bytes straight to Storage. Reports progress from 0 to 1. Rejects with an AbortError when cancelled. */
  put(ticket: UploadTicket, file: File, onProgress: (fraction: number) => void, signal: AbortSignal): Promise<void>;
  /** The upload finished: have the server check it. */
  complete(attachmentId: string): Promise<ChatAttachment>;
  /** Cancel or clean up. Never throws. */
  discard(attachmentId: string): Promise<void>;
}

export interface DraftFile {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly kind: FileKind | null;
  readonly status: "preparing" | "uploading" | "verifying" | "ready" | "failed";
  /** 0 to 1 while uploading. */
  readonly progress: number;
  readonly error: string | null;
  readonly attachment: ChatAttachment | null;
  /** A local preview for pictures (an object URL; revoked when the draft goes away). */
  readonly previewUrl: string | null;
}

// ---------------------------------------------------------------------------
// The inbox: everything outside one open thread
// ---------------------------------------------------------------------------
export type InboxEventKind = "notification" | "dm" | "read";

export interface InboxEvents {
  onEvent(kind: InboxEventKind): void;
  onReconnected(): void;
}

export interface InboxBackend {
  connect(events: InboxEvents): Promise<void>;
  summary(): Promise<ChatSummary>;
  conversations(search: string | null): Promise<ChatConversation[]>;
  conversation(conversationId: string): Promise<ChatConversation>;
  /** Start (or find) the private conversation with a friend. */
  openConversation(friendId: string): Promise<string>;
  notifications(): Promise<{ items: ChatNotification[]; hasMore: boolean }>;
  markNotificationsRead(ids: readonly string[] | null): Promise<void>;
  preferences(): Promise<NotificationPreferences>;
  setPreferences(patch: Partial<NotificationPreferences>): Promise<NotificationPreferences>;
  touchPresence(): Promise<void>;
  search(query: string, scope: { roomId?: string; conversationId?: string }, beforeSeq: number | null): Promise<{ results: SearchHit[]; hasMore: boolean }>;
  sharedFiles(scope: ThreadScope, beforeSeq: number | null): Promise<{ files: SharedFile[]; hasMore: boolean }>;
  close(): void;
}

export type { OutboxItem };
