/**
 * Owns everything voice needs in the browser for ONE room page: the engine, the
 * level monitor, the audio output, and a quiet "who is in voice" read for people
 * who have not joined yet. It is a plain class so React sees one stable object.
 *
 * Nothing heavy exists until someone presses Join: no microphone, no audio
 * context, no connections, no live channels. The cheap things (the monitor, which
 * makes no audio context until asked) are created up front so the panel can
 * subscribe to them; the rest is created on the first join.
 */
import type { LiveConfig } from "@/features/live-rooms/hooks/live-client";
import { FALLBACK_STUN_URLS } from "@/lib/voice/constants";
import { registerDiagnostics } from "@/lib/observability/diagnostics";
import { describeVoiceError } from "@/lib/voice/errors";

import { voiceReading } from "./diagnostics";
import { AudioOutput } from "./engine/audio-output";
import { LevelMonitor } from "./engine/levels";
import { peekVoiceParticipants, SupabaseVoiceBackend } from "./engine/supabase-backend";
import type { VoiceEngineDeps, VoiceParticipantRow, VoiceSnapshot } from "./engine/types";
import { VoiceEngine, type JoinOptions } from "./engine/voice-engine";

export type VoiceAvailability = "ok" | "no_accounts" | "unsupported";

/** Stand-ins for tests and previews. Production passes none. */
export interface VoiceControllerOverrides {
  readonly deps?: Partial<VoiceEngineDeps>;
  /** Share a level monitor with the caller (so a test or preview can read the same levels the panel draws). */
  readonly levels?: LevelMonitor;
  readonly peek?: () => Promise<VoiceParticipantRow[]>;
}

export interface VoiceControllerSnapshot {
  readonly voice: VoiceSnapshot;
  /** People in voice, read without joining. Null before the first read or when it cannot be read. */
  readonly peek: readonly VoiceParticipantRow[] | null;
  readonly availability: VoiceAvailability;
}

export const IDLE_VOICE: VoiceSnapshot = {
  phase: "idle",
  error: null,
  notice: null,
  mic: { state: "off", message: null, muted: false, deviceId: null, devices: [] },
  camera: { state: "off", message: null },
  listenOnly: false,
  participants: [],
  summary: "alone",
  relayAvailable: false,
  audioBlocked: false,
  sessionId: null,
  outputVolume: 1,
};

const SERVER_SNAPSHOT: VoiceControllerSnapshot = { voice: IDLE_VOICE, peek: null, availability: "ok" };
const PEEK_EVERY_MS = 20_000;

export class VoiceController {
  readonly levels: LevelMonitor;
  private engine: VoiceEngine | null = null;
  private output: AudioOutput | null = null;
  private stopEngineUpdates: (() => void) | null = null;
  private stopDiagnostics: (() => void) | null = null;
  private readonly listeners = new Set<() => void>();
  private snapshot: VoiceControllerSnapshot;
  private peekTimer: ReturnType<typeof setInterval> | undefined;
  private peekActive = false;
  /** The server has no voice support (migration 9 not run): stop asking, so nothing fails over and over. */
  private peekDisabled = false;
  private peekRun = 0;

  constructor(
    private readonly config: LiveConfig | null,
    private readonly roomId: string,
    private readonly userId: string,
    private readonly overrides: VoiceControllerOverrides = {},
  ) {
    this.levels = overrides.levels ?? new LevelMonitor();
    this.snapshot = { voice: IDLE_VOICE, peek: null, availability: config ? "ok" : "no_accounts" };
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  readonly getSnapshot = (): VoiceControllerSnapshot => this.snapshot;
  readonly getServerSnapshot = (): VoiceControllerSnapshot => SERVER_SNAPSHOT;

  private update(patch: Partial<VoiceControllerSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of [...this.listeners]) listener();
  }

  /** Runs once the page is showing: finds out whether this browser can do voice at all. */
  activate(): void {
    // Counts and states of this room's voice go into any error report made while it is active.
    this.stopDiagnostics?.();
    this.stopDiagnostics = registerDiagnostics("voice", () => voiceReading(this.snapshot));
    if (this.config && (typeof RTCPeerConnection === "undefined" || !navigator.mediaDevices)) {
      if (this.snapshot.availability !== "unsupported") this.update({ availability: "unsupported" });
    }
  }

  /* ------------------------------------------------------------- who is here */

  /** Read who is in voice now and every 20 seconds while visible. For the panel when you have not joined. */
  startPeeking(): void {
    if (this.peekActive || this.peekDisabled || !this.config || this.snapshot.availability !== "ok") return;
    this.peekActive = true;
    void this.peekOnce();
    this.peekTimer = setInterval(() => {
      if (!document.hidden && this.engineIdle()) void this.peekOnce();
    }, PEEK_EVERY_MS);
  }

  /** Read again right now (for when the panel is opened). Does nothing unless peeking. */
  refreshPeek(): void {
    if (this.peekActive && this.engineIdle()) void this.peekOnce();
  }

  stopPeeking(): void {
    this.peekActive = false;
    this.peekRun += 1;
    clearInterval(this.peekTimer);
    this.peekTimer = undefined;
  }

  private engineIdle(): boolean {
    return !this.engine || this.engine.getSnapshot().phase === "idle";
  }

  private async peekOnce(): Promise<void> {
    if (!this.config) return;
    const run = ++this.peekRun;
    try {
      const rows = this.overrides.peek ? await this.overrides.peek() : await peekVoiceParticipants(this.config, this.roomId);
      if (run === this.peekRun && this.peekActive) this.update({ peek: rows });
    } catch (error) {
      // Not set up yet, or offline: the panel simply does not show a count.
      if (run !== this.peekRun || !this.peekActive) return;
      if (describeVoiceError(error).kind === "not_set_up") {
        this.peekDisabled = true;
        this.stopPeeking();
      }
      this.update({ peek: null });
    }
  }

  /* ------------------------------------------------------------------ voice */

  private ensureEngine(): VoiceEngine | null {
    if (this.engine) return this.engine;
    if (!this.config) return null;
    // (A caller that supplies its own audio output, as tests do, does not need the real one.)
    const output = this.overrides.deps?.audioOutput ? null : new AudioOutput((blocked) => this.engine?.setAudioBlocked(blocked));
    this.output = output;
    const roomId = this.roomId;
    const deps: VoiceEngineDeps = {
      userId: this.userId,
      backend: new SupabaseVoiceBackend(this.config, roomId, this.userId),
      getIceServers: () => fetchIceServers(roomId),
      createPeerConnection: (rtcConfig) => new RTCPeerConnection(rtcConfig),
      getUserMedia: async (constraints) => {
        if (!window.isSecureContext) throw { name: "InsecureContext" };
        if (!navigator.mediaDevices?.getUserMedia) throw new TypeError("no getUserMedia");
        return navigator.mediaDevices.getUserMedia(constraints);
      },
      enumerateDevices: async () => (navigator.mediaDevices ? navigator.mediaDevices.enumerateDevices() : []),
      audioOutput: output ?? undefined,
      levels: this.levels,
      onDeviceChange: (listener) => {
        navigator.mediaDevices?.addEventListener("devicechange", listener);
        return () => navigator.mediaDevices?.removeEventListener("devicechange", listener);
      },
      onOnline: (listener) => {
        window.addEventListener("online", listener);
        return () => window.removeEventListener("online", listener);
      },
      onPageHide: (listener) => {
        window.addEventListener("pagehide", listener);
        return () => window.removeEventListener("pagehide", listener);
      },
      ...this.overrides.deps,
    };
    const engine = new VoiceEngine(deps);
    this.engine = engine;
    this.stopEngineUpdates = engine.subscribe(() => this.update({ voice: engine.getSnapshot() }));
    return engine;
  }

  /**
   * Join voice. Call it straight from the click: the audio context must be made, and the
   * microphone asked for, while the browser still counts the click.
   */
  async join(options: JoinOptions = {}): Promise<boolean> {
    if (this.snapshot.availability !== "ok") return false;
    this.levels.prepare(); // inside the click, before any waiting
    const engine = this.ensureEngine();
    if (!engine) return false;
    this.stopPeeking();
    const joined = await engine.join(options);
    return joined;
  }

  async leave(): Promise<void> {
    await this.engine?.leave();
  }
  setMuted(muted: boolean): void {
    void this.engine?.setMuted(muted);
  }
  /** My camera in the call, on or off. */
  setCamera(on: boolean): void {
    void this.engine?.setCamera(on);
  }
  selectDevice(deviceId: string): void {
    void this.engine?.selectDevice(deviceId);
  }
  enableMic(deviceId: string | null = null): void {
    this.levels.prepare();
    void this.engine?.enableMic(deviceId);
  }
  retryPeer(userId: string): void {
    this.engine?.retryPeer(userId);
  }
  setPersonMuted(userId: string, muted: boolean): void {
    this.engine?.setPersonMuted(userId, muted);
  }
  setOutputVolume(volume: number): void {
    this.engine?.setOutputVolume(volume);
  }
  /** A tap on "Tap to hear": start any audio the browser held back. */
  resumeAudio(): void {
    this.levels.prepare();
    this.output?.resumeAll();
  }
  dismissNotice(): void {
    this.engine?.dismissNotice();
  }
  dismissError(): void {
    this.engine?.dismissError();
  }

  /** The page (or the panel) is going away: leave voice, stop the microphone, drop everything. */
  dispose(): void {
    this.stopDiagnostics?.();
    this.stopDiagnostics = null;
    this.stopPeeking();
    this.stopEngineUpdates?.();
    this.stopEngineUpdates = null;
    this.engine?.dispose();
    this.engine = null;
    this.output?.dispose();
    this.output = null;
    this.levels.dispose();
    if (this.snapshot.voice !== IDLE_VOICE) this.update({ voice: IDLE_VOICE });
  }
}

/**
 * The ICE servers for this room from the server (members only). If the route cannot
 * be reached, public STUN is used and NO relay is claimed, so the panel never says a
 * relay exists when it does not.
 */
export async function fetchIceServers(roomId: string): Promise<{ iceServers: RTCIceServer[]; relayAvailable: boolean }> {
  try {
    const response = await fetch(`/api/v1/voice/ice?roomId=${encodeURIComponent(roomId)}`, { cache: "no-store" });
    const body = (await response.json()) as { ok: true; data: { iceServers: RTCIceServer[]; relayAvailable: boolean } } | { ok: false };
    if (body.ok && Array.isArray(body.data.iceServers) && body.data.iceServers.length > 0) {
      return { iceServers: body.data.iceServers, relayAvailable: body.data.relayAvailable === true };
    }
  } catch {
    // fall through to the public default
  }
  return { iceServers: [{ urls: [...FALLBACK_STUN_URLS] }], relayAvailable: false };
}
