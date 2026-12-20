/**
 * The seams of the voice engine. The engine itself knows nothing about Supabase,
 * React or the page: it talks to these small interfaces, so it can be tested with
 * fakes, and so a different transport (an SFU) could replace the mesh later
 * without touching the session list, the signaling rules, the panel or the visuals.
 */
import type { PeerStatus, VoiceConnectionSummary } from "@/lib/voice/mesh-plan";
import type { MicMessage, MicProblem } from "@/lib/voice/mic-errors";
import type { IncomingSignal, OutgoingSignal } from "@/lib/voice/signals";

export interface VoiceParticipantRow {
  readonly userId: string;
  readonly sessionId: string;
  readonly muted: boolean;
  readonly listenOnly: boolean;
  readonly joinedAt: string;
}

export interface VoiceBackendHandlers {
  /** A validated signal addressed to this person (the database stamped the sender). */
  onSignal(signal: IncomingSignal): void;
  /** Someone joined, left, muted or was dropped: re-read the list. */
  onParticipantsChanged(): void;
  /** The live channel dropped and came back: anything may have been missed. */
  onReconnected(): void;
}

/** Who is in voice, and how signals travel. The Supabase version is supabase-backend.ts. */
export interface VoiceBackend {
  /** Opens the live channels; resolves once both are subscribed, rejects if they cannot be. */
  connect(handlers: VoiceBackendHandlers): Promise<void>;
  join(sessionId: string, state: { muted: boolean; listenOnly: boolean }): Promise<void>;
  leave(sessionId: string): Promise<void>;
  /** True while this session is the current one; false means: leave voice. */
  heartbeat(sessionId: string): Promise<boolean>;
  updateState(sessionId: string, state: { muted: boolean; listenOnly: boolean }): Promise<boolean>;
  list(): Promise<VoiceParticipantRow[]>;
  sendSignal(toUserId: string, signal: OutgoingSignal): Promise<void>;
  /** Best effort while the page is closing: end the session without waiting. */
  leaveOnUnload(sessionId: string): void;
  close(): void;
}

/** Plays a remote person's audio. The real one uses hidden <audio> elements. */
export interface AudioOutputPort {
  attach(userId: string, stream: MediaStream): void;
  detach(userId: string): void;
  /** Local-only mute of one person ("I don't want to hear Sam"). */
  setPersonMuted(userId: string, muted: boolean): void;
  /** 0 to 1 for everyone. */
  setVolume(volume: number): void;
  dispose(): void;
}

/** Measures real audio levels. The real one is levels.ts (Web Audio). */
export interface LevelPort {
  watch(userId: string, stream: MediaStream): void;
  unwatch(userId: string): void;
  dispose(): void;
}

export type MicState =
  /** No microphone in use (not joined, or listening only). */
  | "off"
  | "requesting"
  | "on"
  | MicProblem;

export interface MicInfo {
  readonly state: MicState;
  /** Plain words for a problem state. */
  readonly message: MicMessage | null;
  readonly muted: boolean;
  readonly deviceId: string | null;
  readonly devices: readonly { readonly id: string; readonly label: string }[];
}

export type VoicePhase = "idle" | "joining" | "active" | "leaving";

export interface VoiceParticipantView {
  readonly userId: string;
  readonly sessionId: string;
  readonly isMe: boolean;
  readonly muted: boolean;
  readonly listenOnly: boolean;
  /** How my connection to them is. Always "connected" for me. */
  readonly link: PeerStatus;
  /** I switched them off for myself. */
  readonly mutedByMe: boolean;
  /** Connection tries used so far (0 when healthy). */
  readonly attempts: number;
  /** Their camera picture, while their camera is on (mine for me). Null otherwise. */
  readonly video: MediaStream | null;
}

export type CameraState = "off" | "starting" | "on";

export interface CameraInfo {
  readonly state: CameraState;
  /** Plain words when the camera could not be used. */
  readonly message: { readonly title: string; readonly hint: string } | null;
}

export interface VoiceError {
  readonly kind: "not_set_up" | "full" | "closed" | "not_member" | "not_signed_in" | "rate_limited" | "network" | "mic" | "channel" | "other";
  readonly message: string;
}

export interface VoiceSnapshot {
  readonly phase: VoicePhase;
  readonly error: VoiceError | null;
  /** Something that ended voice or changed it without being an error (shown once). */
  readonly notice: string | null;
  readonly mic: MicInfo;
  readonly camera: CameraInfo;
  readonly listenOnly: boolean;
  readonly participants: readonly VoiceParticipantView[];
  readonly summary: VoiceConnectionSummary;
  /** A TURN relay is configured, so strict networks can still connect. */
  readonly relayAvailable: boolean;
  /** The browser blocked playing someone's audio until the page is touched. */
  readonly audioBlocked: boolean;
  readonly sessionId: string | null;
  readonly outputVolume: number;
}

export interface VoiceEngineDeps {
  readonly userId: string;
  readonly backend: VoiceBackend;
  /** The ICE servers to use. Must resolve: the caller falls back to public STUN itself and claims no relay. */
  readonly getIceServers: () => Promise<{ iceServers: RTCIceServer[]; relayAvailable: boolean }>;
  readonly createPeerConnection: (config: RTCConfiguration) => RTCPeerConnection;
  readonly getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  readonly enumerateDevices: () => Promise<MediaDeviceInfo[]>;
  readonly audioOutput?: AudioOutputPort;
  readonly levels?: LevelPort;
  readonly newId?: () => string;
  /** Subscribe to "the device list changed"; returns an unsubscribe. */
  readonly onDeviceChange?: (listener: () => void) => () => void;
  /** Subscribe to "the network came back"; returns an unsubscribe. */
  readonly onOnline?: (listener: () => void) => () => void;
  /** Subscribe to "the page is closing"; returns an unsubscribe. */
  readonly onPageHide?: (listener: () => void) => () => void;
}

export type { IncomingSignal, OutgoingSignal, PeerStatus };
