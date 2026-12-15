/**
 * Owns everything screen sharing needs in the browser for ONE room session: the
 * engine, and a snapshot the room page and the shell can read. It is a plain class
 * so React sees one stable object (see src/features/room-session).
 *
 * Unlike voice, it starts listening as soon as the room session starts: the page
 * has to know when somebody begins sharing. Listening costs two quiet live
 * channels and one small read. Nothing is captured, and no connection to anyone is
 * made, until a person presses Share or Watch.
 */
import { fetchIceServers } from "@/features/voice/voice-controller";
import type { LiveConfig } from "@/features/live-rooms/hooks/live-client";
import { registerDiagnostics } from "@/lib/observability/diagnostics";
import { captureSupport } from "@/lib/screen/capture-errors";

import { screenReading } from "./diagnostics";
import { ScreenEngine } from "./engine/screen-engine";
import { SupabaseScreenBackend } from "./engine/supabase-backend";
import type { ScreenEngineDeps, ScreenSnapshot } from "./engine/types";

export type ScreenAvailability = "ok" | "no_accounts" | "unsupported";

/** Stand-ins for tests and previews. Production passes none. */
export interface ScreenControllerOverrides {
  readonly deps?: Partial<ScreenEngineDeps>;
}

export interface ScreenControllerSnapshot {
  readonly screen: ScreenSnapshot;
  readonly availability: ScreenAvailability;
}

const NO_CAPTURE = captureSupport({});

export const IDLE_SCREEN: ScreenSnapshot = {
  ready: false,
  notSetUp: false,
  capture: NO_CAPTURE,
  share: null,
  presenter: { phase: "idle", surface: "unknown", viewers: [] },
  viewer: { phase: "idle", wanted: false, attempts: 0, stream: null, endedUserId: null },
  problem: null,
  notice: null,
  relayAvailable: false,
};

const SERVER_SNAPSHOT: ScreenControllerSnapshot = { screen: IDLE_SCREEN, availability: "ok" };

/** Whether this browser can take part at all (watching needs peer connections; sharing is checked separately). */
export function supportedBrowser(): boolean {
  return typeof window !== "undefined" && typeof RTCPeerConnection !== "undefined";
}

export class ScreenController {
  private engine: ScreenEngine | null = null;
  private stopEngineUpdates: (() => void) | null = null;
  private stopDiagnostics: (() => void) | null = null;
  private readonly listeners = new Set<() => void>();
  private snapshot: ScreenControllerSnapshot;
  private activated = false;

  constructor(
    private readonly config: LiveConfig | null,
    private readonly roomId: string,
    private readonly userId: string,
    private readonly overrides: ScreenControllerOverrides = {},
  ) {
    this.snapshot = { screen: IDLE_SCREEN, availability: config ? "ok" : "no_accounts" };
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  readonly getSnapshot = (): ScreenControllerSnapshot => this.snapshot;
  readonly getServerSnapshot = (): ScreenControllerSnapshot => SERVER_SNAPSHOT;

  private update(patch: Partial<ScreenControllerSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of [...this.listeners]) listener();
  }

  /**
   * Starts listening for shares. Called when the room session starts. It can be called again
   * after dispose(): React runs effects twice in development (start, stop, start), and the
   * controller must come back to life the second time.
   */
  activate(): void {
    if (this.activated) return;
    this.activated = true;
    // Counts and states of screen sharing go into any error report made while it is active.
    this.stopDiagnostics = registerDiagnostics("screen", () => screenReading(this.snapshot));
    if (this.snapshot.availability !== "ok") return;
    if (!supportedBrowser()) {
      this.update({ availability: "unsupported" });
      return;
    }
    const engine = this.ensureEngine();
    if (engine) void engine.activate();
  }

  private ensureEngine(): ScreenEngine | null {
    if (this.engine) return this.engine;
    if (!this.config) return null;
    const roomId = this.roomId;
    const deps: ScreenEngineDeps = {
      userId: this.userId,
      backend: new SupabaseScreenBackend(this.config, roomId, this.userId),
      getIceServers: () => fetchIceServers(roomId),
      createPeerConnection: (rtcConfig) => new RTCPeerConnection(rtcConfig),
      getDisplayMedia: (options) => navigator.mediaDevices.getDisplayMedia(options),
      capture: captureSupport({ mediaDevices: typeof navigator === "undefined" ? null : navigator.mediaDevices, isSecureContext: window.isSecureContext }),
      secureContext: window.isSecureContext,
      onOnline: (listener) => {
        window.addEventListener("online", listener);
        return () => window.removeEventListener("online", listener);
      },
      onPageHide: (listener) => {
        window.addEventListener("pagehide", listener);
        return () => window.removeEventListener("pagehide", listener);
      },
      onVisible: (listener) => {
        const onChange = () => {
          if (document.visibilityState === "visible") listener();
        };
        document.addEventListener("visibilitychange", onChange);
        return () => document.removeEventListener("visibilitychange", onChange);
      },
      ...this.overrides.deps,
    };
    const engine = new ScreenEngine(deps);
    this.engine = engine;
    this.update({ screen: engine.getSnapshot() });
    this.stopEngineUpdates = engine.subscribe(() => this.update({ screen: engine.getSnapshot() }));
    return engine;
  }

  /**
   * Share the screen. Call it straight from the click: the browser's picker only opens
   * while it still counts the click.
   */
  startSharing(): Promise<void> {
    const engine = this.engine;
    if (!engine || this.snapshot.availability !== "ok") return Promise.resolve();
    return engine.startSharing();
  }
  stopSharing(): Promise<void> {
    return this.engine?.stopSharing("manual") ?? Promise.resolve();
  }
  /** A host or moderator ends whoever is presenting. */
  endSharing(): Promise<void> {
    return this.engine?.endSharing() ?? Promise.resolve();
  }
  watch(): void {
    this.engine?.watch();
  }
  unwatch(): void {
    this.engine?.unwatch();
  }
  retryWatching(): void {
    this.engine?.retryWatching();
  }
  setPageVisible(visible: boolean): void {
    this.engine?.setPageVisible(visible);
  }
  /** "Check again": the server may have gained screen sharing since this page opened. */
  recheck(): Promise<void> {
    return this.engine?.recheck() ?? Promise.resolve();
  }
  dismissProblem(): void {
    this.engine?.dismissProblem();
  }
  dismissNotice(): void {
    this.engine?.dismissNotice();
  }

  /**
   * The room session is going away: stop sharing, stop watching, close the channels. Listeners stay
   * (the page keeps reading it), and a later activate() starts a fresh engine.
   */
  dispose(): void {
    this.stopDiagnostics?.();
    this.stopDiagnostics = null;
    this.stopEngineUpdates?.();
    this.stopEngineUpdates = null;
    this.engine?.dispose();
    this.engine = null;
    this.activated = false;
    if (this.snapshot.screen !== IDLE_SCREEN) this.update({ screen: IDLE_SCREEN });
  }
}
