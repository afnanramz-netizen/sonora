import { describe, expect, it } from "vitest";

import { ActiveSpeakerTracker, SpeakingDetector, levelFromRms, rmsOfBytes, smoothLevel, type LevelReading } from "@/lib/voice/speaking";

/** Byte samples (128 = silence) of a sine wave with the given amplitude (0 to 1). */
const sine = (amplitude: number, count = 1024) =>
  Uint8Array.from({ length: count }, (_, i) => Math.round(128 + amplitude * 127 * Math.sin((2 * Math.PI * 8 * i) / count)));

describe("rmsOfBytes", () => {
  it("is 0 for silence and for no samples", () => {
    expect(rmsOfBytes(new Uint8Array(256).fill(128))).toBe(0);
    expect(rmsOfBytes([])).toBe(0);
  });

  it("measures a sine wave as about amplitude divided by root 2", () => {
    expect(rmsOfBytes(sine(1))).toBeCloseTo(0.7, 1);
    expect(rmsOfBytes(sine(0.2))).toBeCloseTo(0.14, 1);
    expect(rmsOfBytes(sine(0.05))).toBeCloseTo(0.035, 1);
  });

  it("is louder for a louder wave (it follows the real signal)", () => {
    expect(rmsOfBytes(sine(0.5))).toBeGreaterThan(rmsOfBytes(sine(0.1)));
  });

  it("measures a full-scale square wave as about 1", () => {
    const square = Uint8Array.from({ length: 512 }, (_, i) => (i % 2 === 0 ? 255 : 1));
    expect(rmsOfBytes(square)).toBeGreaterThan(0.98);
  });
});

describe("levelFromRms", () => {
  it("is 0 for quiet noise and 1 for loud speech, and stays between", () => {
    expect(levelFromRms(0)).toBe(0);
    expect(levelFromRms(0.005)).toBe(0);
    expect(levelFromRms(0.11)).toBeCloseTo(0.5, 5);
    expect(levelFromRms(0.5)).toBe(1);
    expect(levelFromRms(Number.NaN)).toBe(0);
    expect(levelFromRms(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe("smoothLevel", () => {
  it("rises faster than it falls", () => {
    const up = smoothLevel(0, 1) - 0;
    const down = 1 - smoothLevel(1, 0);
    expect(up).toBeGreaterThan(down);
  });
  it("settles on the target", () => {
    let value = 0;
    for (let i = 0; i < 60; i += 1) value = smoothLevel(value, 0.8);
    expect(value).toBeCloseTo(0.8, 3);
  });
});

describe("SpeakingDetector", () => {
  it("turns on after two loud readings, not one", () => {
    const detector = new SpeakingDetector();
    expect(detector.push(0.1)).toBe(false);
    expect(detector.push(0.1)).toBe(true);
  });

  it("ignores a single click or knock", () => {
    const detector = new SpeakingDetector();
    detector.push(0.3);
    expect(detector.push(0.001)).toBe(false);
    expect(detector.push(0.001)).toBe(false);
  });

  it("stays on through a short pause between words", () => {
    const detector = new SpeakingDetector();
    detector.push(0.1);
    detector.push(0.1);
    let state = true;
    for (let i = 0; i < 11; i += 1) state = detector.push(0.001);
    expect(state).toBe(true);
    expect(detector.push(0.001)).toBe(false); // the 12th quiet reading turns it off
  });

  it("holds its state in the grey zone between the two thresholds", () => {
    const detector = new SpeakingDetector();
    detector.push(0.1);
    detector.push(0.1);
    for (let i = 0; i < 50; i += 1) expect(detector.push(0.025)).toBe(true);
    const quiet = new SpeakingDetector();
    for (let i = 0; i < 50; i += 1) expect(quiet.push(0.025)).toBe(false);
  });

  it("can be reset", () => {
    const detector = new SpeakingDetector();
    detector.push(0.1);
    detector.push(0.1);
    detector.reset();
    expect(detector.push(0.1)).toBe(false);
  });
});

describe("ActiveSpeakerTracker", () => {
  const read = (entries: Record<string, [number, boolean]>) => new Map<string, LevelReading>(Object.entries(entries).map(([id, [level, speaking]]) => [id, { level, speaking }]));

  it("is nobody when nobody speaks", () => {
    const tracker = new ActiveSpeakerTracker();
    expect(tracker.update(read({ a: [0, false], b: [0.02, false] }), 0)).toBeNull();
  });

  it("features the loudest of the people speaking", () => {
    const tracker = new ActiveSpeakerTracker();
    expect(tracker.update(read({ a: [0.3, true], b: [0.6, true], c: [0.9, false] }), 0)).toBe("b");
  });

  it("keeps the current speaker unless someone is clearly louder", () => {
    const tracker = new ActiveSpeakerTracker();
    tracker.update(read({ a: [0.5, true], b: [0, false] }), 0);
    expect(tracker.update(read({ a: [0.5, true], b: [0.6, true] }), 100)).toBe("a"); // only a little louder
    expect(tracker.update(read({ a: [0.4, true], b: [0.9, true] }), 200)).toBe("b"); // clearly louder
  });

  it("holds the highlight for a moment after they stop, then lets go", () => {
    const tracker = new ActiveSpeakerTracker(700);
    tracker.update(read({ a: [0.5, true] }), 0);
    expect(tracker.update(read({ a: [0, false] }), 300)).toBe("a");
    expect(tracker.update(read({ a: [0, false] }), 900)).toBeNull();
  });

  it("moves straight to someone else once the first has stopped", () => {
    const tracker = new ActiveSpeakerTracker();
    tracker.update(read({ a: [0.5, true], b: [0, false] }), 0);
    expect(tracker.update(read({ a: [0, false], b: [0.2, true] }), 50)).toBe("b");
  });

  it("forgets someone who left", () => {
    const tracker = new ActiveSpeakerTracker();
    tracker.update(read({ a: [0.5, true] }), 0);
    expect(tracker.update(read({ b: [0, false] }), 10)).toBeNull();
  });
});
