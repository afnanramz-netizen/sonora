/**
 * One-way video connections for screen sharing.
 *
 * Unlike voice (a mesh where every pair talks both ways), a share is a star: the
 * PRESENTER holds one connection per viewer and sends the picture; each VIEWER
 * holds exactly one connection, to the presenter, and only receives. The
 * presenter always makes the offer, so there is nothing to resolve if both start
 * at once. A viewer names the connection attempt (the link id, sent with its
 * `watch` request) and both sides use that name, so a late message from an older
 * attempt can never confuse a newer one.
 *
 * Both classes report honest states: "connected" only when the browser says the
 * connection is, "failed" when it is not going to work.
 */
import { encodingFor } from "@/lib/screen/bitrate";
import { VIEWER_CONNECT_TIMEOUT_MS } from "@/lib/screen/constants";
import { newLinkId, type IncomingScreenSignal, type OutgoingScreenSignal } from "@/lib/screen/signals";
import { CANDIDATE_BATCH_MS, ICE_RESTART_AFTER_MS, MAX_CANDIDATES_PER_SIGNAL } from "@/lib/voice/constants";
import type { PeerStatus } from "@/lib/voice/mesh-plan";

interface LinkOptions {
  readonly createPeerConnection: (config: RTCConfiguration) => RTCPeerConnection;
  readonly rtcConfig: RTCConfiguration;
  /** Sends one signaling message to the other end. May reject. */
  readonly send: (signal: OutgoingScreenSignal) => Promise<void>;
  readonly onStatus: (status: PeerStatus) => void;
  readonly linkId?: string;
}

type CandidateData = Extract<OutgoingScreenSignal, { kind: "candidates" }>["data"][number];
type SignalOf<K extends IncomingScreenSignal["kind"]> = Extract<IncomingScreenSignal, { kind: K }>;

abstract class ScreenLink {
  readonly linkId: string;
  protected pc: RTCPeerConnection | null;
  protected closed = false;
  private status: PeerStatus = "connecting";
  private pendingRemoteCandidates: RTCIceCandidateInit[] = [];
  private outgoingCandidates: CandidateData[] = [];
  private candidateTimer: ReturnType<typeof setTimeout> | undefined;
  private connectTimer: ReturnType<typeof setTimeout> | undefined;
  private restartTimer: ReturnType<typeof setTimeout> | undefined;

  protected constructor(protected readonly options: LinkOptions, connectTimeoutMs: number) {
    this.linkId = options.linkId ?? newLinkId();
    this.pc = options.createPeerConnection(options.rtcConfig);
    this.wire(this.pc);
    this.connectTimer = setTimeout(() => this.fail(), connectTimeoutMs);
  }

  getStatus(): PeerStatus {
    return this.status;
  }

  /** The browser's connection, if the link is still open (for tests and diagnostics). */
  protected abstract onConnected(): void;
  /** The connection has been "disconnected" for a while. */
  protected abstract onLongDisconnect(): void;
  protected abstract onTrack(event: RTCTrackEvent): void;

  /** Ends the connection. `notify` tells the other side (best effort). */
  close(reason: "leaving" | "failed" | "rebuild" | "ended" | "full" = "leaving", notify = true): void {
    if (this.closed) return;
    this.closed = true;
    this.clearTimers();
    if (notify) void this.options.send({ kind: "hangup", data: { link: this.linkId, reason } }).catch(() => {});
    const pc = this.pc;
    this.pc = null;
    this.releaseSender();
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      pc.oniceconnectionstatechange = null;
      try {
        pc.close();
      } catch {
        // already closed
      }
    }
  }

  protected releaseSender(): void {}

  protected async acceptCandidates(items: readonly SignalOf<"candidates">["data"][number][]): Promise<void> {
    for (const item of items) {
      if (item.link !== this.linkId) continue;
      const candidate: RTCIceCandidateInit = { candidate: item.candidate, sdpMid: item.sdpMid ?? null, sdpMLineIndex: item.sdpMLineIndex ?? null, usernameFragment: item.usernameFragment ?? undefined };
      if (this.pc?.remoteDescription) await this.addCandidate(candidate);
      else this.pendingRemoteCandidates.push(candidate);
    }
  }

  protected async flushRemoteCandidates(): Promise<void> {
    const queued = this.pendingRemoteCandidates;
    this.pendingRemoteCandidates = [];
    for (const candidate of queued) await this.addCandidate(candidate);
  }

  protected fail(): void {
    if (this.closed) return;
    clearTimeout(this.connectTimer);
    clearTimeout(this.restartTimer);
    this.setStatus("failed");
  }

  // ---------------------------------------------------------------------------

  private wire(pc: RTCPeerConnection): void {
    pc.onicecandidate = (event) => {
      if (!event.candidate || this.closed) return; // null marks the end of candidates; nothing to send
      const json = event.candidate.toJSON();
      this.outgoingCandidates.push({
        link: this.linkId,
        candidate: json.candidate ?? "",
        sdpMid: json.sdpMid ?? null,
        sdpMLineIndex: json.sdpMLineIndex ?? null,
        usernameFragment: json.usernameFragment ?? null,
      });
      this.candidateTimer ??= setTimeout(() => this.flushCandidates(), CANDIDATE_BATCH_MS);
    };
    pc.ontrack = (event) => {
      if (!this.closed) this.onTrack(event);
    };
    pc.onconnectionstatechange = () => this.onState();
    pc.oniceconnectionstatechange = () => {
      // Older Safari versions report only the ICE state.
      if (pc.connectionState === undefined) this.onState();
    };
  }

  private onState(): void {
    if (this.closed || !this.pc) return;
    const state = this.pc.connectionState ?? iceToConnectionState(this.pc.iceConnectionState);
    if (state === "connected") {
      clearTimeout(this.connectTimer);
      clearTimeout(this.restartTimer);
      this.setStatus("connected");
      this.onConnected();
    } else if (state === "disconnected") {
      this.setStatus("reconnecting");
      // Often a blip. If it lasts, the presenter asks for fresh network paths.
      clearTimeout(this.restartTimer);
      this.restartTimer = setTimeout(() => this.onLongDisconnect(), ICE_RESTART_AFTER_MS);
    } else if (state === "failed") {
      this.fail();
    }
  }

  private setStatus(status: PeerStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.options.onStatus(status);
  }

  private async addCandidate(candidate: RTCIceCandidateInit): Promise<void> {
    try {
      await this.pc?.addIceCandidate(candidate);
    } catch {
      // a candidate that does not fit this connection is simply skipped
    }
  }

  private flushCandidates(): void {
    this.candidateTimer = undefined;
    if (this.closed) return;
    const batch = this.outgoingCandidates.splice(0, this.outgoingCandidates.length);
    for (let index = 0; index < batch.length; index += MAX_CANDIDATES_PER_SIGNAL) {
      void this.options.send({ kind: "candidates", data: batch.slice(index, index + MAX_CANDIDATES_PER_SIGNAL) }).catch(() => {});
    }
  }

  private clearTimers(): void {
    clearTimeout(this.candidateTimer);
    clearTimeout(this.connectTimer);
    clearTimeout(this.restartTimer);
    this.candidateTimer = undefined;
  }
}

/* ============================================================================ presenter */

export interface PresenterLinkOptions extends LinkOptions {
  /** The captured screen. Never changed or replaced by a link: only handed to the browser to send. */
  readonly track: MediaStreamTrack;
  readonly stream: MediaStream;
  /** How many people are watching, counting this one (decides the picture quality). */
  readonly viewerCount: () => number;
}

/** The presenter's connection to ONE viewer. It sends the picture and receives nothing. */
export class PresenterLink extends ScreenLink {
  private sender: RTCRtpSender | null = null;
  private readonly presenterOptions: PresenterLinkOptions;

  constructor(options: PresenterLinkOptions) {
    super(options, VIEWER_CONNECT_TIMEOUT_MS);
    this.presenterOptions = options;
  }

  /** Puts the screen on the connection and sends the offer. */
  async start(): Promise<void> {
    const pc = this.pc;
    if (!pc || this.closed) return;
    this.sender = pc.addTrack(this.presenterOptions.track, this.presenterOptions.stream);
    await this.negotiate(false);
  }

  async handleSignal(signal: SignalOf<"answer"> | SignalOf<"candidates">): Promise<void> {
    if (this.closed || !this.pc) return;
    if (!Array.isArray(signal.data) && signal.data.link !== this.linkId) return; // an older attempt
    try {
      if (signal.kind === "answer") {
        await this.pc.setRemoteDescription({ type: "answer", sdp: signal.data.sdp });
        await this.flushRemoteCandidates();
      } else {
        await this.acceptCandidates(signal.data);
      }
    } catch {
      // A bad or out-of-order message must not break the connection that exists.
      // If the connection really is broken, the browser will say so and we will fail honestly.
    }
  }

  /** Re-applies the picture quality for the current number of viewers. */
  async applyEncoding(): Promise<void> {
    const sender = this.sender;
    if (!sender?.getParameters || this.closed) return;
    try {
      const params = sender.getParameters() as RTCRtpSendParameters & { degradationPreference?: string };
      if (!params.encodings || params.encodings.length === 0) params.encodings = [{}];
      const wanted = encodingFor(this.presenterOptions.viewerCount());
      const first = params.encodings[0]!;
      first.maxBitrate = wanted.maxBitrate;
      first.maxFramerate = wanted.maxFramerate;
      // For slides, documents and code the text stays sharp and the frame rate gives way first.
      params.degradationPreference = "maintain-resolution";
      await sender.setParameters(params);
    } catch {
      // not every browser lets the quality be steered; the share still works
    }
  }

  protected override onConnected(): void {
    void this.applyEncoding();
  }

  protected override onLongDisconnect(): void {
    void this.restartIce();
  }

  protected override onTrack(): void {
    // The presenter sends only; anything arriving is ignored.
  }

  protected override releaseSender(): void {
    this.sender = null;
  }

  /** A new offer on the same connection with fresh network candidates. */
  async restartIce(): Promise<void> {
    if (this.closed || !this.pc) return;
    this.pc.restartIce?.();
    await this.negotiate(true);
  }

  private async negotiate(iceRestart: boolean): Promise<void> {
    const pc = this.pc;
    if (!pc || this.closed) return;
    try {
      const offer = await pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
      await pc.setLocalDescription(offer);
      await this.options.send({ kind: "offer", data: { link: this.linkId, type: "offer", sdp: pc.localDescription?.sdp ?? offer.sdp ?? "" } });
    } catch {
      this.fail();
    }
  }
}

/* ============================================================================ viewer */

export interface ViewerLinkOptions extends LinkOptions {
  /** Who is presenting, and which of their shares this connection is for. */
  readonly presenterUserId: string;
  readonly presenterSession: string;
  readonly onStream: (stream: MediaStream) => void;
}

/** A viewer's connection to the presenter. It receives the picture and sends nothing but signalling. */
export class ViewerLink extends ScreenLink {
  readonly presenterUserId: string;
  readonly presenterSession: string;
  private readonly viewerOptions: ViewerLinkOptions;

  constructor(options: ViewerLinkOptions) {
    super(options, VIEWER_CONNECT_TIMEOUT_MS);
    this.presenterUserId = options.presenterUserId;
    this.presenterSession = options.presenterSession;
    this.viewerOptions = options;
  }

  async handleSignal(signal: SignalOf<"offer"> | SignalOf<"candidates">): Promise<void> {
    if (this.closed || !this.pc) return;
    if (!Array.isArray(signal.data) && signal.data.link !== this.linkId) return; // an older attempt
    try {
      if (signal.kind === "offer") {
        // The first offer, or a later one on the same connection (the presenter restarting the network paths).
        await this.pc.setRemoteDescription({ type: "offer", sdp: signal.data.sdp });
        await this.flushRemoteCandidates();
        const answer = await this.pc.createAnswer();
        await this.pc.setLocalDescription(answer);
        await this.options.send({ kind: "answer", data: { link: this.linkId, type: "answer", sdp: this.pc.localDescription?.sdp ?? answer.sdp ?? "" } });
      } else {
        await this.acceptCandidates(signal.data);
      }
    } catch {
      // See PresenterLink.handleSignal.
    }
  }

  protected override onConnected(): void {}

  protected override onLongDisconnect(): void {
    // Only the presenter restarts the network paths; a viewer waits for the new offer (or for the failure).
  }

  protected override onTrack(event: RTCTrackEvent): void {
    const stream = event.streams[0] ?? new MediaStream([event.track]);
    this.viewerOptions.onStream(stream);
  }
}

function iceToConnectionState(state: RTCIceConnectionState): RTCPeerConnectionState {
  switch (state) {
    case "connected":
    case "completed":
      return "connected";
    case "disconnected":
      return "disconnected";
    case "failed":
      return "failed";
    case "closed":
      return "closed";
    default:
      return "connecting";
  }
}
