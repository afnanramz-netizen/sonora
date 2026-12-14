/**
 * Stand-ins for the browser and the server, so the screen-sharing engine's real
 * code can be driven in plain Node. They are small on purpose and follow the real
 * rules:
 *
 *  - FakeScreenServer mirrors the database functions of migration 10: one
 *    presenter per room, take-over by the same person, heartbeats, a moderator who
 *    can end a share, and signals that only travel presenter <-> viewer in the
 *    allowed direction, with the sender stamped by the server and every signal run
 *    through the REAL incoming validator (so a badly shaped message from the
 *    engine fails a test).
 *  - FakeScreenPeerConnection / ScreenFakeNetwork reuse the voice fakes and add
 *    what screen sharing needs: addTrack and a video sender whose quality settings
 *    can be inspected.
 *  - createFakeScreenCapture stands in for the browser's screen picker.
 *
 * What this proves: the engine's logic. What it does NOT prove: that real
 * browsers connect and carry a picture, or that getDisplayMedia works. The first is
 * tested separately with real RTCPeerConnections; the second can only be tested by
 * a person, because the browser's picker needs one.
 */
import type { ScreenBackend, ScreenBackendHandlers, ScreenShareRow } from "@/features/screen/engine/types";
import { parseIncomingScreenSignal, type IncomingScreenSignal, type OutgoingScreenSignal } from "@/lib/screen/signals";
import type { ShareSurface } from "@/lib/screen/surface";

import { FakeNetwork, FakePeerConnection, FakeStream, FakeTrack } from "./voice-fakes";

export const P = "00000000-0000-4000-8000-0000000000a1"; // the presenter in most tests
export const V1 = "00000000-0000-4000-8000-0000000000b1";
export const V2 = "00000000-0000-4000-8000-0000000000b2";
export const V3 = "00000000-0000-4000-8000-0000000000b3";
export const V4 = "00000000-0000-4000-8000-0000000000b4";
export const V5 = "00000000-0000-4000-8000-0000000000b5";
export const V6 = "00000000-0000-4000-8000-0000000000b6";
export const V7 = "00000000-0000-4000-8000-0000000000b7";
export const MOD = "00000000-0000-4000-8000-0000000000c1"; // a moderator

/** A source of valid, distinct uuids for session ids. */
export function uuidSource(prefix = "0") {
  let n = 0;
  return () => `${prefix.repeat(8)}-0000-4000-8000-${String((n += 1)).padStart(12, "0")}`;
}

/* ------------------------------------------------------------------ capture */

let videoCounter = 0;

export class FakeVideoTrack {
  readonly kind = "video";
  readonly id = `video-${(videoCounter += 1)}`;
  readyState: "live" | "ended" = "live";
  stopped = false;
  contentHint = "";
  private readonly listeners = new Map<string, Set<() => void>>();
  constructor(readonly surface: string = "monitor") {}
  addEventListener(type: string, listener: () => void) {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }
  removeEventListener(type: string, listener: () => void) {
    this.listeners.get(type)?.delete(listener);
  }
  listenerCount(type: string) {
    return this.listeners.get(type)?.size ?? 0;
  }
  stop() {
    this.stopped = true;
    this.readyState = "ended"; // stop() on a real track does not fire "ended"
  }
  getSettings() {
    return { displaySurface: this.surface };
  }
  /** The person pressed the browser's own "Stop sharing". */
  browserStop() {
    this.readyState = "ended";
    for (const listener of [...(this.listeners.get("ended") ?? [])]) listener();
  }
}

export class FakeScreenStream {
  readonly id = `screen-${(videoCounter += 1)}`;
  constructor(readonly tracks: FakeVideoTrack[]) {}
  getTracks() {
    return this.tracks;
  }
  getVideoTracks() {
    return this.tracks;
  }
}

export interface FakeScreenCapture {
  readonly getDisplayMedia: (options: DisplayMediaStreamOptions) => Promise<MediaStream>;
  readonly requests: DisplayMediaStreamOptions[];
  readonly tracks: FakeVideoTrack[];
  /** Make the next request fail like a browser would. */
  failWith(name: string | null, message?: string): void;
  /** Hold the next request until `release()` (a picker that stays open). */
  hold(): { release(): void };
  /** What the next share will report as its surface. */
  surface: string;
}

export function createFakeScreenCapture(): FakeScreenCapture {
  const requests: DisplayMediaStreamOptions[] = [];
  const tracks: FakeVideoTrack[] = [];
  let failure: { name: string; message: string } | null = null;
  let gate: Promise<void> | null = null;
  const capture: FakeScreenCapture = {
    requests,
    tracks,
    surface: "monitor",
    failWith(name, message = "") {
      failure = name === null ? null : { name, message };
    },
    hold() {
      let release!: () => void;
      gate = new Promise<void>((resolve) => (release = resolve));
      return { release };
    },
    async getDisplayMedia(options) {
      requests.push(options);
      if (gate) {
        const waiting = gate;
        gate = null;
        await waiting;
      }
      if (failure) throw Object.assign(new Error(failure.message), { name: failure.name });
      const track = new FakeVideoTrack(capture.surface);
      tracks.push(track);
      return new FakeScreenStream([track]) as unknown as MediaStream;
    },
  };
  return capture;
}

/* ------------------------------------------------------- peer connections */

export interface FakeVideoSender {
  track: FakeVideoTrack | null;
  parameters: { encodings: { maxBitrate?: number; maxFramerate?: number }[]; degradationPreference?: string };
  getParameters(): FakeVideoSender["parameters"];
  setParameters(params: FakeVideoSender["parameters"]): Promise<void>;
  readonly history: FakeVideoSender["parameters"][];
}

function createVideoSender(track: FakeVideoTrack | null): FakeVideoSender {
  const sender: FakeVideoSender = {
    track,
    parameters: { encodings: [] },
    history: [],
    getParameters() {
      return sender.parameters;
    },
    async setParameters(params) {
      sender.parameters = JSON.parse(JSON.stringify(params));
      sender.history.push(sender.parameters);
    },
  };
  return sender;
}

export class FakeScreenPeerConnection extends FakePeerConnection {
  readonly senders: FakeVideoSender[] = [];
  addTrack(track: FakeVideoTrack, stream: unknown): FakeVideoSender {
    void stream;
    const sender = createVideoSender(track);
    this.senders.push(sender);
    return sender;
  }
  /** Every restart offer (an offer whose text says so). */
  get restartOffers(): string[] {
    return this.offers.filter((sdp) => sdp.includes("restart"));
  }
}

export class ScreenFakeNetwork extends FakeNetwork {
  override factoryFor(owner: string) {
    return (config: RTCConfiguration) => {
      const pc = new FakeScreenPeerConnection(owner, this, config);
      this.all.push(pc);
      return pc as unknown as RTCPeerConnection;
    };
  }
  screenOf(owner: string, remote?: string): FakeScreenPeerConnection[] {
    return this.of(owner, remote) as FakeScreenPeerConnection[];
  }
}

/* ------------------------------------------------------------------- server */

interface ServerShare {
  userId: string;
  sessionId: string;
  surface: ShareSurface;
  startedAt: number;
  lastSeen: number;
}

export interface LoggedScreenSignal {
  from: string;
  to: string;
  kind: string;
  data: unknown;
}

/** The database functions of migration 10, in memory. */
export class FakeScreenServer {
  share: ServerShare | null = null;
  readonly clients = new Map<string, ScreenBackendHandlers>();
  readonly moderators = new Set<string>([MOD]);
  readonly log: LoggedScreenSignal[] = [];
  /** Signals the server refused (the direction rules or the validator). */
  readonly refused: string[] = [];
  /** Milliseconds to hold each kind of signal before delivering it. */
  readonly delay: Partial<Record<string, number>> = {};
  private clock = 0;

  private announce() {
    for (const handlers of this.clients.values()) queueMicrotask(() => handlers.onShareChanged());
  }

  start(userId: string, sessionId: string, surface: ShareSurface) {
    if (this.share && this.share.userId !== userId) throw { message: "someone_is_presenting", code: "55006" };
    this.share = { userId, sessionId, surface, startedAt: (this.clock += 1), lastSeen: this.clock };
    this.announce();
  }
  stop(userId: string, sessionId: string) {
    if (this.share?.userId === userId && this.share.sessionId === sessionId) {
      this.share = null;
      this.announce();
    }
  }
  heartbeat(userId: string, sessionId: string) {
    if (this.share?.userId !== userId || this.share.sessionId !== sessionId) return false;
    this.share.lastSeen = this.clock += 1;
    return true;
  }
  end(userId: string) {
    if (!this.moderators.has(userId)) throw { message: "not_allowed", code: "42501" };
    const had = this.share !== null;
    this.share = null;
    if (had) this.announce();
    return had;
  }
  get(): ScreenShareRow | null {
    return this.share ? { userId: this.share.userId, sessionId: this.share.sessionId, surface: this.share.surface, startedAt: String(this.share.startedAt) } : null;
  }
  /** Delivers like send_screen_signal: direction checked, sender stamped, shape validated. */
  send(from: string, to: string, signal: OutgoingScreenSignal) {
    if (!this.share) throw { message: "nobody_presenting", code: "55000" };
    if (to === from) throw { message: "invalid_signal", code: "22023" };
    if (from === this.share.userId) {
      if (!["offer", "candidates", "hangup"].includes(signal.kind)) throw { message: "invalid_signal", code: "22023" };
    } else {
      if (to !== this.share.userId) throw { message: "invalid_signal", code: "22023" };
      if (!["watch", "unwatch", "answer", "candidates", "hangup"].includes(signal.kind)) throw { message: "invalid_signal", code: "22023" };
    }
    const envelope = JSON.parse(JSON.stringify({ from, presenterSession: this.share.sessionId, kind: signal.kind, data: signal.data }));
    const parsed = parseIncomingScreenSignal(envelope);
    if (!parsed) {
      this.refused.push(`${signal.kind}: ${JSON.stringify(signal.data).slice(0, 120)}`);
      throw { message: "invalid_signal", code: "22023" };
    }
    this.log.push({ from, to, kind: signal.kind, data: signal.data });
    const handlers = this.clients.get(to);
    const wait = this.delay[signal.kind];
    if (handlers && wait) setTimeout(() => handlers.onSignal(parsed), wait);
    else if (handlers) queueMicrotask(() => handlers.onSignal(parsed));
  }
  /** Test control: the database drops the share (stale, removed, room closed). */
  drop() {
    this.share = null;
    this.announce();
  }
  /** Deliver an arbitrary signal to someone, as if sent by `from` (for hostile or stale cases). */
  inject(to: string, signal: IncomingScreenSignal) {
    const handlers = this.clients.get(to);
    if (handlers) queueMicrotask(() => handlers.onSignal(signal));
  }
  signalsOfKind(kind: string, from?: string): LoggedScreenSignal[] {
    return this.log.filter((entry) => entry.kind === kind && (from === undefined || entry.from === from));
  }
}

export class FakeScreenBackend implements ScreenBackend {
  closed = false;
  connectCalls = 0;
  unloadCalls: string[] = [];
  stopCalls: string[] = [];
  startCalls: { sessionId: string; surface: ShareSurface }[] = [];
  heartbeatCalls = 0;
  failConnect: unknown = null;
  failStart: unknown = null;
  constructor(
    private readonly server: FakeScreenServer,
    private readonly userId: string,
  ) {}
  async connect(handlers: ScreenBackendHandlers) {
    this.connectCalls += 1;
    if (this.failConnect) throw this.failConnect;
    this.closed = false;
    this.server.clients.set(this.userId, handlers);
  }
  async get() {
    return this.server.get();
  }
  async start(sessionId: string, surface: ShareSurface) {
    this.startCalls.push({ sessionId, surface });
    if (this.failStart) throw this.failStart;
    this.server.start(this.userId, sessionId, surface);
  }
  async stop(sessionId: string) {
    this.stopCalls.push(sessionId);
    this.server.stop(this.userId, sessionId);
  }
  async heartbeat(sessionId: string) {
    this.heartbeatCalls += 1;
    return this.server.heartbeat(this.userId, sessionId);
  }
  async endShare() {
    return this.server.end(this.userId);
  }
  async sendSignal(toUserId: string, signal: OutgoingScreenSignal) {
    this.server.send(this.userId, toUserId, signal);
  }
  stopOnUnload(sessionId: string) {
    this.unloadCalls.push(sessionId);
    this.server.stop(this.userId, sessionId);
  }
  close() {
    this.closed = true;
    this.server.clients.delete(this.userId);
  }
}

export { FakeStream, FakeTrack };
