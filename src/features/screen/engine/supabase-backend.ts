/**
 * The screen engine's connection to Supabase: who is presenting (the database
 * functions of migration 10) and how signals travel (two PRIVATE Realtime
 * channels).
 *
 *   screen:<room>                       "who is presenting changed" (members only)
 *   screen-signal:<room>:<my user id>   signals addressed to ME (nobody else can listen)
 *
 * Browsers cannot send on these channels at all; every message is made by a
 * database function that stamps the real sender. This file only listens and calls
 * those functions with the member's own login. No service key anywhere.
 */
import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";

import { dropChannel, openLiveConnection, type LiveConfig, type LiveConnection } from "@/features/live-rooms/hooks/live-client";
import { subscribeChannel } from "@/features/voice/engine/supabase-backend";
import { parseIncomingScreenSignal, type OutgoingScreenSignal } from "@/lib/screen/signals";
import { isShareSurface, type ShareSurface } from "@/lib/screen/surface";

import type { ScreenBackend, ScreenBackendHandlers, ScreenShareRow } from "./types";

interface ShareRecord {
  user_id: string;
  session_id: string;
  surface: string;
  started_at: string;
}

const toRow = (record: ShareRecord): ScreenShareRow => ({
  userId: record.user_id,
  sessionId: record.session_id,
  surface: isShareSurface(record.surface) ? record.surface : "unknown",
  startedAt: record.started_at,
});

type OpenConnection = (config: LiveConfig) => Promise<LiveConnection>;

export class SupabaseScreenBackend implements ScreenBackend {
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

  async connect(handlers: ScreenBackendHandlers): Promise<void> {
    const connection = await this.openConnection(this.config);
    // Closed while the connection was still opening: let go of it at once and join nothing.
    if (this.closed) {
      connection.close();
      throw new Error("screen sharing was closed while it was connecting");
    }
    this.connection = connection;
    const client = connection.client;
    this.client = client;

    // First, make sure the database side exists and that this person may use it. A server
    // without migration 10 (or a room they are not in) then gives a clear answer here, instead
    // of a vague "channel refused" a moment later.
    await this.call("get_screen_share", { p_room_id: this.roomId });

    // An earlier copy of these channels may still be shutting down on the shared connection.
    await Promise.all([dropChannel(client, `screen:${this.roomId}`), dropChannel(client, `screen-signal:${this.roomId}:${this.userId}`)]);
    // Closed while connecting: join nothing, so nothing is left behind on the shared connection.
    if (this.closed) throw new Error("screen sharing was closed while it was connecting");

    const changes = client
      .channel(`screen:${this.roomId}`, { config: { private: true } })
      .on("broadcast", { event: "changed" }, () => handlers.onShareChanged());
    const signals = client
      .channel(`screen-signal:${this.roomId}:${this.userId}`, { config: { private: true } })
      .on("broadcast", { event: "signal" }, (message) => {
        // The database stamped the sender, but the CONTENT came from another browser: check it again.
        const signal = parseIncomingScreenSignal((message as { payload?: unknown }).payload);
        if (signal) handlers.onSignal(signal);
      });
    this.channels = [changes, signals];
    await Promise.all(this.channels.map((channel) => subscribeChannel(channel, handlers)));
  }

  async get(): Promise<ScreenShareRow | null> {
    const data = await this.call("get_screen_share", { p_room_id: this.roomId });
    const first = Array.isArray(data) ? (data[0] as ShareRecord | undefined) : undefined;
    return first ? toRow(first) : null;
  }

  async start(sessionId: string, surface: ShareSurface): Promise<void> {
    await this.call("start_screen_share", { p_room_id: this.roomId, p_session_id: sessionId, p_surface: surface });
  }

  async stop(sessionId: string): Promise<void> {
    await this.call("stop_screen_share", { p_room_id: this.roomId, p_session_id: sessionId });
  }

  async heartbeat(sessionId: string): Promise<boolean> {
    return (await this.call("screen_share_heartbeat", { p_room_id: this.roomId, p_session_id: sessionId })) === true;
  }

  async endShare(): Promise<boolean> {
    return (await this.call("end_screen_share", { p_room_id: this.roomId })) === true;
  }

  async sendSignal(toUserId: string, signal: OutgoingScreenSignal): Promise<void> {
    await this.call("send_screen_signal", { p_room_id: this.roomId, p_to_user: toUserId, p_kind: signal.kind, p_data: signal.data });
  }

  /** While the page is closing, end the share with a request the browser will still send. */
  stopOnUnload(sessionId: string): void {
    const token = this.connection?.currentToken();
    if (!token) return; // the share then ends by itself within 20 seconds
    void fetch(`${this.config.supabaseUrl}/rest/v1/rpc/stop_screen_share`, {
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
    // `client` stays: a stop() sent a moment after close() still goes over plain HTTP.
  }

  private async call(name: string, args: Record<string, unknown>): Promise<unknown> {
    const client = this.client;
    if (!client) throw new Error("screen sharing is not connected");
    const { data, error } = await client.rpc(name, args);
    if (error) throw error;
    return data;
  }
}
