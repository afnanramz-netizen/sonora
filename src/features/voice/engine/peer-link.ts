/**
 * One connection to one other person (one edge of the mesh): their voice, and
 * their camera when it is on. The video slot is opened with the voice and stays
 * empty until a camera is put in it, so turning a camera on or off never needs a
 * new round of signaling. A tiny data channel on the same connection says whether
 * the camera is on, so the other side knows when to show a picture.
 *
 * The person with the smaller user id is the OFFERER and the only one who ever
 * sends an offer; the other only answers (see isOfferer). Each connection attempt
 * has a link id so a late message from an older attempt can never confuse a newer
 * one. The class reports honest states: it says "connected" only when the browser
 * says the connection is, and "failed" when it is not going to work.
 */
import { CANDIDATE_BATCH_MS, CONNECT_TIMEOUT_MS, ICE_RESTART_AFTER_MS, MAX_CANDIDATES_PER_SIGNAL, OPUS_MAX_BITRATE_BPS } from "@/lib/voice/constants";
import { videoBitrateFor, videoCodecsToOffer } from "@/lib/voice/video";
import type { PeerStatus, VoicePeer } from "@/lib/voice/mesh-plan";
import { newLinkId, type IncomingSignal, type OutgoingSignal } from "@/lib/voice/signals";

export interface PeerLinkOptions {
  readonly them: VoicePeer;
  readonly offerer: boolean;
  /** Fixed for an answerer (taken from the offer); made fresh for an offerer. */
  readonly linkId?: string;
  readonly createPeerConnection: (config: RTCConfiguration) => RTCPeerConnection;
  readonly rtcConfig: RTCConfiguration;
  readonly localTrack: MediaStreamTrack | null;
  /** My camera, when it is on. */
  readonly localVideo?: MediaStreamTrack | null;
  /** How many others I am connected to (the more there are, the less picture each gets). */
  readonly peerCount?: () => number;
  /** Their camera picture arrived (it may be empty until they switch the camera on). */
  readonly onVideo?: (track: MediaStreamTrack) => void;
  /** They switched their camera on or off. */
  readonly onPeerCamera?: (on: boolean) => void;
  /** Sends one signaling message to this person. May reject. */
  readonly send: (signal: OutgoingSignal) => Promise<void>;
  readonly onStatus: (status: PeerStatus) => void;
  readonly onStream: (stream: MediaStream) => void;
}

type CandidateData = Extract<OutgoingSignal, { kind: "candidates" }>["data"][number];

export class PeerLink {
  readonly linkId: string;
  readonly them: VoicePeer;
  readonly offerer: boolean;
  private readonly options: PeerLinkOptions;
  private pc: RTCPeerConnection | null;
  private sender: RTCRtpSender | null = null;
  private videoSender: RTCRtpSender | null = null;
  private video: MediaStreamTrack | null;
  private channel: RTCDataChannel | null = null;
  private status: PeerStatus = "connecting";
  private closed = false;
  private pendingRemoteCandidates: RTCIceCandidateInit[] = [];
  private outgoingCandidates: CandidateData[] = [];
  private candidateTimer: ReturnType<typeof setTimeout> | undefined;
  private connectTimer: ReturnType<typeof setTimeout> | undefined;
  private restartTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: PeerLinkOptions) {
    this.options = options;
    this.them = options.them;
    this.offerer = options.offerer;
    this.linkId = options.linkId ?? newLinkId();
    this.video = options.localVideo ?? null;
    this.pc = options.createPeerConnection(options.rtcConfig);
    this.wire(this.pc);
    this.openChannel(this.pc);
    this.connectTimer = setTimeout(() => this.fail(), CONNECT_TIMEOUT_MS);
  }

  getStatus(): PeerStatus {
    return this.status;
  }

  /** The offerer begins the conversation; the answerer waits for the offer. */
  async start(): Promise<void> {
    if (!this.offerer || this.closed || !this.pc) return;
    // One audio slot that both sends and receives. The microphone is put in with
    // replaceTrack, so a person who joined without one can add it later without
    // renegotiating anything.
    const transceiver = this.pc.addTransceiver("audio", { direction: "sendrecv" });
    this.sender = transceiver.sender;
    await this.sender.replaceTrack(this.options.localTrack);
    // And one video slot, for a camera. Fewer codecs keep the offer small enough to send.
    const camera = this.pc.addTransceiver("video", { direction: "sendrecv" });
    const codecs = videoCodecsToOffer();
    if (codecs && camera.setCodecPreferences) camera.setCodecPreferences(codecs);
    this.videoSender = camera.sender;
    if (this.video) await this.videoSender.replaceTrack(this.video);
    await this.negotiate(false);
  }

  /** Offerer only: a new offer on the same connection with fresh network candidates. */
  async restartIce(): Promise<void> {
    if (!this.offerer || this.closed || !this.pc) return;
    this.pc.restartIce?.();
    await this.negotiate(true);
  }

  async handleSignal(signal: IncomingSignal): Promise<void> {
    if (this.closed || !this.pc) return;
    if (signal.data && !Array.isArray(signal.data) && signal.data.link !== this.linkId) return; // an older attempt
    try {
      if (signal.kind === "offer" && !this.offerer) {
        await this.pc.setRemoteDescription({ type: "offer", sdp: signal.data.sdp });
        this.adoptReceiver();
        await this.flushRemoteCandidates();
        const answer = await this.pc.createAnswer();
        await this.pc.setLocalDescription(answer);
        await this.options.send({ kind: "answer", data: { link: this.linkId, type: "answer", sdp: this.pc.localDescription?.sdp ?? answer.sdp ?? "" } });
      } else if (signal.kind === "answer" && this.offerer) {
        await this.pc.setRemoteDescription({ type: "answer", sdp: signal.data.sdp });
        await this.flushRemoteCandidates();
      } else if (signal.kind === "candidates") {
        for (const item of signal.data) {
          if (item.link !== this.linkId) continue;
          const candidate: RTCIceCandidateInit = { candidate: item.candidate, sdpMid: item.sdpMid ?? null, sdpMLineIndex: item.sdpMLineIndex ?? null, usernameFragment: item.usernameFragment ?? undefined };
          if (this.pc.remoteDescription) await this.addCandidate(candidate);
          else this.pendingRemoteCandidates.push(candidate);
        }
      }
    } catch {
      // A bad or out-of-order message must not break the connection that exists.
      // If the connection really is broken, the browser will say so and we will fail honestly.
    }
  }

  /** Swap (or remove) the microphone track on this connection. */
  async setLocalTrack(track: MediaStreamTrack | null): Promise<void> {
    if (this.sender && !this.closed) {
      try {
        await this.sender.replaceTrack(track);
      } catch {
        // the sender may be closing
      }
    }
  }

  /** Put my camera into this connection, or take it out (null), and tell them. */
  async setLocalVideo(track: MediaStreamTrack | null): Promise<void> {
    this.video = track;
    if (this.videoSender && !this.closed) {
      try {
        await this.videoSender.replaceTrack(track);
        await this.capVideo();
      } catch {
        // the sender may be closing
      }
    }
    this.sayCamera();
  }

  /** Ends the connection. `notify` tells the other side (best effort). */
  close(reason: "leaving" | "failed" | "rebuild" = "leaving", notify = true): void {
    if (this.closed) return;
    this.closed = true;
    this.clearTimers();
    if (notify) void this.options.send({ kind: "hangup", data: { link: this.linkId, reason } }).catch(() => {});
    const pc = this.pc;
    this.pc = null;
    this.sender = null;
    this.videoSender = null;
    this.channel = null;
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
      if (this.closed) return;
      if (event.track?.kind === "video") {
        this.options.onVideo?.(event.track);
        return;
      }
      const stream = event.streams[0] ?? new MediaStream([event.track]);
      this.options.onStream(stream);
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
      void this.capBitrate();
      void this.capVideo();
      this.sayCamera();
    } else if (state === "disconnected") {
      this.setStatus("reconnecting");
      // Often a blip. If it lasts, the offerer asks for fresh network paths.
      clearTimeout(this.restartTimer);
      if (this.offerer) this.restartTimer = setTimeout(() => void this.restartIce(), ICE_RESTART_AFTER_MS);
    } else if (state === "failed") {
      this.fail();
    }
  }

  private fail(): void {
    if (this.closed) return;
    clearTimeout(this.connectTimer);
    clearTimeout(this.restartTimer);
    this.setStatus("failed");
  }

  private setStatus(status: PeerStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.options.onStatus(status);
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

  /** The channel both sides open with the same number, so it needs no signaling of its own. */
  private openChannel(pc: RTCPeerConnection): void {
    try {
      const channel = pc.createDataChannel?.("camera", { negotiated: true, id: 0 });
      if (!channel) return;
      channel.onopen = () => this.sayCamera();
      channel.onmessage = (event: MessageEvent) => {
        if (this.closed) return;
        if (event.data === "camera:on") this.options.onPeerCamera?.(true);
        else if (event.data === "camera:off") this.options.onPeerCamera?.(false);
      };
      this.channel = channel;
    } catch {
      // Without the channel voice works as before; only the camera notice is missing.
    }
  }

  private sayCamera(): void {
    if (this.closed || this.channel?.readyState !== "open") return;
    try {
      this.channel.send(this.video ? "camera:on" : "camera:off");
    } catch {
      // the channel may be closing
    }
  }

  /** The answerer's slots appear when the offer is applied; use them for sending too. */
  private adoptReceiver(): void {
    const pc = this.pc;
    if (!pc) return;
    if (!this.videoSender) {
      const camera = pc.getTransceivers().find((t) => t.receiver.track?.kind === "video");
      if (camera) {
        camera.direction = "sendrecv";
        this.videoSender = camera.sender;
        if (this.video) void this.videoSender.replaceTrack(this.video).catch(() => {});
      }
    }
    if (this.sender) return;
    const transceiver = pc.getTransceivers().find((t) => t.receiver.track?.kind === "audio");
    if (!transceiver) return;
    transceiver.direction = "sendrecv";
    this.sender = transceiver.sender;
    void this.sender.replaceTrack(this.options.localTrack).catch(() => {});
  }

  private async addCandidate(candidate: RTCIceCandidateInit): Promise<void> {
    try {
      await this.pc?.addIceCandidate(candidate);
    } catch {
      // a candidate that does not fit this connection is simply skipped
    }
  }

  private async flushRemoteCandidates(): Promise<void> {
    const queued = this.pendingRemoteCandidates;
    this.pendingRemoteCandidates = [];
    for (const candidate of queued) await this.addCandidate(candidate);
  }

  private flushCandidates(): void {
    this.candidateTimer = undefined;
    if (this.closed) return;
    const batch = this.outgoingCandidates.splice(0, this.outgoingCandidates.length);
    for (let index = 0; index < batch.length; index += MAX_CANDIDATES_PER_SIGNAL) {
      void this.options.send({ kind: "candidates", data: batch.slice(index, index + MAX_CANDIDATES_PER_SIGNAL) }).catch(() => {});
    }
  }

  private async capBitrate(): Promise<void> {
    const sender = this.sender;
    if (!sender?.getParameters) return;
    try {
      const params = sender.getParameters();
      if (!params.encodings || params.encodings.length === 0) params.encodings = [{}];
      if (params.encodings[0]!.maxBitrate === OPUS_MAX_BITRATE_BPS) return;
      params.encodings[0]!.maxBitrate = OPUS_MAX_BITRATE_BPS;
      await sender.setParameters(params);
    } catch {
      // not every browser lets the bitrate be capped; voice still works
    }
  }

  /** A camera picture is kept small: every extra person is one more copy to send. */
  private async capVideo(): Promise<void> {
    const sender = this.videoSender;
    if (!sender?.getParameters || !this.video) return;
    try {
      const params = sender.getParameters();
      if (!params.encodings || params.encodings.length === 0) params.encodings = [{}];
      params.encodings[0]!.maxBitrate = videoBitrateFor(this.options.peerCount?.() ?? 1);
      await sender.setParameters(params);
    } catch {
      // not every browser lets the bitrate be capped; video still works
    }
  }

  private clearTimers(): void {
    clearTimeout(this.candidateTimer);
    clearTimeout(this.connectTimer);
    clearTimeout(this.restartTimer);
    this.candidateTimer = undefined;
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
