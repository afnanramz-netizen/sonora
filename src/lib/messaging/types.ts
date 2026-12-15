/**
 * The shapes messaging data takes in the app, and parsers that check data coming
 * back from the database or a live channel before the screen uses it. Anything
 * that does not fit is dropped (a bad row never crashes a chat).
 */
import { z } from "zod";

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

export const personSchema = z.object({
  id: uuid,
  username: z.string(),
  displayName: z.string(),
  avatarPath: z.string().nullable().optional().transform((value) => value ?? null),
});
export type ChatPerson = z.infer<typeof personSchema>;

export const reactionSchema = z.object({
  emoji: z.string(),
  userIds: z.array(uuid),
});
export type ChatReaction = z.infer<typeof reactionSchema>;

export const attachmentSchema = z.object({
  id: uuid,
  fileName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number(),
});
export type ChatAttachment = z.infer<typeof attachmentSchema>;

export const MESSAGE_KINDS = ["text", "sticker", "gif"] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

export const gifSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9]{5,40}$/),
  width: z.number(),
  height: z.number(),
  title: z.string().nullable().optional().transform((value) => value ?? null),
});

export const messageSchema = z.object({
  id: uuid,
  seq: z.number(),
  roomId: uuid.nullable(),
  conversationId: uuid.nullable(),
  sender: personSchema,
  // Messages written before stickers and GIFs existed (or by a server without them) are plain text.
  kind: z.enum(MESSAGE_KINDS).optional().transform((value) => value ?? "text"),
  sticker: z.string().nullable().optional().transform((value) => value ?? null),
  gif: gifSchema.nullable().optional().transform((value) => value ?? null),
  body: z.string(),
  createdAt: z.string(),
  editedAt: z.string().nullable(),
  deletedAt: z.string().nullable(),
  pinnedAt: z.string().nullable(),
  pinnedBy: uuid.nullable().optional().transform((value) => value ?? null),
  replyTo: z
    .object({
      id: uuid,
      seq: z.number(),
      senderName: z.string(),
      preview: z.string(),
      deleted: z.boolean(),
    })
    .nullable(),
  reactions: z.array(reactionSchema),
  attachments: z.array(attachmentSchema),
  mentions: z.array(z.object({ id: uuid, username: z.string() })),
});
export type ChatMessage = z.infer<typeof messageSchema>;

export function parseMessage(value: unknown): ChatMessage | null {
  const parsed = messageSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function parseMessages(value: unknown): ChatMessage[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const message = parseMessage(item);
    return message ? [message] : [];
  });
}

export const reactionsSchema = z.array(reactionSchema);

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------
export interface MessagePage {
  readonly messages: ChatMessage[];
  readonly hasMore: boolean;
  /** Everything up to this message number has been read (room chats). */
  readonly readSeq: number;
  readonly muted: boolean;
}

export function parsePage(value: unknown): MessagePage {
  const record = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  return {
    messages: parseMessages(record.messages),
    hasMore: record.hasMore === true,
    readSeq: typeof record.readSeq === "number" ? record.readSeq : 0,
    muted: record.muted === true,
  };
}

// ---------------------------------------------------------------------------
// Conversations
// ---------------------------------------------------------------------------
export const conversationSchema = z.object({
  id: uuid,
  other: personSchema,
  isFriend: z.boolean(),
  lastSeenAt: z.string().nullable().optional().transform((value) => value ?? null),
  online: z.boolean(),
  muted: z.boolean(),
  readSeq: z.number(),
  otherReadSeq: z.number(),
  unread: z.number(),
  lastMessageAt: z.string().nullable(),
  lastMessage: z
    .object({
      id: uuid,
      seq: z.number(),
      senderId: uuid,
      preview: z.string(),
      deleted: z.boolean(),
      createdAt: z.string(),
    })
    .nullable(),
});
export type ChatConversation = z.infer<typeof conversationSchema>;

export function parseConversation(value: unknown): ChatConversation | null {
  const parsed = conversationSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function parseConversations(value: unknown): ChatConversation[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const conversation = parseConversation(item);
    return conversation ? [conversation] : [];
  });
}

// ---------------------------------------------------------------------------
// Notifications and summary
// ---------------------------------------------------------------------------
export const NOTIFICATION_KINDS = ["direct_message", "room_message", "mention", "reaction", "follow", "achievement", "feed_reaction", "room_report", "room_join", "recommendation"] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export const notificationSchema = z.object({
  id: uuid,
  kind: z.enum(NOTIFICATION_KINDS),
  count: z.number(),
  preview: z.string(),
  createdAt: z.string(),
  readAt: z.string().nullable(),
  actor: personSchema.nullable(),
  roomId: uuid.nullable(),
  roomName: z.string().nullable().optional().transform((value) => value ?? null),
  conversationId: uuid.nullable(),
  messageId: uuid.nullable(),
  /** The message's number, so a link can open the right page of history. */
  messageSeq: z.number().nullable().optional().transform((value) => value ?? null),
  /** The achievement or report reason, or why a room is suggested ("friends" or "tags"). Only on the newer kinds. */
  code: z.string().nullable().optional().transform((value) => value ?? null),
  /** The feed item a reaction was on. */
  eventId: uuid.nullable().optional().transform((value) => value ?? null),
  /** The room a suggestion is about (you are not in it). Only while it is still public and open. */
  subjectRoomId: uuid.nullable().optional().transform((value) => value ?? null),
  subjectRoomName: z.string().nullable().optional().transform((value) => value ?? null),
});
export type ChatNotification = z.infer<typeof notificationSchema>;

export function parseNotifications(value: unknown): { items: ChatNotification[]; hasMore: boolean } {
  const record = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const items = Array.isArray(record.items)
    ? record.items.flatMap((item) => {
        const parsed = notificationSchema.safeParse(item);
        return parsed.success ? [parsed.data] : [];
      })
    : [];
  return { items, hasMore: record.hasMore === true };
}

export interface ChatSummary {
  readonly notifications: number;
  readonly directUnread: number;
  /** Unread chat messages per room id (rooms with none are left out). */
  readonly rooms: Readonly<Record<string, number>>;
}

export const EMPTY_SUMMARY: ChatSummary = { notifications: 0, directUnread: 0, rooms: {} };

export function parseSummary(value: unknown): ChatSummary {
  const record = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const rooms: Record<string, number> = {};
  if (Array.isArray(record.rooms)) {
    for (const item of record.rooms) {
      const entry = item as { roomId?: unknown; unread?: unknown };
      if (typeof entry.roomId === "string" && typeof entry.unread === "number" && entry.unread > 0) rooms[entry.roomId] = entry.unread;
    }
  }
  return {
    notifications: typeof record.notifications === "number" ? record.notifications : 0,
    directUnread: typeof record.directUnread === "number" ? record.directUnread : 0,
    rooms,
  };
}

export interface NotificationPreferences {
  readonly directMessages: boolean;
  readonly roomMessages: boolean;
  readonly mentions: boolean;
  /** Reactions to your chat messages AND to your feed items. */
  readonly reactions: boolean;
  readonly follows: boolean;
  readonly achievements: boolean;
  /** Reports about, and people joining, rooms you run. */
  readonly community: boolean;
  /** "A room you might like": off until you switch it on. */
  readonly recommendations: boolean;
  /** True when the server knows the four newer switches (so the page may offer them). */
  readonly extended: boolean;
}

/** The switches a person can flip (not the "extended" marker). */
export type PreferenceKey = Exclude<keyof NotificationPreferences, "extended">;
export const SOCIAL_PREFERENCE_KEYS = ["follows", "achievements", "community", "recommendations"] as const satisfies readonly PreferenceKey[];

export const DEFAULT_PREFERENCES: NotificationPreferences = {
  directMessages: true,
  roomMessages: true,
  mentions: true,
  reactions: true,
  follows: true,
  achievements: true,
  community: true,
  recommendations: false,
  extended: false,
};

export function parsePreferences(value: unknown): NotificationPreferences {
  const record = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const flag = (key: string, fallback = true) => (typeof record[key] === "boolean" ? (record[key] as boolean) : fallback);
  return {
    directMessages: flag("directMessages"),
    roomMessages: flag("roomMessages"),
    mentions: flag("mentions"),
    reactions: flag("reactions"),
    follows: flag("follows"),
    achievements: flag("achievements"),
    community: flag("community"),
    recommendations: flag("recommendations", false),
    // A server that has not had the update sends only the four chat keys.
    extended: typeof record.follows === "boolean" && typeof record.recommendations === "boolean",
  };
}

// ---------------------------------------------------------------------------
// Search and files
// ---------------------------------------------------------------------------
export interface SearchHit {
  readonly message: ChatMessage;
  readonly context: {
    readonly kind: "room" | "direct";
    readonly roomId: string | null;
    readonly roomName: string | null;
    readonly conversationId: string | null;
    readonly otherName: string | null;
  };
}

export function parseSearch(value: unknown): { results: SearchHit[]; hasMore: boolean } {
  const record = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const results = Array.isArray(record.results)
    ? record.results.flatMap((item) => {
        const entry = item as { message?: unknown; context?: Record<string, unknown> };
        const message = parseMessage(entry.message);
        if (!message || !entry.context) return [];
        const context = entry.context;
        return [
          {
            message,
            context: {
              kind: context.kind === "direct" ? ("direct" as const) : ("room" as const),
              roomId: typeof context.roomId === "string" ? context.roomId : null,
              roomName: typeof context.roomName === "string" ? context.roomName : null,
              conversationId: typeof context.conversationId === "string" ? context.conversationId : null,
              otherName: typeof context.otherName === "string" ? context.otherName : null,
            },
          },
        ];
      })
    : [];
  return { results, hasMore: record.hasMore === true };
}

export interface SharedFile {
  readonly id: string;
  readonly fileName: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly messageId: string;
  readonly seq: number;
  readonly senderName: string;
  readonly createdAt: string;
}

export function parseFiles(value: unknown): { files: SharedFile[]; hasMore: boolean } {
  const record = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const files = Array.isArray(record.files)
    ? record.files.flatMap((item) => {
        const f = item as Record<string, unknown>;
        if (typeof f.id !== "string" || typeof f.fileName !== "string" || typeof f.mimeType !== "string" || typeof f.sizeBytes !== "number" || typeof f.messageId !== "string" || typeof f.seq !== "number") return [];
        return [
          {
            id: f.id,
            fileName: f.fileName,
            mimeType: f.mimeType,
            sizeBytes: f.sizeBytes,
            messageId: f.messageId,
            seq: f.seq,
            senderName: typeof f.senderName === "string" ? f.senderName : "",
            createdAt: typeof f.createdAt === "string" ? f.createdAt : "",
          },
        ];
      })
    : [];
  return { files, hasMore: record.hasMore === true };
}

/** A person as the Friends page and a conversation header show them. */
export type ScopeKind = "room" | "conversation";
export type ThreadScope =
  | { readonly kind: "room"; readonly roomId: string }
  | { readonly kind: "conversation"; readonly conversationId: string };
