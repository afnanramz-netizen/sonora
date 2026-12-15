/**
 * The inbox's connection to Supabase: the person's own private channel
 * ("inbox:<id>", poked by the database when a private message or notification
 * arrives or something is read elsewhere) and the database functions behind the
 * badges, the conversation list, notifications, preferences, search and files.
 */
import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";

import { subscribeChannel } from "@/features/voice/engine/supabase-backend";
import {
  parseConversation,
  parseConversations,
  parseFiles,
  parseNotifications,
  parsePreferences,
  parseSearch,
  parseSummary,
  type ChatConversation,
  type NotificationPreferences,
  type ThreadScope,
} from "@/lib/messaging/types";

import { ConnectionClosed, dropChannel } from "./channels";
import type { ChatHub } from "./hub";
import { callRpc } from "./rpc";
import type { InboxBackend, InboxEventKind, InboxEvents } from "./types";

export class SupabaseInboxBackend implements InboxBackend {
  private client: SupabaseClient | null = null;
  private channel: RealtimeChannel | null = null;
  private held = false;
  private closed = false;

  constructor(
    private readonly hub: ChatHub,
    private readonly userId: string,
  ) {}

  private rpc(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
    if (!this.client) return Promise.reject(new Error("Chat is not connected."));
    return callRpc(this.client, name, args);
  }

  async connect(events: InboxEvents): Promise<void> {
    const connection = await this.hub.acquire();
    this.held = true;
    this.client = connection.client;
    if (this.closed) return this.abandon();
    // First make sure the database side exists: a server without migration 11 answers here, clearly.
    await this.rpc("get_chat_summary");
    if (this.closed) return this.abandon();
    // An earlier copy of this inbox may still be shutting down on the shared connection.
    await dropChannel(connection.client, `inbox:${this.userId}`);
    if (this.closed) return this.abandon();
    const channel = connection.client.channel(`inbox:${this.userId}`, { config: { private: true } });
    for (const kind of ["notification", "dm", "read"] as const satisfies readonly InboxEventKind[]) {
      channel.on("broadcast", { event: kind }, () => events.onEvent(kind));
    }
    this.channel = channel;
    await subscribeChannel(channel, { onReconnected: () => events.onReconnected() });
    if (this.closed) return this.abandon();
  }

  /** Closed while connecting: leave nothing behind, and tell the caller to forget this attempt. */
  private abandon(): never {
    this.close();
    throw new ConnectionClosed();
  }

  async summary() {
    return parseSummary(await this.rpc("get_chat_summary"));
  }

  async conversations(search: string | null): Promise<ChatConversation[]> {
    return parseConversations(await this.rpc("list_conversations", { p_search: search, p_limit: 50 }));
  }

  async conversation(conversationId: string): Promise<ChatConversation> {
    const row = parseConversation(await this.rpc("get_conversation", { p_conversation_id: conversationId }));
    if (!row) throw new Error("The server sent something unexpected. Try again in a moment.");
    return row;
  }

  async openConversation(friendId: string): Promise<string> {
    const id = await this.rpc("get_or_create_conversation", { p_other: friendId });
    if (typeof id !== "string") throw new Error("The server sent something unexpected. Try again in a moment.");
    return id;
  }

  async notifications() {
    return parseNotifications(await this.rpc("list_notifications", { p_limit: 30, p_before: null }));
  }

  async markNotificationsRead(ids: readonly string[] | null): Promise<void> {
    await this.rpc("mark_notifications_read", { p_ids: ids === null ? null : [...ids] });
  }

  async preferences() {
    return parsePreferences(await this.rpc("get_notification_preferences"));
  }

  async setPreferences(patch: Partial<NotificationPreferences>) {
    return parsePreferences(
      await this.rpc("set_notification_preferences", {
        p_direct_messages: patch.directMessages ?? null,
        p_room_messages: patch.roomMessages ?? null,
        p_mentions: patch.mentions ?? null,
        p_reactions: patch.reactions ?? null,
        // The newer switches are sent only when one was changed (a server that has not had the update does not know them).
        ...(patch.follows !== undefined ? { p_follows: patch.follows } : {}),
        ...(patch.achievements !== undefined ? { p_achievements: patch.achievements } : {}),
        ...(patch.community !== undefined ? { p_community: patch.community } : {}),
        ...(patch.recommendations !== undefined ? { p_recommendations: patch.recommendations } : {}),
      }),
    );
  }

  async touchPresence(): Promise<void> {
    await this.rpc("touch_presence");
  }

  async search(query: string, scope: { roomId?: string; conversationId?: string }, beforeSeq: number | null) {
    return parseSearch(
      await this.rpc("search_messages", { p_query: query, p_room_id: scope.roomId ?? null, p_conversation_id: scope.conversationId ?? null, p_before_seq: beforeSeq, p_limit: 20 }),
    );
  }

  async sharedFiles(scope: ThreadScope, beforeSeq: number | null) {
    return parseFiles(
      await this.rpc("list_shared_files", {
        p_room_id: scope.kind === "room" ? scope.roomId : null,
        p_conversation_id: scope.kind === "conversation" ? scope.conversationId : null,
        p_before_seq: beforeSeq,
        p_limit: 20,
      }),
    );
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
