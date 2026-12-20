/**
 * The voice engine: everything about being "in voice" in one room, with no
 * knowledge of React, Supabase or the page. It owns
 *   - the microphone (asked for only when you join; stopped when you leave),
 *   - your voice session (join, heartbeat, mute state, leave),
 *   - one PeerLink per other person (a full mesh), their reconnection and cleanup,
 *   - the audio of each remote person (through an output port) and the level
 *     analysis of every stream (through a level port).
 * It publishes immutable snapshots, so the panel re-renders only when something
 * it shows has changed. See docs/PHASE7_VOICE_CHAT.md.
 *
 * It never claims a state it does not have: a person is "connected" only when the
 * browser's own connection says so, and "failed" once the retries are used up.
 */
import { VOICE_HEARTBEAT_MS } from "@/lib/voice/constants";
import { describeVoiceError, type VoiceFailure } from "@/lib/voice/errors";
import { isOfferer, planMesh, reconnectDelay, summarizeConnections, type PeerStatus, type VoicePeer } from "@/lib/voice/mesh-plan";
import { classifyMicError, describeMicProblem } from "@/lib/voice/mic-errors";
import { CAMERA_CONSTRAINTS } from "@/lib/voice/video";
import type { IncomingSignal, OutgoingSignal } from "@/lib/voice/signals";

import { PeerLink } from "./peer-link";
import type {
  CameraInfo,
  CameraState,
  MicInfo,
  MicState,
  VoiceBackendHandlers,
  VoiceEngineDeps,
  VoiceError,
  VoiceParticipantRow,
  VoiceParticipantView,
  VoicePhase,
  VoiceSnapshot,
} from "./types";

interface PeerRecord {
  peer: VoicePeer;
  link: PeerLink | null;
  status: PeerStatus;
  attempts: number;
  stream: MediaStream | null;
  /** Their camera picture, as received; shown only while they say the camera is on. */
  video: MediaStream | null;
  cameraOn: boolean;
  rebuildTimer: ReturnType<typeof setTimeout> | undefined;
}

const MAX_BUFFERED_SIGNALS = 60;
const MAX_EARLY_LINKS = 20;

const NO_DEVICES: MicInfo["devices"] = [];

export interface JoinOptions {
  /** Join without a microphone. */
  readonly listenOnly?: boolean;
  /** A specific input device. */
  readonly deviceId?: string | null;
}

export class VoiceEngine {
  private readonly deps: VoiceEngineDeps;
  private readonly listeners = new Set<() => void>();
  private snapshot: VoiceSnapshot;

  private phase: VoicePhase = "idle";
  private error: VoiceError | null = null;
  private notice: string | null = null;
  private sessionId: string | null = null;
  private rtcConfig: RTCConfiguration = { iceServers: [] };
  private relayAvailable = false;

  // microphone
  private stream: MediaStream | null = null;
  private track: MediaStreamTrack | null = null;
  private micState: MicState = "off";
  private micMessage: MicInfo["message"] = null;
  private muted = false;
  private listenOnly = false;
  private deviceId: string | null = null;
  private devices: MicInfo["devices"] = NO_DEVICES;

  // camera
  private cameraStream: MediaStream | null = null;
  private cameraState: CameraState = "off";
  private cameraMessage: CameraInfo["message"] = null;
  private cameraOperation = 0;

  // others
  private rows: VoiceParticipantRow[] = [];
  private readonly peers = new Map<string, PeerRecord>();
  private readonly mutedByMe = new Set<string>();
  private outputVolume = 1;
  private audioBlocked = false;

  // plumbing
  private heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  private readonly unsubscribers: (() => void)[] = [];
  private refreshToken = 0;
  private pending: IncomingSignal[] = [];
  private readonly early = new Map<string, IncomingSignal[]>();
  private micOperation = 0;

  constructor(deps: VoiceEngineDeps) {
    this.deps = deps;
    this.snapshot = this.build();
  }

  /* ---------------------------------------------------------------- snapshots */

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): VoiceSnapshot => this.snapshot;

  private emit(): void {
    this.snapshot = this.build();
    for (const listener of [...this.listeners]) listener();
  }

  private build(): VoiceSnapshot {
    const me = this.deps.userId;
    const participants: VoiceParticipantView[] = this.rows.map((row) => {
      const isMe = row.userId === me;
      const record = this.peers.get(row.userId);
      return {
        userId: row.userId,
        sessionId: row.sessionId,
        isMe,
        muted: isMe ? this.muted : row.muted,
        listenOnly: isMe ? this.listenOnly : row.listenOnly,
        link: isMe ? "connected" : (record?.status ?? "connecting"),
        mutedByMe: this.mutedByMe.has(row.userId),
        attempts: record?.attempts ?? 0,
        video: isMe ? this.cameraStream : record?.cameraOn ? record.video : null,
      };
    });
    const others = participants.filter((p) => !p.isMe).map((p) => p.link);
    return {
      phase: this.phase,
      error: this.error,
      notice: this.notice,
      mic: { state: this.micState, message: this.micMessage, muted: this.muted, deviceId: this.deviceId, devices: this.devices },
      camera: { state: this.cameraState, message: this.cameraMessage },
      listenOnly: this.listenOnly,
      participants,
      summary: summarizeConnections(others),
      relayAvailable: this.relayAvailable,
      audioBlocked: this.audioBlocked,
      sessionId: this.sessionId,
      outputVolume: this.outputVolume,
    };
  }

  /** Called by the audio output when the browser refuses to play until the page is touched. */
  setAudioBlocked(blocked: boolean): void {
    if (this.audioBlocked === blocked) return;
    this.audioBlocked = blocked;
    this.emit();
  }

  /** A notice has been read. */
  dismissNotice(): void {
    if (this.notice === null) return;
    this.notice = null;
    this.emit();
  }

  dismissError(): void {
    if (this.error === null) return;
    this.error = null;
    this.emit();
  }

  /* --------------------------------------------------------------------- join */

  /**
   * Joins voice. Returns true when you are in. The microphone is asked for FIRST
   * and only here (never on page load), while the click that started this is still
   * fresh. If it is refused you are NOT silently put in: the caller sees the problem
   * and can choose "join to listen".
   */
  async join(options: JoinOptions = {}): Promise<boolean> {
    if (this.phase !== "idle") return false;
    this.phase = "joining";
    this.error = null;
    this.notice = null;
    const session = (this.deps.newId ?? (() => crypto.randomUUID()))();
    this.sessionId = session;
    this.emit();

    this.listenOnly = options.listenOnly === true;
    if (!this.listenOnly) {
      const got = await this.acquireMic(options.deviceId ?? null);
      if (!got) {
        this.phase = "idle";
        this.sessionId = null;
        this.emit();
        return false;
      }
    } else {
      this.micState = "off";
      this.micMessage = null;
      void this.refreshDevices();
    }

    try {
      const ice = await this.deps.getIceServers();
      this.rtcConfig = { iceServers: ice.iceServers };
      this.relayAvailable = ice.relayAvailable;
    } catch {
      // getIceServers is expected to fall back by itself; if even that fails, no servers at all.
      this.rtcConfig = { iceServers: [] };
      this.relayAvailable = false;
    }
    if (this.phase !== "joining") return false; // left while the servers were being fetched

    const handlers: VoiceBackendHandlers = {
      onSignal: (signal) => this.onSignal(signal),
      onParticipantsChanged: () => void this.refreshParticipants(),
      onReconnected: () => void this.refreshParticipants(),
    };
    try {
      await this.deps.backend.connect(handlers);
      if (this.phase !== "joining") return false;
      await this.deps.backend.join(session, { muted: this.muted, listenOnly: this.listenOnly });
    } catch (error) {
      await this.abortJoin(describeVoiceError(error));
      return false;
    }
    if (this.phase !== "joining") {
      // leave() was called while joining: it cleans up, but the session may have just been created.
      void this.deps.backend.leave(session).catch(() => {});
      return false;
    }

    this.phase = "active";
    this.startHeartbeat();
    this.listenForEnvironment();
    this.emit();
    await this.refreshParticipants();
    return this.phase === "active";
  }

  private async abortJoin(failure: VoiceFailure): Promise<void> {
    this.stopMic();
    this.deps.backend.close();
    this.phase = "idle";
    this.sessionId = null;
    this.rows = [];
    this.error = { kind: failure.kind === "peer_gone" ? "other" : failure.kind, message: failure.message };
    this.emit();
  }

  /* -------------------------------------------------------------- microphone */

  private async acquireMic(deviceId: string | null): Promise<boolean> {
    const operation = ++this.micOperation;
    this.micState = "requesting";
    this.micMessage = null;
    this.emit();
    try {
      const stream = await this.deps.getUserMedia({
        audio: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
        video: false,
      });
      const track = stream.getAudioTracks()[0];
      if (!track) {
        stream.getTracks().forEach((t) => t.stop());
        throw { name: "NotFoundError" };
      }
      if (operation !== this.micOperation || (this.phase !== "joining" && this.phase !== "active")) {
        // The person left (or switched again) while the permission prompt was open.
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }
      track.enabled = !this.muted;
      track.onended = () => this.onMicLost(track);
      this.stream = stream;
      this.track = track;
      this.deviceId = track.getSettings?.().deviceId ?? deviceId;
      this.micState = "on";
      this.micMessage = null;
      this.deps.levels?.watch(this.deps.userId, stream);
      await this.refreshDevices();
      this.emit();
      return true;
    } catch (error) {
      if (operation !== this.micOperation) return false;
      const problem = classifyMicError(error);
      this.micState = problem;
      this.micMessage = describeMicProblem(problem);
      this.emit();
      return false;
    }
  }

  private stopMic(): void {
    this.micOperation += 1;
    const stream = this.stream;
    if (this.track) this.track.onended = null;
    this.stream = null;
    this.track = null;
    stream?.getTracks().forEach((t) => t.stop());
    this.deps.levels?.unwatch(this.deps.userId);
    this.micState = "off";
  }

  private async refreshDevices(): Promise<void> {
    try {
      const all = await this.deps.enumerateDevices();
      const inputs = all.filter((d) => d.kind === "audioinput" && d.deviceId !== "communications");
      this.devices = inputs.map((d, index) => ({ id: d.deviceId, label: d.label || `Microphone ${index + 1}` }));
      this.emit();
    } catch {
      // device listing is a convenience; voice does not depend on it
    }
  }

  private onMicLost(track: MediaStreamTrack): void {
    if (track !== this.track) return;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.deps.levels?.unwatch(this.deps.userId);
    this.stream = null;
    this.track = null;
    this.micState = "unavailable";
    this.micMessage = { title: "Your microphone was disconnected", hint: "Plug it back in or pick another input to talk again. You can still hear everyone." };
    this.listenOnly = true;
    for (const record of this.peers.values()) void record.link?.setLocalTrack(null);
    void this.pushState();
    this.emit();
  }

  /** Mute or unmute yourself. Takes effect on your microphone at once, then tells the room. */
  async setMuted(muted: boolean): Promise<void> {
    this.muted = muted;
    if (this.track) this.track.enabled = !muted;
    this.emit();
    await this.pushState();
  }

  /** Switch to another input device without leaving voice. */
  async selectDevice(deviceId: string): Promise<boolean> {
    if (this.phase !== "active" || this.listenOnly || !this.track) {
      // Listening only: choosing a device is the same as turning the microphone on.
      return this.enableMic(deviceId);
    }
    const previousStream = this.stream;
    const previousTrack = this.track;
    const operation = ++this.micOperation;
    try {
      const stream = await this.deps.getUserMedia({
        audio: { deviceId: { exact: deviceId }, echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
        video: false,
      });
      const track = stream.getAudioTracks()[0];
      if (!track || operation !== this.micOperation || this.phase !== "active") {
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }
      track.enabled = !this.muted;
      track.onended = () => this.onMicLost(track);
      previousTrack.onended = null;
      this.stream = stream;
      this.track = track;
      this.deviceId = track.getSettings?.().deviceId ?? deviceId;
      for (const record of this.peers.values()) void record.link?.setLocalTrack(track);
      this.deps.levels?.unwatch(this.deps.userId);
      this.deps.levels?.watch(this.deps.userId, stream);
      previousStream?.getTracks().forEach((t) => t.stop());
      this.emit();
      return true;
    } catch (error) {
      // Keep the microphone that works; tell the person why the switch did not happen.
      const problem = classifyMicError(error);
      this.micMessage = describeMicProblem(problem);
      this.emit();
      return false;
    }
  }

  /** Turn the microphone on after joining to listen only. */
  async enableMic(deviceId: string | null = null): Promise<boolean> {
    if (this.phase !== "active" || this.track) return false;
    const got = await this.acquireMic(deviceId);
    if (!got || !this.track) return false;
    this.listenOnly = false;
    for (const record of this.peers.values()) void record.link?.setLocalTrack(this.track);
    this.emit();
    await this.pushState();
    return true;
  }

  private async pushState(): Promise<void> {
    if (!this.sessionId || this.phase !== "active") return;
    try {
      const stillMine = await this.deps.backend.updateState(this.sessionId, { muted: this.muted, listenOnly: this.listenOnly });
      if (!stillMine) this.endBecause("Voice ended because you joined from another place or your connection was down for too long. Join again to continue.");
    } catch {
      // The local change already happened. The next heartbeat or change will tell the room.
    }
  }

  /* ------------------------------------------------------------------ camera */

  private get cameraTrack(): MediaStreamTrack | null {
    return this.cameraStream?.getVideoTracks()[0] ?? null;
  }

  /**
   * Turn my camera on or off. It is asked for only when you press the button,
   * and stopped (the camera light goes out) as soon as you turn it off.
   */
  async setCamera(on: boolean): Promise<boolean> {
    if (this.phase !== "active") return false;
    if (!on) {
      this.stopCamera();
      for (const record of this.peers.values()) void record.link?.setLocalVideo(null);
      this.emit();
      return true;
    }
    if (this.cameraState !== "off") return this.cameraState === "on";
    const operation = ++this.cameraOperation;
    this.cameraState = "starting";
    this.cameraMessage = null;
    this.emit();
    try {
      const stream = await this.deps.getUserMedia({ audio: false, video: CAMERA_CONSTRAINTS });
      const track = stream.getVideoTracks()[0];
      if (!track) throw { name: "NotFoundError" };
      if (operation !== this.cameraOperation || this.phase !== "active") {
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }
      track.onended = () => {
        if (this.cameraStream === stream) void this.setCamera(false);
      };
      this.cameraStream = stream;
      this.cameraState = "on";
      for (const record of this.peers.values()) void record.link?.setLocalVideo(track);
      this.emit();
      return true;
    } catch (error) {
      if (operation !== this.cameraOperation) return false;
      this.cameraState = "off";
      this.cameraMessage = describeCameraProblem(error);
      this.emit();
      return false;
    }
  }

  private stopCamera(): void {
    this.cameraOperation += 1;
    const stream = this.cameraStream;
    this.cameraStream = null;
    stream?.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
    this.cameraState = "off";
    this.cameraMessage = null;
  }

  /* ------------------------------------------------------------ participants */

  private async refreshParticipants(): Promise<void> {
    // Only once joined: before that my own session may not be in the list yet, and
    // "I am not listed" would be misread as "I was removed".
    if (this.phase !== "active" || !this.sessionId) return;
    const token = ++this.refreshToken;
    let rows: VoiceParticipantRow[];
    try {
      rows = await this.deps.backend.list();
    } catch (error) {
      const failure = describeVoiceError(error);
      if (failure.kind === "not_signed_in" || failure.kind === "not_member" || failure.kind === "closed") {
        this.endBecause(failure.message);
      }
      return; // anything else: the next change or heartbeat tries again
    }
    if (token !== this.refreshToken || !this.sessionId || this.phase !== "active") return;

    this.rows = rows;
    const links = new Map<string, { sessionId: string }>();
    for (const [userId, record] of this.peers) links.set(userId, { sessionId: record.peer.sessionId });
    const plan = planMesh({
      me: { userId: this.deps.userId, sessionId: this.sessionId },
      participants: rows.map((row) => ({ userId: row.userId, sessionId: row.sessionId })),
      links,
    });

    if (plan.displaced) {
      this.endBecause("Voice ended because you joined from another place or your connection was down for too long. Join again to continue.");
      return;
    }
    for (const closing of plan.close) this.removePeer(closing.userId, closing.reason === "left" ? "leaving" : "rebuild", false);
    for (const peer of plan.open) this.addPeer(peer);
    this.emit();
    this.drainPending();
  }

  private addPeer(peer: VoicePeer): void {
    const record: PeerRecord = { peer, link: null, status: "connecting", attempts: 0, stream: null, video: null, cameraOn: false, rebuildTimer: undefined };
    this.peers.set(peer.userId, record);
    this.createLink(record);
  }

  private removePeer(userId: string, reason: "leaving" | "failed" | "rebuild", notify: boolean): void {
    const record = this.peers.get(userId);
    if (!record) return;
    clearTimeout(record.rebuildTimer);
    this.closeLink(record, reason, notify);
    this.peers.delete(userId);
    this.mutedByMe.delete(userId);
  }

  private createLink(record: PeerRecord, linkId?: string): PeerLink {
    const offerer = isOfferer(this.deps.userId, record.peer.userId);
    const link: PeerLink = new PeerLink({
      them: record.peer,
      offerer,
      linkId,
      createPeerConnection: this.deps.createPeerConnection,
      rtcConfig: this.rtcConfig,
      localTrack: this.track,
      localVideo: this.cameraTrack,
      peerCount: () => this.peers.size,
      onVideo: (track) => {
        if (record.link !== link) return;
        record.video = new MediaStream([track]);
        this.emit();
      },
      onPeerCamera: (on) => {
        if (record.link !== link || record.cameraOn === on) return;
        record.cameraOn = on;
        this.emit();
      },
      send: (signal) => this.sendTo(record.peer.userId, signal),
      onStatus: (status) => this.onLinkStatus(record, link, status),
      onStream: (stream) => this.onLinkStream(record, link, stream),
    });
    record.link = link;
    record.status = record.attempts > 0 ? "reconnecting" : "connecting";
    if (offerer) void link.start();
    return link;
  }

  private closeLink(record: PeerRecord, reason: "leaving" | "failed" | "rebuild", notify: boolean): void {
    record.link?.close(reason, notify);
    record.link = null;
    record.video = null;
    record.cameraOn = false;
    if (record.stream) {
      this.deps.audioOutput?.detach(record.peer.userId);
      this.deps.levels?.unwatch(record.peer.userId);
      record.stream = null;
    }
  }

  private async sendTo(userId: string, signal: OutgoingSignal): Promise<void> {
    try {
      await this.deps.backend.sendSignal(userId, signal);
    } catch (error) {
      if (describeVoiceError(error).benign) return; // they left a moment ago: normal
      throw error;
    }
  }

  private onLinkStatus(record: PeerRecord, link: PeerLink, status: PeerStatus): void {
    if (record.link !== link) return; // an older attempt
    record.status = status;
    if (status === "connected") record.attempts = 0;
    if (status === "failed") {
      this.scheduleRebuild(record);
      return;
    }
    this.emit();
  }

  private onLinkStream(record: PeerRecord, link: PeerLink, stream: MediaStream): void {
    if (record.link !== link) return;
    record.stream = stream;
    this.deps.audioOutput?.attach(record.peer.userId, stream);
    this.deps.audioOutput?.setPersonMuted(record.peer.userId, this.mutedByMe.has(record.peer.userId));
    this.deps.levels?.watch(record.peer.userId, stream);
    this.emit();
  }

  /** Tear the connection down and try again after a growing delay, up to the limit; then say so honestly. */
  private scheduleRebuild(record: PeerRecord): void {
    const delay = reconnectDelay(record.attempts);
    this.closeLink(record, "failed", true);
    if (delay === null) {
      record.status = "failed";
      this.emit();
      return;
    }
    record.attempts += 1;
    record.status = "reconnecting";
    clearTimeout(record.rebuildTimer);
    record.rebuildTimer = setTimeout(() => {
      record.rebuildTimer = undefined;
      if (this.phase !== "active" || this.peers.get(record.peer.userId) !== record) return;
      this.createLink(record);
      this.emit();
    }, delay);
    this.emit();
  }

  /** "Try again" for someone whose connection failed for good. */
  retryPeer(userId: string): void {
    const record = this.peers.get(userId);
    if (!record || this.phase !== "active" || record.status !== "failed") return;
    record.attempts = 0;
    this.closeLink(record, "rebuild", false);
    this.createLink(record);
    this.emit();
  }

  /* ----------------------------------------------------------------- signals */

  private onSignal(signal: IncomingSignal): void {
    if (this.phase !== "active" && this.phase !== "joining") return;
    if (!this.sessionId || signal.toSession !== this.sessionId) return; // meant for an older session of mine
    if (signal.from === this.deps.userId) return;
    const record = this.peers.get(signal.from);
    if (!record || record.peer.sessionId !== signal.fromSession) {
      // Someone I have not heard of yet (they just joined) or a new session of theirs: look again, then retry.
      this.pending.push(signal);
      if (this.pending.length > MAX_BUFFERED_SIGNALS) this.pending.shift();
      void this.refreshParticipants();
      return;
    }
    this.route(record, signal);
  }

  private drainPending(): void {
    if (this.pending.length === 0) return;
    const waiting = this.pending;
    this.pending = [];
    for (const signal of waiting) {
      const record = this.peers.get(signal.from);
      if (record && record.peer.sessionId === signal.fromSession && signal.toSession === this.sessionId) this.route(record, signal);
      // otherwise: from someone who is not (or no longer) in voice. Dropped.
    }
  }

  private route(record: PeerRecord, signal: IncomingSignal): void {
    const me = this.deps.userId;
    const them = record.peer.userId;
    const linkOf = Array.isArray(signal.data) ? signal.data[0]?.link : signal.data.link;

    if (signal.kind === "offer") {
      if (isOfferer(me, them)) return; // only the other side may offer to me
      if (!record.link || record.link.linkId !== signal.data.link) {
        // A new attempt from the offerer: drop whatever I had, quietly, and answer this one.
        clearTimeout(record.rebuildTimer);
        this.closeLink(record, "rebuild", false);
        const link = this.createLink(record, signal.data.link);
        void link.handleSignal(signal).then(() => this.replayEarly(link));
        return;
      }
      void record.link.handleSignal(signal);
      return;
    }

    const link = record.link;
    if (!link || link.linkId !== linkOf) {
      // Candidates can overtake their offer on the way. Keep a few until the offer arrives.
      if (signal.kind === "candidates" && linkOf && !isOfferer(me, them)) this.keepEarly(linkOf, signal);
      return;
    }
    if (signal.kind === "hangup") {
      this.onPeerHangup(record, signal.data.reason);
      return;
    }
    void link.handleSignal(signal);
  }

  private keepEarly(linkId: string, signal: IncomingSignal): void {
    if (!this.early.has(linkId) && this.early.size >= MAX_EARLY_LINKS) {
      const oldest = this.early.keys().next().value;
      if (oldest !== undefined) this.early.delete(oldest);
    }
    const list = this.early.get(linkId) ?? [];
    if (list.length < 10) list.push(signal);
    this.early.set(linkId, list);
  }

  private replayEarly(link: PeerLink): void {
    const waiting = this.early.get(link.linkId);
    if (!waiting) return;
    this.early.delete(link.linkId);
    for (const signal of waiting) void link.handleSignal(signal);
  }

  private onPeerHangup(record: PeerRecord, reason: string | undefined): void {
    if (reason === "leaving") {
      // They are leaving voice. The list will drop them; stop trying to reach them.
      clearTimeout(record.rebuildTimer);
      this.closeLink(record, "leaving", false);
      record.status = "connecting";
      this.emit();
      return;
    }
    // They gave up on this attempt ("failed" or "rebuild").
    if (isOfferer(this.deps.userId, record.peer.userId)) {
      this.scheduleRebuild(record);
    } else {
      this.closeLink(record, "rebuild", false);
      record.status = "reconnecting";
      this.createLink(record); // wait for their next offer
      this.emit();
    }
  }

  /* ------------------------------------------------- heartbeat & environment */

  private startHeartbeat(): void {
    this.heartbeatTimer = setInterval(() => void this.beat(), VOICE_HEARTBEAT_MS);
  }

  private async beat(): Promise<void> {
    const session = this.sessionId;
    if (!session || this.phase !== "active") return;
    try {
      const alive = await this.deps.backend.heartbeat(session);
      if (!alive && this.sessionId === session && this.phase === "active") {
        this.endBecause("Voice ended because you joined from another place or your connection was down for too long. Join again to continue.");
      }
    } catch (error) {
      if (describeVoiceError(error).kind === "not_signed_in") this.endBecause("Your session has ended. Sign in again to use voice.");
      // anything else is a network hiccup: try again at the next beat
    }
  }

  private listenForEnvironment(): void {
    const { onDeviceChange, onOnline, onPageHide } = this.deps;
    if (onDeviceChange) this.unsubscribers.push(onDeviceChange(() => void this.refreshDevices()));
    if (onOnline) {
      this.unsubscribers.push(
        onOnline(() => {
          void this.beat();
          void this.refreshParticipants();
        }),
      );
    }
    if (onPageHide) {
      this.unsubscribers.push(
        onPageHide(() => {
          if (this.sessionId) this.deps.backend.leaveOnUnload(this.sessionId);
        }),
      );
    }
  }

  /* -------------------------------------------------------------- local-only */

  setPersonMuted(userId: string, muted: boolean): void {
    if (muted) this.mutedByMe.add(userId);
    else this.mutedByMe.delete(userId);
    this.deps.audioOutput?.setPersonMuted(userId, muted);
    this.emit();
  }

  setOutputVolume(volume: number): void {
    this.outputVolume = Math.min(1, Math.max(0, volume));
    this.deps.audioOutput?.setVolume(this.outputVolume);
    this.emit();
  }

  /* ------------------------------------------------------------------- leave */

  /** Leave voice: tells the others, stops the microphone, closes every connection. Safe to call twice. */
  async leave(): Promise<void> {
    if (this.phase === "idle" || this.phase === "leaving") return;
    const session = this.sessionId;
    const wasJoined = this.phase === "active";
    this.phase = "leaving";
    this.emit();
    this.stopTimers();
    this.closeEverything(true);
    if (session && wasJoined) {
      try {
        await this.deps.backend.leave(session);
      } catch {
        // The session expires by itself within 45 seconds.
      }
    }
    this.deps.backend.close();
    this.finish();
  }

  /** The session ended without the person asking (taken over, removed, offline too long). */
  private endBecause(notice: string): void {
    if (this.phase === "idle" || this.phase === "leaving") return;
    this.phase = "leaving";
    this.stopTimers();
    this.closeEverything(false);
    this.deps.backend.close();
    this.finish();
    this.notice = notice;
    this.emit();
  }

  private stopTimers(): void {
    clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = undefined;
    for (const unsubscribe of this.unsubscribers.splice(0)) unsubscribe();
  }

  private closeEverything(notify: boolean): void {
    for (const userId of [...this.peers.keys()]) this.removePeer(userId, "leaving", notify);
    this.pending = [];
    this.early.clear();
    this.stopMic();
    this.stopCamera();
  }

  private finish(): void {
    this.phase = "idle";
    this.sessionId = null;
    this.rows = [];
    this.listenOnly = false;
    this.muted = false;
    this.micState = "off";
    this.micMessage = null;
    this.deviceId = null;
    this.audioBlocked = false;
    this.mutedByMe.clear();
    this.emit();
  }

  /** Stops everything and drops listeners; for when the page or panel goes away. */
  dispose(): void {
    void this.leave();
    this.listeners.clear();
  }
}

function describeCameraProblem(error: unknown): { title: string; hint: string } {
  const name = (error as { name?: string } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") {
    return { title: "The camera was not allowed", hint: "Allow the camera for this site in your browser's settings, then try again." };
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") return { title: "No camera was found", hint: "Plug in a camera, or use a device that has one." };
  if (name === "NotReadableError") return { title: "The camera is busy", hint: "Close other apps or tabs that are using it, then try again." };
  return { title: "The camera could not start", hint: "Try again. If it keeps happening, reload the page." };
}
