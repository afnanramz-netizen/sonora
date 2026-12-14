/**
 * The seams of the screen-sharing engine. The engine itself knows nothing about
 * Supabase, React or the page: it talks to these small interfaces, so it can be
 * tested with fakes, and so a different transport (a media server, an SFU) could
 * replace the presenter-to-each-viewer connections later without touching the
 * share list, the signalling rules, the panel or the visuals.
 */
import type { CaptureSupport } from "@/lib/screen/capture-errors";
import type { IncomingScreenSignal, OutgoingScreenSignal } from "@/lib/screen/signals";
import type { ShareSurface } from "@/lib/screen/surface";
import type { PeerStatus } from "@/lib/voice/mesh-plan";

export interface ScreenShareRow {
  readonly userId: string;
  readonly sessionId: string;
  readonly surface: ShareSurface;
  readonly startedAt: string;
}

export interface ScreenBackendHandlers {
  /** A validated signal addressed to this person (the database stamped the sender). */
  onSignal(signal: IncomingScreenSignal): void;
  /** Someone started or stopped presenting: re-read who is. */
  onShareChanged(): void;
  /** The live channel dropped and came back: anything may have been missed. */
  onReconnected(): void;
}

/** Who is presenting, and how signals travel. The Supabase version is supabase-backend.ts. */
export interface ScreenBackend {
  /** Opens the live channels; resolves once both are subscribed, rejects if they cannot be. */
  connect(handlers: ScreenBackendHandlers): Promise<void>;
  /** Who is presenting, or null. */
  get(): Promise<ScreenShareRow | null>;
  start(sessionId: string, surface: ShareSurface): Promise<void>;
  stop(sessionId: string): Promise<void>;
  /** True while this session is still the presenter; false means: stop sharing. */
  heartbeat(sessionId: string): Promise<boolean>;
  /** A host or moderator ends whoever is presenting. */
  endShare(): Promise<boolean>;
  sendSignal(toUserId: string, signal: OutgoingScreenSignal): Promise<void>;
  /** Best effort while the page is closing: end the share without waiting. */
  stopOnUnload(sessionId: string): void;
  close(): void;
}

export interface ScreenEngineDeps {
  readonly userId: string;
  readonly backend: ScreenBackend;
  /** The ICE servers to use. Must resolve: the caller falls back to public STUN itself. */
  readonly getIceServers: () => Promise<{ iceServers: RTCIceServer[]; relayAvailable: boolean }>;
  readonly createPeerConnection: (config: RTCConfiguration) => RTCPeerConnection;
  /** The browser's own screen picker. */
  readonly getDisplayMedia: (options: DisplayMediaStreamOptions) => Promise<MediaStream>;
  /** Whether this browser can share at all (phones cannot; they can still watch). */
  readonly capture: CaptureSupport;
  readonly secureContext?: boolean;
  readonly newId?: () => string;
  /** Subscribe to "the network came back"; returns an unsubscribe. */
  readonly onOnline?: (listener: () => void) => () => void;
  /** Subscribe to "the page is closing"; returns an unsubscribe. */
  readonly onPageHide?: (listener: () => void) => () => void;
  /** Subscribe to "the tab came back into view"; returns an unsubscribe. */
  readonly onVisible?: (listener: () => void) => () => void;
  /** The clock, for tests. */
  readonly now?: () => number;
}

/** Something to tell the person, in words. */
export interface ScreenProblem {
  readonly kind: string;
  readonly title: string;
  readonly hint: string | null;
}

export type PresenterPhase = "idle" | "starting" | "sharing";

export interface PresenterViewerView {
  readonly userId: string;
  readonly status: PeerStatus;
}

export type ViewerPhase =
  /** Not watching (or the page is not showing). */
  | "idle"
  /** Asked to watch and the connection is being made. */
  | "connecting"
  | "connected"
  /** The picture dropped and is being re-established. */
  | "reconnecting"
  /** Could not be made after every try. */
  | "failed"
  /** The presenter stopped. */
  | "ended";

export interface ScreenShareView extends ScreenShareRow {
  readonly isMe: boolean;
}

export interface ScreenSnapshot {
  /** The live channels are open and the first read is done. */
  readonly ready: boolean;
  /** The database part is missing on this server (migration 10 not run). */
  readonly notSetUp: boolean;
  readonly capture: CaptureSupport;
  /** Who is presenting right now, if anyone. */
  readonly share: ScreenShareView | null;
  readonly presenter: {
    readonly phase: PresenterPhase;
    readonly surface: ShareSurface;
    readonly viewers: readonly PresenterViewerView[];
  };
  readonly viewer: {
    readonly phase: ViewerPhase;
    /** The person pressed Watch (and has not stopped). */
    readonly wanted: boolean;
    readonly attempts: number;
    readonly stream: MediaStream | null;
    /** Who was presenting when it ended, so the screen can say "Sam stopped sharing". */
    readonly endedUserId: string | null;
  };
  /** The last thing that went wrong, until dismissed. */
  readonly problem: ScreenProblem | null;
  /** Something that happened without being an error (shown once). */
  readonly notice: string | null;
  /** A TURN relay is configured, so strict networks can still connect. */
  readonly relayAvailable: boolean;
}

export type { IncomingScreenSignal, OutgoingScreenSignal, PeerStatus, ShareSurface };
