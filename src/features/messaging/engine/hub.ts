/**
 * One live connection for all of chat. The inbox and every open thread use the
 * same connection (each joins only its own channels), so a page full of chat does
 * not open a pile of sockets. It is opened on first use and closed shortly after
 * the last user lets go.
 */
import { openLiveConnection, type LiveConfig, type LiveConnection } from "@/features/live-rooms/hooks/live-client";

const CLOSE_DELAY_MS = 3_000;

export type OpenConnection = (config: LiveConfig) => Promise<LiveConnection>;

export class ChatHub {
  private connection: Promise<LiveConnection> | null = null;
  private holders = 0;
  private closeTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    readonly config: LiveConfig | null,
    private readonly open: OpenConnection = openLiveConnection,
  ) {}

  /** Take the shared connection (opening it if needed). Pair every acquire() with one release(). */
  acquire(): Promise<LiveConnection> {
    if (!this.config) return Promise.reject(new Error("Accounts are not set up on this server yet."));
    this.holders += 1;
    clearTimeout(this.closeTimer);
    if (!this.connection) {
      const opening = this.open(this.config);
      this.connection = opening;
      // A failed open is forgotten, so the next acquire() tries again.
      opening.catch(() => {
        if (this.connection === opening) this.connection = null;
      });
    }
    return this.connection;
  }

  release(): void {
    this.holders = Math.max(0, this.holders - 1);
    if (this.holders > 0) return;
    clearTimeout(this.closeTimer);
    this.closeTimer = setTimeout(() => this.closeNow(), CLOSE_DELAY_MS);
  }

  /** Close right away (the page is going away). */
  closeNow(): void {
    clearTimeout(this.closeTimer);
    const connection = this.connection;
    this.connection = null;
    this.holders = 0;
    void connection?.then((live) => live.close()).catch(() => {});
  }
}
