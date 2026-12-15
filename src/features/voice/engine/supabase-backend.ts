/**
 * The voice engine's connection to Supabase: who is in voice (the database
 * functions of migration 9) and how signals travel (two PRIVATE Realtime channels).
 *
 *   voice:<room>                       "the list changed" (members only)
 *   voice-signal:<room>:<my user id>   signals addressed to ME (nobody else can listen)
 *
 * Browsers cannot send on these channels at all; every message is made by a
 * database function that stamps the real sender. This file only listens and calls
 * those functions with the member's own login. No service key anywhere.
 */
import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";

import { dropChannel, openLiveConnection, type LiveConfig, type LiveConnection } from "@/features/live-rooms/hooks/live-client";
import { parseIncomingSignal, type OutgoingSignal } from "@/lib/voice/signals";

import type { VoiceBackend, VoiceBackendHandlers, VoiceParticipantRow } from "./types";

const SUBSCRIBE_TIMEOUT_MS = 10_000;

interface ParticipantRecord {
  user_id: string;
  session_id: string;
  muted: boolean;
  listen_only: boolean;
  joined_at: string;
}

const toRow = (record: ParticipantRecord): VoiceParticipantRow => ({
  userId: record.user_id,
  sessionId: record.session_id,
  muted: record.muted,
  listenOnly: record.listen_only,
  joinedAt: record.joined_at,
});

export type OpenConnection = (config: LiveConfig) => Promise<LiveConnection>;

export class SupabaseVoiceBackend implements VoiceBackend {
  private connection: LiveConnection | null = null;
  private client: SupabaseClient | null = null;
  private channels: RealtimeChannel[] = [];
  private closed = false;

  constructor(
    private readonly config: LiveConfig,
    private readonly roomId: string,
    private readonly userId: string,
    private readonly openConnection: OpenConnection = openLiveConnection,
  ) {}

  async connect(handlers: VoiceBackendHandlers): Promise<void> {
    const connection = await this.openConnection(this.config);
    // Closed while the connection was still opening: let go of it at once and join nothing.
    if (this.closed) {
      connection.close();
      throw new Error("voice was closed while it was connecting");
    }
    this.connection = connection;
    const client = connection.client;
    this.client = client;

    // First, make sure the database side exists and that this person may use it. A server
    // without migration 9 (or a room they are not in) then gives a clear answer here,
    // instead of a vague "channel refused" a moment later.
    await this.call("list_voice_participants", { p_room_id: this.roomId });

    // An earlier copy of these channels may still be shutting down on the shared connection.
    await Promise.all([dropChannel(client, `voice:${this.roomId}`), dropChannel(client, `voice-signal:${this.roomId}:${this.userId}`)]);
    // Closed while connecting: join nothing, so nothing is left behind on the shared connection.
    if (this.closed) throw new Error("voice was closed while it was connecting");

    const list = client
      .channel(`voice:${this.roomId}`, { config: { private: true } })
      .on("broadcast", { event: "changed" }, () => handlers.onParticipantsChanged());
    const signals = client
      .channel(`voice-signal:${this.roomId}:${this.userId}`, { config: { private: true } })
      .on("broadcast", { event: "signal" }, (message) => {
        // The database stamped the sender, but the CONTENT came from another browser: check it again.
        const signal = parseIncomingSignal((message as { payload?: unknown }).payload);
        if (signal) handlers.onSignal(signal);
      });
    this.channels = [list, signals];
    await Promise.all(this.channels.map((channel) => subscribeChannel(channel, handlers)));
  }

  async join(sessionId: string, state: { muted: boolean; listenOnly: boolean }): Promise<void> {
    await this.call("join_voice", { p_room_id: this.roomId, p_session_id: sessionId, p_muted: state.muted, p_listen_only: state.listenOnly });
  }

  async leave(sessionId: string): Promise<void> {
    await this.call("leave_voice", { p_room_id: this.roomId, p_session_id: sessionId });
  }

  async heartbeat(sessionId: string): Promise<boolean> {
    return (await this.call("voice_heartbeat", { p_room_id: this.roomId, p_session_id: sessionId })) === true;
  }

  async updateState(sessionId: string, state: { muted: boolean; listenOnly: boolean }): Promise<boolean> {
    return (await this.call("update_voice_state", { p_room_id: this.roomId, p_session_id: sessionId, p_muted: state.muted, p_listen_only: state.listenOnly })) === true;
  }

  async list(): Promise<VoiceParticipantRow[]> {
    const data = await this.call("list_voice_participants", { p_room_id: this.roomId });
    return Array.isArray(data) ? (data as ParticipantRecord[]).map(toRow) : [];
  }

  async sendSignal(toUserId: string, signal: OutgoingSignal): Promise<void> {
    await this.call("send_voice_signal", { p_room_id: this.roomId, p_to_user: toUserId, p_kind: signal.kind, p_data: signal.data });
  }

  /** While the page is closing, end the session with a request the browser will still send. */
  leaveOnUnload(sessionId: string): void {
    const token = this.connection?.currentToken();
    if (!token) return; // the session then ends by itself within 45 seconds
    void fetch(`${this.config.supabaseUrl}/rest/v1/rpc/leave_voice`, {
      method: "POST",
      keepalive: true,
      headers: { apikey: this.config.publishableKey, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_room_id: this.roomId, p_session_id: sessionId }),
    }).catch(() => {});
  }

  close(): void {
    this.closed = true;
    const client = this.client;
    for (const channel of this.channels) void client?.removeChannel(channel);
    this.channels = [];
    this.connection?.close();
    this.connection = null;
    // `client` stays: a leave() sent a moment after close() still goes over plain HTTP.
  }

  private async call(name: string, args: Record<string, unknown>): Promise<unknown> {
    const client = this.client;
    if (!client) throw new Error("voice is not connected");
    const { data, error } = await client.rpc(name, args);
    if (error) throw error;
    return data;
  }
}

/** Resolves once the channel is joined; later re-joins (after a dropped connection) are reported. */
export function subscribeChannel(channel: RealtimeChannel, handlers: { onReconnected(): void }): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let first = true;
    const timer = setTimeout(() => {
      if (first) {
        first = false;
        reject(new Error("channel timed out"));
      }
    }, SUBSCRIBE_TIMEOUT_MS);
    channel.subscribe((status) => {
      if (status === "SUBSCRIBED") {
        if (first) {
          first = false;
          clearTimeout(timer);
          resolve();
        } else {
          handlers.onReconnected();
        }
      } else if (first && (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED")) {
        first = false;
        clearTimeout(timer);
        reject(new Error(`channel ${status.toLowerCase()}`));
      }
    });
  });
}

/**
 * Who is in voice, read once, without joining or opening any live channel (plain
 * HTTP). The panel uses it to show "2 in voice" before you decide to join.
 */
export async function peekVoiceParticipants(config: LiveConfig, roomId: string, openConnection: OpenConnection = openLiveConnection): Promise<VoiceParticipantRow[]> {
  const connection = await openConnection(config);
  try {
    const { data, error } = await connection.client.rpc("list_voice_participants", { p_room_id: roomId });
    if (error) throw error;
    return Array.isArray(data) ? (data as ParticipantRecord[]).map(toRow) : [];
  } finally {
    connection.close();
  }
}
