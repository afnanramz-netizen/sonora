import type { RealtimeChannel } from "@supabase/supabase-js";

import type { LiveConfig, LiveConnection } from "./live-client";

/**
 * How long the shared connection is kept after the last page, chat or panel lets go of it.
 * Moving between pages lets go and takes hold again within a moment; this keeps the
 * socket (and the sign-in token) across that, instead of closing and re-opening both.
 */
export const SHARE_CLOSE_DELAY_MS = 3_000;

interface Shared {
  /** Which server (address and key) this connection is for. */
  readonly server: string;
  /** Who is signed in, once any caller has said (some callers do not know and leave it out). */
  viewerId: string | undefined;
  readonly raw: Promise<LiveConnection>;
  /** The connection itself, once it has opened (for diagnostics). */
  connection: LiveConnection | null;
  /** Callers holding the connection right now. */
  holders: number;
  closeTimer: ReturnType<typeof setTimeout> | undefined;
}

const serverOf = (config: LiveConfig): string => `${config.supabaseUrl}\n${config.publishableKey}`;

/**
 * Callers share a connection when they mean the same server and are not known to be different people.
 * A caller that does not say who is signed in (the room page's own settings do not) joins the connection
 * as it is; two callers that DO say, and say different people, never share.
 */
function sameConnection(shared: Shared, config: LiveConfig): boolean {
  if (shared.server !== serverOf(config)) return false;
  return !(config.viewerId && shared.viewerId && config.viewerId !== shared.viewerId);
}

/**
 * ONE live connection per browser tab, shared by everything that needs one.
 *
 * Before Phase 11C every page, chat panel, voice panel and heartbeat opened its own
 * connection (its own socket and its own token request), so one open tab held 2 to 5
 * sockets and Supabase's Free plan allows only 200 at once. Now they all take a LEASE
 * on one real connection:
 *
 *   - the lease looks exactly like the old connection (`client`, `currentToken`, `close`),
 *     so callers did not have to change;
 *   - `close()` on a lease leaves only the channels THAT caller joined and lets go of
 *     its hold; it never closes the socket under somebody else;
 *   - the real connection closes once nobody has held it for SHARE_CLOSE_DELAY_MS;
 *   - a different signed-in person (or server) never reuses the connection or its token.
 *
 * Two callers that need the SAME channel name must not each join it separately: use
 * listenToTopic() (live-topics.ts) for that, and dropChannel() before re-joining a
 * channel that was just left.
 */
export class LiveShare {
  private current: Shared | null = null;

  constructor(
    private readonly create: (config: LiveConfig) => Promise<LiveConnection>,
    private readonly closeDelayMs: number = SHARE_CLOSE_DELAY_MS,
  ) {}

  /** For tests and diagnostics: real connections that exist, and callers holding them. */
  stats(): { connections: number; holders: number } {
    return { connections: this.current ? 1 : 0, holders: this.current?.holders ?? 0 };
  }

  /** Counts and states for error reports: how many connections and holders, channels joined, the socket's state. Nothing else. */
  diagnostics(): { connections: number; holders: number; channels: number; socket: string } {
    const { connections, holders } = this.stats();
    const connection = this.current?.connection ?? null;
    let channels = 0;
    // "opening": a connection was asked for and has not finished opening yet.
    let socket = this.current ? "opening" : "none";
    if (connection) {
      try {
        channels = connection.client.getChannels().length;
        const state: unknown = connection.client.realtime.connectionState();
        socket = typeof state === "string" ? state.toLowerCase() : "unknown";
      } catch {
        socket = "unknown";
      }
    }
    return { connections, holders, channels, socket };
  }

  async open(config: LiveConfig): Promise<LiveConnection> {
    if (this.current && !sameConnection(this.current, config)) this.retire(this.current);

    let shared = this.current;
    if (!shared) {
      const created: Shared = { server: serverOf(config), viewerId: config.viewerId, raw: this.create(config), connection: null, holders: 0, closeTimer: undefined };
      created.raw.then(
        (connection) => {
          created.connection = connection;
        },
        () => {
          // A failed open is forgotten, so the next caller tries again.
          if (this.current === created) this.current = null;
        },
      );
      this.current = created;
      shared = created;
    }

    shared.viewerId ??= config.viewerId;
    clearTimeout(shared.closeTimer);
    shared.closeTimer = undefined;
    shared.holders += 1;
    // If the open failed, the entry was forgotten above and nobody can reach it again: nothing to undo.
    return this.lease(shared, await shared.raw);
  }

  private lease(shared: Shared, raw: LiveConnection): LiveConnection {
    const owned = new Set<RealtimeChannel>();
    let released = false;

    // The real client, except that the channels this caller makes are remembered, so that
    // leaving removes exactly those and nobody else's. Everything else (rpc, storage, ...) passes through.
    const client = new Proxy(raw.client, {
      get: (target, property) => {
        if (property === "channel") {
          return (topic: string, options?: unknown) => {
            const channel = target.channel(topic, options as never);
            owned.add(channel);
            return channel;
          };
        }
        if (property === "removeChannel") {
          return (channel: RealtimeChannel) => {
            owned.delete(channel);
            return target.removeChannel(channel);
          };
        }
        if (property === "removeAllChannels") {
          return () => {
            const mine = [...owned];
            owned.clear();
            return Promise.all(mine.map((channel) => target.removeChannel(channel)));
          };
        }
        const value: unknown = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });

    return {
      client,
      currentToken: () => raw.currentToken(),
      close: () => {
        if (released) return;
        released = true;
        const mine = [...owned];
        owned.clear();
        for (const channel of mine) void Promise.resolve(raw.client.removeChannel(channel)).catch(() => {});
        shared.holders = Math.max(0, shared.holders - 1);
        if (shared.holders === 0) {
          clearTimeout(shared.closeTimer);
          shared.closeTimer = setTimeout(() => this.shutdown(shared), this.closeDelayMs);
        }
      },
    };
  }

  /** Nobody held it for a while: close the real connection. */
  private shutdown(shared: Shared): void {
    if (shared.holders > 0) return;
    if (this.current === shared) this.current = null;
    void shared.raw.then((raw) => raw.close()).catch(() => {});
  }

  /** The signed-in person or the server changed: the old connection (and its token) must not be reused. */
  private retire(shared: Shared): void {
    if (this.current === shared) this.current = null;
    clearTimeout(shared.closeTimer);
    void shared.raw.then((raw) => raw.close()).catch(() => {});
  }
}
