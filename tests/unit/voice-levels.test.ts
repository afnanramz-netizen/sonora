import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LevelMonitor } from "@/features/voice/engine/levels";

/** A fake Web Audio context whose "microphones" play whatever signal the test sets. */
class FakeAnalyser {
  fftSize = 2048;
  smoothingTimeConstant = 0;
  connected: unknown[] = [];
  constructor(readonly signal: { amplitude: number }) {}
  connect(node: unknown) {
    this.connected.push(node);
  }
  disconnect() {
    this.connected = [];
  }
  getByteTimeDomainData(out: Uint8Array) {
    for (let i = 0; i < out.length; i += 1) out[i] = Math.round(128 + this.signal.amplitude * 127 * Math.sin((2 * Math.PI * 6 * i) / out.length));
  }
}

class FakeAudioContext {
  state = "running";
  closed = false;
  resumed = 0;
  readonly destination = { name: "speakers" };
  readonly sources: { stream: unknown; connectedTo: unknown[]; disconnected: boolean }[] = [];
  readonly analysers: FakeAnalyser[] = [];
  constructor(private readonly signals: Map<unknown, { amplitude: number }>) {}
  createMediaStreamSource(stream: unknown) {
    const source = { stream, connectedTo: [] as unknown[], disconnected: false, connect: (node: unknown) => source.connectedTo.push(node), disconnect: () => (source.disconnected = true) };
    this.sources.push(source);
    return source;
  }
  createAnalyser() {
    const analyser = new FakeAnalyser(this.signals.get(this.sources.at(-1)!.stream) ?? { amplitude: 0 });
    this.analysers.push(analyser);
    return analyser;
  }
  async resume() {
    this.resumed += 1;
  }
  async close() {
    this.closed = true;
  }
}

const stream = (name: string) => ({ name, getAudioTracks: () => [{ kind: "audio" }] }) as unknown as MediaStream;

let signals: Map<unknown, { amplitude: number }>;
let context: FakeAudioContext;
let monitor: LevelMonitor;

beforeEach(() => {
  vi.useFakeTimers();
  signals = new Map();
  context = new FakeAudioContext(signals);
  monitor = new LevelMonitor(() => context as unknown as AudioContext);
});
afterEach(() => {
  monitor.dispose();
  vi.useRealTimers();
});

describe("LevelMonitor", () => {
  it("reads a real level and calls someone speaking only while the signal is loud", async () => {
    const mic = stream("mic");
    signals.set(mic, { amplitude: 0 });
    monitor.watch("me", mic);
    await vi.advanceTimersByTimeAsync(300);
    expect(monitor.read("me")).toMatchObject({ speaking: false, level: 0 });
    signals.get(mic)!.amplitude = 0.4;
    await vi.advanceTimersByTimeAsync(300);
    expect(monitor.read("me").speaking).toBe(true);
    expect(monitor.read("me").level).toBeGreaterThan(0.5);
    signals.get(mic)!.amplitude = 0;
    await vi.advanceTimersByTimeAsync(800);
    expect(monitor.read("me").speaking).toBe(false);
  });

  it("follows the loudness: a louder signal gives a higher level", async () => {
    const quiet = stream("quiet");
    const loud = stream("loud");
    signals.set(quiet, { amplitude: 0.06 });
    signals.set(loud, { amplitude: 0.5 });
    monitor.watch("quiet", quiet);
    monitor.watch("loud", loud);
    await vi.advanceTimersByTimeAsync(600);
    expect(monitor.read("loud").level).toBeGreaterThan(monitor.read("quiet").level);
  });

  it("tells React only when someone starts or stops speaking, not on every sample", async () => {
    const mic = stream("mic");
    signals.set(mic, { amplitude: 0.4 });
    monitor.watch("me", mic);
    const seen: number[] = [];
    monitor.subscribe(() => seen.push(monitor.getSpeakingSnapshot().speaking.length));
    await vi.advanceTimersByTimeAsync(2_000); // ~60 samples of steady speech
    expect(seen).toEqual([1]);
    expect(monitor.getSpeakingSnapshot()).toEqual({ speaking: ["me"], active: "me" });
    const before = monitor.getSpeakingSnapshot();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(monitor.getSpeakingSnapshot()).toBe(before); // the very same object: no re-render
  });

  it("picks the loudest speaker as the active one", async () => {
    const a = stream("a");
    const b = stream("b");
    signals.set(a, { amplitude: 0.15 });
    signals.set(b, { amplitude: 0.6 });
    monitor.watch("a", a);
    monitor.watch("b", b);
    await vi.advanceTimersByTimeAsync(800);
    expect(monitor.getSpeakingSnapshot().speaking).toEqual(["a", "b"]);
    expect(monitor.getSpeakingSnapshot().active).toBe("b");
  });

  it("copies the real waveform for drawing", async () => {
    const mic = stream("mic");
    signals.set(mic, { amplitude: 0.5 });
    monitor.watch("me", mic);
    const out = new Uint8Array(new ArrayBuffer(512));
    expect(monitor.getWaveform("me", out)).toBe(true);
    expect(Math.max(...out)).toBeGreaterThan(180);
    expect(Math.min(...out)).toBeLessThan(76);
    expect(monitor.getWaveform("nobody", out)).toBe(false);
  });

  it("never connects an analyser to the speakers (no echo of anyone, including you)", () => {
    monitor.watch("me", stream("mic"));
    expect(context.sources[0]!.connectedTo).toEqual([context.analysers[0]]);
    expect(context.analysers[0]!.connected).not.toContain(context.destination);
  });

  it("stops measuring someone it is told to forget, and stops its timer when nobody is left", async () => {
    monitor.watch("a", stream("a"));
    monitor.watch("b", stream("b"));
    expect(vi.getTimerCount()).toBe(1); // one timer for everyone, not one each
    monitor.unwatch("a");
    expect(context.sources[0]!.disconnected).toBe(true);
    expect(vi.getTimerCount()).toBe(1);
    monitor.unwatch("b");
    expect(vi.getTimerCount()).toBe(0);
    expect(monitor.read("a")).toEqual({ level: 0, speaking: false, rms: 0 });
  });

  it("forgets the active speaker once nobody is being watched any more", async () => {
    const a = stream("a");
    const b = stream("b");
    signals.set(a, { amplitude: 0.4 });
    signals.set(b, { amplitude: 0 });
    monitor.watch("a", a);
    monitor.watch("b", b);
    await vi.advanceTimersByTimeAsync(600);
    expect(monitor.getSpeakingSnapshot().active).toBe("a");
    monitor.unwatch("a");
    monitor.unwatch("b");
    expect(monitor.getSpeakingSnapshot()).toEqual({ speaking: [], active: null });
    // and it does not come back by itself when listening starts again
    monitor.watch("b", b);
    await vi.advanceTimersByTimeAsync(300);
    expect(monitor.getSpeakingSnapshot().active).toBeNull();
  });

  it("closes the audio context and leaves nothing running when disposed", () => {
    monitor.watch("a", stream("a"));
    monitor.dispose();
    expect(context.closed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(monitor.getSpeakingSnapshot()).toEqual({ speaking: [], active: null });
  });

  it("watching the same person again replaces, not duplicates", () => {
    monitor.watch("me", stream("first"));
    monitor.watch("me", stream("second"));
    expect(context.sources[0]!.disconnected).toBe(true);
    expect(vi.getTimerCount()).toBe(1);
  });

  it("creates the audio context once, wakes it when asked, and ignores streams with no audio", () => {
    monitor.prepare();
    monitor.prepare();
    expect(context.resumed).toBe(2);
    monitor.watch("silent", { getAudioTracks: () => [] } as unknown as MediaStream);
    expect(context.sources).toHaveLength(0);
  });

  it("does nothing, and does not crash, in a browser without Web Audio", () => {
    const broken = new LevelMonitor(() => {
      throw new Error("no audio");
    });
    expect(() => broken.watch("me", stream("mic"))).not.toThrow();
    expect(broken.read("me")).toEqual({ level: 0, speaking: false, rms: 0 });
    broken.dispose();
  });
});
