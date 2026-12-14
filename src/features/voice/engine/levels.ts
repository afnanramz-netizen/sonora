/**
 * Real audio levels, from the Web Audio API. One shared AudioContext with one
 * AnalyserNode per stream (your microphone and each remote person). A single timer
 * reads them about 30 times a second and turns the samples into a level and a
 * "speaking" flag (src/lib/voice/speaking.ts). Nothing is random or scripted.
 *
 * The analysers are never connected to the speakers, so there is no echo of your
 * own voice and no double playback: remote audio is played by the <audio> elements
 * in audio-output.ts. Visuals read levels straight from here every frame without
 * going through React; React is told only when someone starts or stops speaking.
 */
import { LEVEL_SAMPLES_PER_SECOND } from "@/lib/voice/constants";
import { ActiveSpeakerTracker, SpeakingDetector, levelFromRms, rmsOfBytes, smoothLevel, type LevelReading } from "@/lib/voice/speaking";

import type { LevelPort } from "./types";

interface Entry {
  source: MediaStreamAudioSourceNode;
  analyser: AnalyserNode;
  samples: Uint8Array<ArrayBuffer>;
  detector: SpeakingDetector;
  level: number;
  rms: number;
  speaking: boolean;
}

export interface SpeakingSnapshot {
  /** Everyone speaking right now (sorted by id). */
  readonly speaking: readonly string[];
  /** The one person to feature, or null. */
  readonly active: string | null;
}

const EMPTY: SpeakingSnapshot = { speaking: [], active: null };
const FFT_SIZE = 512;

type ContextFactory = () => AudioContext;

export class LevelMonitor implements LevelPort {
  private context: AudioContext | null = null;
  private readonly entries = new Map<string, Entry>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private readonly listeners = new Set<() => void>();
  private snapshot: SpeakingSnapshot = EMPTY;
  private readonly tracker = new ActiveSpeakerTracker();
  private gestureCleanup: (() => void) | null = null;

  constructor(private readonly createContext: ContextFactory = defaultContext) {}

  /**
   * Creates the audio context now. Call it inside the click that joins voice:
   * Safari only lets a page start audio from a click, and creating it late leaves it silent.
   */
  prepare(): void {
    if (this.context) {
      void this.context.resume?.();
      return;
    }
    try {
      this.context = this.createContext();
    } catch {
      this.context = null; // no Web Audio: voice still works, only the level visuals do not
      return;
    }
    void this.context.resume?.();
    this.resumeOnGesture();
  }

  watch(userId: string, stream: MediaStream): void {
    this.prepare();
    const context = this.context;
    if (!context) return;
    this.unwatch(userId);
    if (stream.getAudioTracks().length === 0) return;
    try {
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = FFT_SIZE;
      analyser.smoothingTimeConstant = 0.3;
      source.connect(analyser); // deliberately NOT connected to the destination
      this.entries.set(userId, {
        source,
        analyser,
        samples: new Uint8Array(new ArrayBuffer(analyser.fftSize)),
        detector: new SpeakingDetector(),
        level: 0,
        rms: 0,
        speaking: false,
      });
      this.start();
    } catch {
      // A stream that cannot be analysed simply shows no level.
    }
  }

  unwatch(userId: string): void {
    const entry = this.entries.get(userId);
    if (!entry) return;
    try {
      entry.source.disconnect();
      entry.analyser.disconnect();
    } catch {
      // already disconnected
    }
    this.entries.delete(userId);
    if (this.entries.size === 0) {
      this.stop();
      this.tracker.reset(); // nobody left to feature
    }
    this.publish();
  }

  /** The latest level (0 to 1) and speaking flag for someone. */
  read(userId: string): LevelReading & { readonly rms: number } {
    const entry = this.entries.get(userId);
    return entry ? { level: entry.level, speaking: entry.speaking, rms: entry.rms } : { level: 0, speaking: false, rms: 0 };
  }

  /** Copies the latest waveform (bytes, 128 = silence) into `out`. Returns false when there is none. */
  getWaveform(userId: string, out: Uint8Array<ArrayBuffer>): boolean {
    const entry = this.entries.get(userId);
    if (!entry) return false;
    entry.analyser.getByteTimeDomainData(out.length === entry.samples.length ? out : entry.samples);
    return true;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Stable between changes, so React re-renders only when someone starts or stops speaking. */
  readonly getSpeakingSnapshot = (): SpeakingSnapshot => this.snapshot;

  dispose(): void {
    this.stop();
    for (const userId of [...this.entries.keys()]) this.unwatch(userId);
    this.gestureCleanup?.();
    this.gestureCleanup = null;
    const context = this.context;
    this.context = null;
    this.listeners.clear();
    this.snapshot = EMPTY;
    void context?.close?.().catch(() => {});
  }

  /* ------------------------------------------------------------------ private */

  private start(): void {
    if (this.timer !== undefined) return;
    this.timer = setInterval(() => this.tick(), Math.round(1000 / LEVEL_SAMPLES_PER_SECOND));
  }

  private stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  private tick(): void {
    const readings = new Map<string, LevelReading>();
    let changed = false;
    for (const [userId, entry] of this.entries) {
      entry.analyser.getByteTimeDomainData(entry.samples);
      entry.rms = rmsOfBytes(entry.samples);
      entry.level = smoothLevel(entry.level, levelFromRms(entry.rms));
      const was = entry.speaking;
      entry.speaking = entry.detector.push(entry.rms);
      if (was !== entry.speaking) changed = true;
      readings.set(userId, { level: entry.level, speaking: entry.speaking });
    }
    const active = this.tracker.update(readings, performance.now());
    if (changed || active !== this.snapshot.active) this.publish(active);
  }

  private publish(active: string | null = this.snapshot.active): void {
    const speaking = [...this.entries].filter(([, e]) => e.speaking).map(([id]) => id).sort();
    const nextActive = this.entries.size === 0 ? null : active;
    const same = speaking.length === this.snapshot.speaking.length && speaking.every((id, i) => id === this.snapshot.speaking[i]) && nextActive === this.snapshot.active;
    if (same) return;
    this.snapshot = { speaking, active: nextActive };
    for (const listener of [...this.listeners]) listener();
  }

  /** If the browser starts the context suspended, the next touch or key press wakes it. */
  private resumeOnGesture(): void {
    if (typeof document === "undefined" || !this.context || this.context.state === "running") return;
    const resume = () => {
      void this.context?.resume?.();
      if (this.context?.state === "running") cleanup();
    };
    const cleanup = () => {
      document.removeEventListener("pointerdown", resume, true);
      document.removeEventListener("keydown", resume, true);
      this.gestureCleanup = null;
    };
    document.addEventListener("pointerdown", resume, true);
    document.addEventListener("keydown", resume, true);
    this.gestureCleanup = cleanup;
  }
}

function defaultContext(): AudioContext {
  const Constructor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  return new Constructor({ latencyHint: "interactive" });
}
