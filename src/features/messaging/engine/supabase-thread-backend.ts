/**
 * One thread's connection to Supabase: its private live channel (messages,
 * edits, deletes, reactions, pins and read receipts arrive here, sent by the
 * database; "is typing" travels as presence) and the database functions it calls.
 * Browsers cannot send message content on the channel at all; sending goes
 * through send_room_message / send_direct_message, which stamp the real sender.
 */
import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";

import { subscribeChannel } from "@/features/voice/engine/supabase-backend";
import { ChatRequestError } from "@/lib/messaging/errors";
import { typingUserIds, type PresenceState } from "@/lib/messaging/thread-state";
import { parseMessage, parseConversation, parsePage, parseMessages, reactionsSchema, type ChatMessage, type ChatReaction, type ThreadScope } from "@/lib/messaging/types";

import { ConnectionClosed, dropChannel } from "./channels";
import type { ChatHub } from "./hub";
import { callRoute, callRpc } from "./rpc";
import type { SendInput, ThreadBackend, ThreadEvents, ThreadPage } from "./types";

const UNEXPECTED = "The server sent something unexpected. Try again in a moment.";

export class SupabaseThreadBackend implements ThreadBackend {
  private client: SupabaseClient | null = null;
  private channel: RealtimeChannel | null = null;
  private held = false;
  private closed = false;

  constructor(
    private readonly hub: ChatHub,
    private readonly scope: ThreadScope,
    private readonly userId: string,
    private readonly fetcher: typeof fetch = (input, init) => fetch(input, init),
  ) {}

  private get topic(): string {
    return this.scope.kind === "room" ? `chat:room:${this.scope.roomId}` : `chat:conv:${this.scope.conversationId}`;
  }

  private rpc(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
    if (!this.client) return Promise.reject(new Error("Chat is not connected."));
    return callRpc(this.client, name, args);
  }

  async connect(events: ThreadEvents): Promise<void> {
    const connection = await this.hub.acquire();
    this.held = true;
    this.client = connection.client;
    // close() may have been called while the connection was being opened (a chat closed and reopened at once).
    if (this.closed) return this.abandon();

    // First make sure the database side exists and that this person may use this chat. A server
    // without migration 11 (or a chat they are not in) then gives a clear answer here, instead
    // of a vague "channel refused" a moment later.
    if (this.scope.kind === "room") await this.rpc("list_pinned_messages", { p_room_id: this.scope.roomId });
    else await this.rpc("get_conversation", { p_conversation_id: this.scope.conversationId });
    if (this.closed) return this.abandon();

    // An earlier copy of this chat may still be shutting down on the shared connection.
    await dropChannel(connection.client, this.topic);
    if (this.closed) return this.abandon();

    const channel = connection.client.channel(this.topic, { config: { private: true, presence: { key: this.userId } } });
    const messageEvent = (name: "message" | "edited" | "deleted" | "pinned", handler: (message: ChatMessage) => void) =>
      channel.on("broadcast", { event: name }, (frame) => {
        // The database made this message, but check its shape anyway.
        const message = parseMessage((frame as { payload?: { message?: unknown } }).payload?.message);
        if (message) handler(message);
      });
    messageEvent("message", events.onMessage);
    messageEvent("edited", events.onEdited);
    messageEvent("deleted", events.onDeleted);
    messageEvent("pinned", events.onPinned);
    channel.on("broadcast", { event: "reactions" }, (frame) => {
      const payload = (frame as { payload?: { messageId?: unknown; reactions?: unknown } }).payload;
      const reactions = reactionsSchema.safeParse(payload?.reactions);
      if (typeof payload?.messageId === "string" && reactions.success) events.onReactions(payload.messageId, reactions.data);
    });
    channel.on("broadcast", { event: "read" }, (frame) => {
      const payload = (frame as { payload?: { userId?: unknown; seq?: unknown } }).payload;
      if (typeof payload?.userId === "string" && typeof payload.seq === "number") events.onRead(payload.userId, payload.seq);
    });
    channel.on("presence", { event: "sync" }, () => {
      events.onTyping(typingUserIds(channel.presenceState() as unknown as PresenceState, this.userId));
    });
    // Kept from now on, so close() can remove it even while it is still joining.
    this.channel = channel;
    await subscribeChannel(channel, { onReconnected: () => events.onReconnected() });
    if (this.closed) return this.abandon();
    await channel.track({ typing: false });
  }

  /** Closed while connecting: leave nothing behind, and tell the caller to forget this attempt. */
  private abandon(): never {
    this.close();
    throw new ConnectionClosed();
  }

  async list(beforeSeq: number | null, limit: number): Promise<ThreadPage> {
    if (this.scope.kind === "room") {
      const page = parsePage(await this.rpc("list_room_messages", { p_room_id: this.scope.roomId, p_before_seq: beforeSeq, p_limit: limit }));
      return { ...page, otherReadSeq: null };
    }
    const id = this.scope.conversationId;
    const [rawPage, rawRow] = await Promise.all([
      this.rpc("list_direct_messages", { p_conversation_id: id, p_before_seq: beforeSeq, p_limit: limit }),
      // The read positions and the mute switch live on the conversation, and only matter for the newest page.
      beforeSeq === null ? this.rpc("get_conversation", { p_conversation_id: id }) : Promise.resolve(null),
    ]);
    const page = parsePage(rawPage);
    const row = rawRow ? parseConversation(rawRow) : null;
    return { ...page, readSeq: row?.readSeq ?? 0, muted: row?.muted ?? false, otherReadSeq: row ? row.otherReadSeq : null };
  }

  async listPinned(): Promise<ChatMessage[]> {
    if (this.scope.kind !== "room") return [];
    return parseMessages(await this.rpc("list_pinned_messages", { p_room_id: this.scope.roomId }));
  }

  async send(input: SendInput): Promise<ChatMessage> {
    // A plain text call has the same four values it always had (so it works whether or not the server has
    // stickers and GIFs). A sticker or a GIF adds three more: its kind, and the sticker's id or the GIF's id and size.
    const extra: Record<string, unknown> = {};
    if (input.media?.kind === "sticker") {
      extra.p_kind = "sticker";
      extra.p_sticker_id = input.media.stickerId;
    } else if (input.media?.kind === "gif") {
      extra.p_kind = "gif";
      extra.p_gif = { id: input.media.gif.id, width: input.media.gif.width, height: input.media.gif.height, title: input.media.gif.title };
    }
    const common = { p_body: input.body, p_reply_to: input.replyTo, p_attachment_ids: [...input.attachmentIds], ...extra };
    const data =
      this.scope.kind === "room"
        ? await this.rpc("send_room_message", { p_room_id: this.scope.roomId, ...common })
        : await this.rpc("send_direct_message", { p_conversation_id: this.scope.conversationId, ...common });
    const message = parseMessage(data);
    if (!message) throw new Error(UNEXPECTED);
    return message;
  }

  async edit(messageId: string, body: string): Promise<ChatMessage> {
    const message = parseMessage(await this.rpc("edit_message", { p_message_id: messageId, p_body: body }));
    if (!message) throw new Error(UNEXPECTED);
    return message;
  }

  async remove(messageId: string): Promise<void> {
    // Through the app's own route, so the message's files are removed from Storage too.
    await callRoute(this.fetcher, `/api/v1/chat/messages/${messageId}`, { method: "DELETE" });
  }

  async react(messageId: string, emoji: string): Promise<ChatReaction[]> {
    const data = (await this.rpc("toggle_reaction", { p_message_id: messageId, p_emoji: emoji })) as { reactions?: unknown } | null;
    const parsed = reactionsSchema.safeParse(data?.reactions);
    if (!parsed.success) throw new Error(UNEXPECTED);
    return parsed.data;
  }

  async pin(messageId: string, pinned: boolean): Promise<ChatMessage> {
    const message = parseMessage(await this.rpc("pin_message", { p_message_id: messageId, p_pinned: pinned }));
    if (!message) throw new Error(UNEXPECTED);
    return message;
  }

  async markRead(seq: number | null, viewing: boolean): Promise<void> {
    if (this.scope.kind === "room") await this.rpc("mark_room_read", { p_room_id: this.scope.roomId, p_seq: seq, p_viewing: viewing });
    else await this.rpc("mark_conversation_read", { p_conversation_id: this.scope.conversationId, p_seq: seq, p_viewing: viewing });
  }

  async setMuted(muted: boolean): Promise<void> {
    if (this.scope.kind === "room") await this.rpc("set_room_chat_muted", { p_room_id: this.scope.roomId, p_muted: muted });
    else await this.rpc("set_conversation_muted", { p_conversation_id: this.scope.conversationId, p_muted: muted });
  }

  setTyping(typing: boolean): void {
    void this.channel?.track({ typing }).catch(() => {});
  }

  close(): void {
    this.closed = true;
    const channel = this.channel;
    this.channel = null;
    if (channel) void this.client?.removeChannel(channel);
    if (this.held) {
      this.held = false;
      this.hub.release();
    }
  }
}

export { ChatRequestError };
