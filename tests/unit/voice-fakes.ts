/**
 * Stand-ins for the browser and the server, so the voice engine's real code can be
 * driven in plain Node. They are small on purpose and follow the real rules:
 *
 *  - FakeVoiceServer mirrors the database functions of migration 9: one session per
 *    person, a limit of 8, signals only between two people in voice, the sender
 *    stamped by the server, and every signal run through the REAL incoming
 *    validator (so a badly shaped message from the engine fails a test).
 *  - FakePeerConnection keeps the shape of RTCPeerConnection the engine uses
 *    (transceivers, offers, answers, candidates, connection states) and lets a test
 *    decide when a connection comes up, drops or fails.
 *  - FakeNetwork pairs the two ends of a connection once both have exchanged
 *    descriptions, like ICE would.
 *
 * What this proves: the engine's logic. What it does NOT prove: that real browsers
 * connect and carry audio. That is tested separately with real RTCPeerConnections.
 */
import type { VoiceBackend, VoiceBackendHandlers, VoiceParticipantRow } from "@/features/voice/engine/types";
import { parseIncomingSignal, type IncomingSignal, type OutgoingSignal } from "@/lib/voice/signals";

/* ------------------------------------------------------------ people & ids */

export const A = "00000000-0000-4000-8000-00000000000a";
export const B = "00000000-0000-4000-8000-00000000000b";
export const C = "00000000-0000-4000-8000-00000000000c";
export const D = "00000000-0000-4000-8000-00000000000d";

/* ----------------------------------------------------------- media objects */

let trackCounter = 0;

export class FakeTrack {
  kind: "audio" | "video" = "audio";
  readonly id = `track-${(trackCounter += 1)}`;
  enabled = true;
  readyState: "live" | "ended" = "live";
  stopped = false;
  onended: (() => void) | null = null;
  constructor(readonly deviceId = "default-mic") {}
  stop() {
    this.stopped = true;
    this.readyState = "ended";
  }
  getSettings() {
    return { deviceId: this.deviceId };
  }
  /** The device was unplugged. */
  unplug() {
    this.readyState = "ended";
    this.onended?.();
  }
}

export class FakeStream {
  readonly id = `stream-${(trackCounter += 1)}`;
  constructor(readonly tracks: FakeTrack[]) {}
  getTracks() {
    return this.tracks;
  }
  getAudioTracks() {
    return this.tracks.filter((track) => track.kind === "audio");
  }
  getVideoTracks() {
    return this.tracks.filter((track) => track.kind === "video");
  }
}

export interface FakeMicrophone {
  readonly getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  readonly requests: MediaStreamConstraints[];
  readonly tracks: FakeTrack[];
  /** Make the next request fail like a browser would. */
  failWith(name: string | null): void;
  /** Hold the next request until `release()` (a permission prompt that stays open). */
  hold(): { release(): void };
}

export function createFakeMicrophone(): FakeMicrophone {
  const requests: MediaStreamConstraints[] = [];
  const tracks: FakeTrack[] = [];
  let failure: string | null = null;
  let gate: Promise<void> | null = null;
  return {
    requests,
    tracks,
    failWith(name) {
      failure = name;
    },
    hold() {
      let release!: () => void;
      gate = new Promise<void>((resolve) => (release = resolve));
      return { release };
    },
    async getUserMedia(constraints) {
      requests.push(constraints);
      if (gate) {
        const waiting = gate;
        gate = null;
        await waiting;
      }
      if (failure) throw { name: failure };
      if (!constraints.audio && constraints.video) {
        const camera = new FakeTrack("camera");
        camera.kind = "video";
        tracks.push(camera);
        return new FakeStream([camera]) as unknown as MediaStream;
      }
      const audio = constraints.audio as MediaTrackConstraints;
      const exact = (audio.deviceId as ConstrainDOMStringParameters | undefined)?.exact;
      const track = new FakeTrack(typeof exact === "string" ? exact : "default-mic");
      tracks.push(track);
      return new FakeStream([track]) as unknown as MediaStream;
    },
  };
}

/* ------------------------------------------------------------ peer connections */

/** The data channel that says "my camera is on". Messages reach the other end once the network is up. */
export class FakeDataChannel {
  readyState: "connecting" | "open" | "closed" = "connecting";
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  other: FakeDataChannel | null = null;
  send(data: unknown) {
    this.other?.onmessage?.({ data });
  }
  open(other: FakeDataChannel) {
    this.other = other;
    this.readyState = "open";
  }
}

interface FakeSender {
  track: FakeTrack | null;
  replaceTrack(track: FakeTrack | null): Promise<void>;
  getParameters(): { encodings: { maxBitrate?: number }[] };
  setParameters(params: { encodings: { maxBitrate?: number }[] }): Promise<void>;
  readonly history: (FakeTrack | null)[];
  parameters: { encodings: { maxBitrate?: number }[] };
}

interface FakeTransceiver {
  direction: string;
  sender: FakeSender;
  receiver: { track: { kind: string } };
}

function createSender(): FakeSender {
  const sender: FakeSender = {
    track: null,
    history: [],
    parameters: { encodings: [] },
    async replaceTrack(track) {
      sender.track = track;
      sender.history.push(track);
    },
    getParameters() {
      return sender.parameters;
    },
    async setParameters(params) {
      sender.parameters = params;
    },
  };
  return sender;
}

export class FakePeerConnection {
  connectionState: string = "new";
  iceConnectionState: string = "new";
  remoteDescription: { type: string; sdp: string } | null = null;
  localDescription: { type: string; sdp: string } | null = null;
  onicecandidate: ((event: { candidate: { toJSON(): RTCIceCandidateInit } | null }) => void) | null = null;
  ontrack: ((event: { track: unknown; streams: unknown[] }) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  oniceconnectionstatechange: (() => void) | null = null;
  closed = false;
  restarted = 0;
  readonly addedCandidates: RTCIceCandidateInit[] = [];
  readonly transceivers: FakeTransceiver[] = [];
  readonly offers: string[] = [];
  /** Who owns this connection and who is on the other end (learned from the descriptions). */
  remoteOwner: string | null = null;
  private counter = 0;
  /** Set once the network has brought this connection up. */
  everConnected = false;

  constructor(
    readonly owner: string,
    readonly network: FakeNetwork,
    readonly config: RTCConfiguration,
  ) {}

  addTransceiver(kind: string, init: { direction: string }): FakeTransceiver {
    const transceiver: FakeTransceiver = { direction: init.direction, sender: createSender(), receiver: { track: { kind } } };
    this.transceivers.push(transceiver);
    return transceiver;
  }
  getTransceivers() {
    return this.transceivers;
  }
  channel: FakeDataChannel | null = null;
  createDataChannel(label: string, options: { negotiated: boolean; id: number }) {
    void label;
    void options;
    this.channel = new FakeDataChannel();
    return this.channel;
  }
  async createOffer(options?: { iceRestart?: boolean }) {
    this.counter += 1;
    const sdp = `offer from ${this.owner} #${this.counter}${options?.iceRestart ? " restart" : ""}`;
    this.offers.push(sdp);
    return { type: "offer", sdp };
  }
  async createAnswer() {
    this.counter += 1;
    return { type: "answer", sdp: `answer from ${this.owner} #${this.counter}` };
  }
  async setLocalDescription(description: { type: string; sdp: string }) {
    this.localDescription = description;
    // Like a real browser, gathering produces a candidate or two after the description is set.
    queueMicrotask(() => {
      if (this.closed) return;
      this.onicecandidate?.({ candidate: { toJSON: () => ({ candidate: `candidate:1 1 udp 1 10.0.0.1 5000 typ host owner=${this.owner}`, sdpMid: "0", sdpMLineIndex: 0, usernameFragment: "frag" }) } });
      this.onicecandidate?.({ candidate: { toJSON: () => ({ candidate: `candidate:2 1 udp 1 10.0.0.2 5001 typ srflx owner=${this.owner}`, sdpMid: "0", sdpMLineIndex: 0, usernameFragment: "frag" }) } });
      this.onicecandidate?.({ candidate: null }); // end of candidates
    });
  }
  async setRemoteDescription(description: { type: string; sdp: string }) {
    this.remoteDescription = description;
    const match = /from (\S+)/.exec(description.sdp);
    this.remoteOwner = match?.[1] ?? null;
    if (description.type === "offer" && this.transceivers.length === 0) {
      // Applying an offer creates the receiving end (receive-only until we say otherwise).
      this.transceivers.push({ direction: "recvonly", sender: createSender(), receiver: { track: { kind: "audio" } } });
      this.transceivers.push({ direction: "recvonly", sender: createSender(), receiver: { track: { kind: "video" } } });
    }
  }
  async addIceCandidate(candidate: RTCIceCandidateInit) {
    this.addedCandidates.push(candidate);
  }
  restartIce() {
    this.restarted += 1;
  }
  close() {
    this.closed = true;
    this.connectionState = "closed";
    this.network.forget(this);
  }

  /** Test control: the browser reports a new state. */
  setState(state: string) {
    if (this.closed) return;
    this.connectionState = state;
    this.iceConnectionState = state === "connected" ? "connected" : state;
    this.onconnectionstatechange?.();
  }
  /** Test control: bring the connection up and deliver the other side's audio. */
  bringUp(remoteStream: unknown) {
    if (this.closed) return;
    const first = !this.everConnected;
    this.everConnected = true;
    this.setState("connected");
    if (first) this.ontrack?.({ track: { kind: "audio" }, streams: [remoteStream] });
  }
}

export class FakeNetwork {
  readonly all: FakePeerConnection[] = [];
  /** Also deliver a camera track when a pair comes up (the tests that use it provide a MediaStream). */
  withVideo = false;

  /** A factory for one person's engine. */
  factoryFor(owner: string) {
    return (config: RTCConfiguration) => {
      const pc = new FakePeerConnection(owner, this, config);
      this.all.push(pc);
      return pc as unknown as RTCPeerConnection;
    };
  }
  forget(pc: FakePeerConnection) {
    void pc;
  }
  /** Open connections owned by someone, optionally towards one person. */
  of(owner: string, remote?: string): FakePeerConnection[] {
    return this.all.filter((pc) => pc.owner === owner && !pc.closed && (remote === undefined || pc.remoteOwner === remote));
  }
  /**
   * Brings up every pair of connections that have exchanged descriptions (each has a
   * remote description from the other) and delivers each side's audio to the other.
   */
  settle() {
    for (const pc of this.all) {
      if (pc.closed || pc.everConnected || !pc.remoteDescription || !pc.localDescription) continue;
      const other = this.all.find((o) => o !== pc && !o.closed && o.owner === pc.remoteOwner && o.remoteOwner === pc.owner && o.remoteDescription && o.localDescription);
      if (!other) continue;
      pc.bringUp(new FakeStream([new FakeTrack()]));
      other.bringUp(new FakeStream([new FakeTrack()]));
      if (this.withVideo) for (const end of [pc, other]) end.ontrack?.({ track: { kind: "video" }, streams: [] });
      if (pc.channel && other.channel) {
        pc.channel.open(other.channel);
        other.channel.open(pc.channel);
        pc.channel.onopen?.();
        other.channel.onopen?.();
      }
    }
  }
}

/* ------------------------------------------------------------------- server */

interface ServerSession {
  sessionId: string;
  muted: boolean;
  listenOnly: boolean;
  joinedAt: number;
  lastSeen: number;
}

export interface LoggedSignal {
  from: string;
  to: string;
  kind: string;
  data: unknown;
}

/** The database functions of migration 9, in memory. */
export class FakeVoiceServer {
  readonly sessions = new Map<string, ServerSession>();
  readonly clients = new Map<string, VoiceBackendHandlers>();
  readonly log: LoggedSignal[] = [];
  /** Signals the server refused (for tests that check validation). */
  readonly refused: string[] = [];
  /** Milliseconds to hold each kind of signal before delivering it (the network reorders things). */
  readonly delay: Partial<Record<string, number>> = {};
  private clock = 0;

  private announce() {
    for (const handlers of this.clients.values()) queueMicrotask(() => handlers.onParticipantsChanged());
  }

  join(userId: string, sessionId: string, state: { muted: boolean; listenOnly: boolean }) {
    const others = [...this.sessions.keys()].filter((id) => id !== userId).length;
    if (others >= 8) throw { message: "voice_full" };
    this.sessions.set(userId, { sessionId, muted: state.muted, listenOnly: state.listenOnly, joinedAt: (this.clock += 1), lastSeen: this.clock });
    this.announce();
  }
  leave(userId: string, sessionId: string) {
    if (this.sessions.get(userId)?.sessionId === sessionId) {
      this.sessions.delete(userId);
      this.announce();
    }
  }
  heartbeat(userId: string, sessionId: string) {
    const session = this.sessions.get(userId);
    if (session?.sessionId !== sessionId) return false;
    session.lastSeen = (this.clock += 1);
    return true;
  }
  updateState(userId: string, sessionId: string, state: { muted: boolean; listenOnly: boolean }) {
    const session = this.sessions.get(userId);
    if (session?.sessionId !== sessionId) return false;
    if (session.muted !== state.muted || session.listenOnly !== state.listenOnly) {
      session.muted = state.muted;
      session.listenOnly = state.listenOnly;
      this.announce();
    }
    return true;
  }
  list(): VoiceParticipantRow[] {
    return [...this.sessions.entries()]
      .sort((a, b) => a[1].joinedAt - b[1].joinedAt)
      .map(([userId, s]) => ({ userId, sessionId: s.sessionId, muted: s.muted, listenOnly: s.listenOnly, joinedAt: String(s.joinedAt) }));
  }
  /** Delivers like send_voice_signal: both in voice, sender stamped, shape validated. */
  send(from: string, to: string, signal: OutgoingSignal) {
    const sender = this.sessions.get(from);
    const target = this.sessions.get(to);
    if (!sender) throw { message: "not_in_voice" };
    if (!target || to === from) throw { message: "peer_not_in_voice" };
    const envelope = JSON.parse(JSON.stringify({ from, fromSession: sender.sessionId, toSession: target.sessionId, kind: signal.kind, data: signal.data }));
    const parsed = parseIncomingSignal(envelope);
    if (!parsed) {
      this.refused.push(`${signal.kind}: ${JSON.stringify(signal.data).slice(0, 120)}`);
      throw { message: "invalid_signal" };
    }
    this.log.push({ from, to, kind: signal.kind, data: signal.data });
    const handlers = this.clients.get(to);
    const wait = this.delay[signal.kind];
    if (handlers && wait) setTimeout(() => handlers.onSignal(parsed), wait);
    else if (handlers) queueMicrotask(() => handlers.onSignal(parsed));
  }
  /** Test control: the database drops a person (stale, removed, room closed). */
  drop(userId: string) {
    this.sessions.delete(userId);
    this.announce();
  }
  /** Deliver an arbitrary signal to someone, as if sent by `from` (for hostile or stale cases). */
  inject(to: string, signal: IncomingSignal) {
    const handlers = this.clients.get(to);
    if (handlers) queueMicrotask(() => handlers.onSignal(signal));
  }
}

export class FakeBackend implements VoiceBackend {
  closed = false;
  connectCalls = 0;
  unloadCalls: string[] = [];
  failConnect: Error | null = null;
  constructor(
    private readonly server: FakeVoiceServer,
    private readonly userId: string,
  ) {}
  async connect(handlers: VoiceBackendHandlers) {
    this.connectCalls += 1;
    if (this.failConnect) throw this.failConnect;
    this.closed = false;
    this.server.clients.set(this.userId, handlers);
  }
  async join(sessionId: string, state: { muted: boolean; listenOnly: boolean }) {
    this.server.join(this.userId, sessionId, state);
  }
  async leave(sessionId: string) {
    this.server.leave(this.userId, sessionId);
  }
  async heartbeat(sessionId: string) {
    return this.server.heartbeat(this.userId, sessionId);
  }
  async updateState(sessionId: string, state: { muted: boolean; listenOnly: boolean }) {
    return this.server.updateState(this.userId, sessionId, state);
  }
  async list() {
    return this.server.list();
  }
  async sendSignal(toUserId: string, signal: OutgoingSignal) {
    this.server.send(this.userId, toUserId, signal);
  }
  leaveOnUnload(sessionId: string) {
    this.unloadCalls.push(sessionId);
    this.server.leave(this.userId, sessionId);
  }
  close() {
    this.closed = true;
    this.server.clients.delete(this.userId);
  }
}

/* ------------------------------------------------------------ audio ports */

export class FakeAudioOutput {
  readonly attached = new Map<string, unknown>();
  readonly mutedPeople = new Set<string>();
  volume = 1;
  disposed = false;
  attach(userId: string, stream: unknown) {
    this.attached.set(userId, stream);
  }
  detach(userId: string) {
    this.attached.delete(userId);
  }
  setPersonMuted(userId: string, muted: boolean) {
    if (muted) this.mutedPeople.add(userId);
    else this.mutedPeople.delete(userId);
  }
  setVolume(volume: number) {
    this.volume = volume;
  }
  dispose() {
    this.disposed = true;
    this.attached.clear();
  }
}

export class FakeLevels {
  readonly watched = new Set<string>();
  watch(userId: string) {
    this.watched.add(userId);
  }
  unwatch(userId: string) {
    this.watched.delete(userId);
  }
  dispose() {
    this.watched.clear();
  }
}
