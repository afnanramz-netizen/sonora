/**
 * A stand-in for Supabase Realtime and the REST API, good enough to run the REAL
 * @supabase/supabase-js library against it in Node: it counts the sockets the app
 * opens, the token requests it makes, and which channels are joined on which socket.
 * It speaks just enough of the Phoenix protocol (version 2: JSON arrays) to answer
 * joins, leaves, heartbeats and token pushes, and it can drop a socket the way a
 * network does.
 */
import { vi } from "vitest";

export const FAKE_URL = "https://project.example.co";
export const FAKE_KEY = "sb_publishable_test";

type Frame = [joinRef: string | null, ref: string | null, topic: string, event: string, payload: Record<string, unknown>];

export class FakeSocket {
  readyState = 0;
  binaryType = "arraybuffer";
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { code: number; reason: string; wasClean: boolean }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  /** topic (as the server sees it, "realtime:...") to the join reference of this socket's live join. */
  readonly joined = new Map<string, string>();
  /** Every join this socket ever received, in order (so a duplicate join is visible). */
  readonly joins: string[] = [];

  constructor(
    readonly url: string,
    private readonly server: FakeRealtime,
  ) {
    server.sockets.push(this);
    setTimeout(() => {
      if (this.readyState !== 0) return;
      this.readyState = 1;
      this.onopen?.();
    }, 0);
  }

  send(data: string) {
    if (this.readyState !== 1) return;
    const [joinRef, ref, topic, event, payload] = JSON.parse(data) as Frame;
    switch (event) {
      case "phx_join":
        this.server.joinPayloads.push({ topic: topic.replace(/^realtime:/, ""), payload });
        this.joins.push(topic);
        this.joined.set(topic, joinRef ?? "");
        this.reply(joinRef, ref, topic, { status: "ok", response: { postgres_changes: [] } });
        break;
      case "phx_leave":
        // The server forgets the channel only when it has handled the leave, which can take a while.
        // (only that join: a newer join of the same channel must survive).
        setTimeout(() => {
          if (this.joined.get(topic) === (joinRef ?? "")) this.joined.delete(topic);
        }, this.server.leaveDelayMs);
        this.reply(joinRef, ref, topic, { status: "ok", response: {} }, this.server.leaveDelayMs);
        break;
      case "heartbeat":
        this.reply(null, ref, "phoenix", { status: "ok", response: {} });
        break;
      case "access_token":
        this.server.pushedTokens.push(String(payload.access_token ?? ""));
        this.reply(joinRef, ref, topic, { status: "ok", response: {} });
        break;
      default:
        break;
    }
  }

  close(code = 1000, reason = "") {
    if (this.readyState >= 2) return;
    this.readyState = 3;
    this.joined.clear();
    setTimeout(() => this.onclose?.({ code, reason, wasClean: code === 1000 }), 0);
  }

  /** The network drops: the server side forgets everything and the client is told. */
  drop() {
    this.close(1006, "network");
  }

  deliver(topic: string, event: string, payload: Record<string, unknown>) {
    if (this.readyState !== 1) return;
    const joinRef = this.joined.get(topic) ?? null;
    this.onmessage?.({ data: JSON.stringify([joinRef, null, topic, event, payload]) });
  }

  private reply(joinRef: string | null, ref: string | null, topic: string, payload: Record<string, unknown>, delayMs = 0) {
    setTimeout(() => this.onmessage?.({ data: JSON.stringify([joinRef, ref, topic, "phx_reply", payload]) }), delayMs);
  }
}

export class FakeRealtime {
  readonly sockets: FakeSocket[] = [];
  readonly pushedTokens: string[] = [];
  tokenRequests = 0;
  readonly rpcCalls: string[] = [];
  /** Every channel join the server received (topic without "realtime:", and what the browser asked for). */
  readonly joinPayloads: { topic: string; payload: Record<string, unknown> }[] = [];
  /** How long the server takes to answer a leave (a slow network). */
  leaveDelayMs = 0;
  /** What each REST function answers. Anything not listed answers null. */
  readonly rpcAnswers: Record<string, unknown> = {};
  /** Who the token route says is signed in. */
  tokenUserId: string | undefined;
  /** When true, the token route refuses (session ended). */
  tokenRefused = false;
  /** Lifetime of each token handed out, in seconds. */
  tokenLifetimeSeconds = 3600;

  constructor(tokenUserId?: string) {
    this.tokenUserId = tokenUserId;
  }

  /** Install as the page's WebSocket and fetch. Call vi.unstubAllGlobals() afterwards. */
  install() {
    const owner: FakeRealtime = (() => this)();
    const Transport = class extends FakeSocket {
      constructor(url: string) {
        super(url, owner);
      }
    };
    vi.stubGlobal("WebSocket", Transport);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: unknown) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : ((input as { url?: string }).url ?? String(input));
        if (url.includes("/api/v1/realtime/token")) {
          this.tokenRequests += 1;
          if (this.tokenRefused) return json({ ok: false });
          return json({
            ok: true,
            data: { accessToken: `token-${this.tokenRequests}`, expiresAt: Date.now() + this.tokenLifetimeSeconds * 1000, ...(this.tokenUserId ? { userId: this.tokenUserId } : {}) },
          });
        }
        const rpc = url.match(/\/rest\/v1\/rpc\/([a-z_]+)/);
        if (rpc) {
          this.rpcCalls.push(rpc[1]!);
          return json(this.rpcAnswers[rpc[1]!] ?? null);
        }
        return json(null);
      }),
    );
  }

  /** Sockets that are open right now. */
  get open(): FakeSocket[] {
    return this.sockets.filter((socket) => socket.readyState === 1);
  }

  /** How many open sockets have joined this channel (the name the app uses, without "realtime:"). */
  joinsOf(topic: string): number {
    return this.open.filter((socket) => socket.joined.has(`realtime:${topic}`)).length;
  }

  /** Every channel joined right now, across all open sockets, with how many times each. */
  activeChannels(): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const socket of this.open) for (const topic of socket.joined.keys()) counts[topic.replace(/^realtime:/, "")] = (counts[topic.replace(/^realtime:/, "")] ?? 0) + 1;
    return counts;
  }

  broadcast(topic: string, event: string, payload: Record<string, unknown> = {}) {
    for (const socket of this.open) socket.deliver(`realtime:${topic}`, "broadcast", { event, payload, type: "broadcast" });
  }
}

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

/** Lets timers and promises that are due run (the fake sockets answer on a 0 ms timer). */
export async function settle(ms = 20) {
  await vi.advanceTimersByTimeAsync(ms);
}
