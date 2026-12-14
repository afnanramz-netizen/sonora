/**
 * From raw audio samples to "is this person speaking, and how loud". Pure maths on
 * the numbers the Web Audio analyser gives back; the real microphone and the real
 * remote streams are what feed it. Nothing here is random or scripted.
 */

/** Loudness (root mean square, 0 to 1) of byte time-domain samples, where 128 is silence. */
export function rmsOfBytes(samples: ArrayLike<number>): number {
  const count = samples.length;
  if (count === 0) return 0;
  let sum = 0;
  for (let index = 0; index < count; index += 1) {
    const centred = (samples[index]! - 128) / 128;
    sum += centred * centred;
  }
  return Math.sqrt(sum / count);
}

/** Speech sits roughly between 0.02 and 0.25 RMS; this maps that to 0 to 1 for the visuals. */
export function levelFromRms(rms: number): number {
  if (!Number.isFinite(rms)) return 0;
  return Math.min(1, Math.max(0, (rms - 0.01) / 0.2));
}

/** Rise quickly, fall slowly: reads as a smooth glow instead of a flicker. */
export function smoothLevel(previous: number, target: number, attack = 0.55, release = 0.12): number {
  const rate = target > previous ? attack : release;
  return previous + (target - previous) * rate;
}

export interface SpeakingOptions {
  /** RMS at or above this counts as speech... */
  readonly onThreshold?: number;
  /** ...once it has been seen this many times in a row. */
  readonly onFrames?: number;
  /** RMS below this counts as quiet... */
  readonly offThreshold?: number;
  /** ...once seen this many times in a row (about 0.4 s at 30 samples a second). */
  readonly offFrames?: number;
}

/**
 * "Speaking" with hysteresis: it turns on after a couple of loud frames and off
 * only after a longer run of quiet ones, so a pause between words does not flicker.
 */
export class SpeakingDetector {
  private speaking = false;
  private loud = 0;
  private quiet = 0;
  private readonly on: number;
  private readonly onFrames: number;
  private readonly off: number;
  private readonly offFrames: number;

  constructor(options: SpeakingOptions = {}) {
    this.on = options.onThreshold ?? 0.035;
    this.onFrames = options.onFrames ?? 2;
    this.off = options.offThreshold ?? 0.02;
    this.offFrames = options.offFrames ?? 12;
  }

  /** Feed one loudness reading; returns whether the person is speaking now. */
  push(rms: number): boolean {
    if (rms >= this.on) {
      this.loud += 1;
      this.quiet = 0;
    } else if (rms < this.off) {
      this.quiet += 1;
      this.loud = 0;
    } else {
      // In between: neither clearly speech nor clearly silence. Hold the current state.
      this.loud = 0;
      this.quiet = 0;
    }
    if (!this.speaking && this.loud >= this.onFrames) this.speaking = true;
    else if (this.speaking && this.quiet >= this.offFrames) this.speaking = false;
    return this.speaking;
  }

  reset(): void {
    this.speaking = false;
    this.loud = 0;
    this.quiet = 0;
  }
}

export interface LevelReading {
  readonly level: number;
  readonly speaking: boolean;
}

/**
 * Picks the one "active speaker" to feature. The loudest speaking person wins, but
 * the current one is kept while still speaking (unless someone is clearly louder)
 * and for a short hold afterwards, so the highlight does not jump around.
 */
export class ActiveSpeakerTracker {
  private current: string | null = null;
  private lastSpokeAt = 0;

  constructor(
    private readonly holdMs = 700,
    private readonly overtakeFactor = 1.4,
  ) {}

  update(readings: ReadonlyMap<string, LevelReading>, nowMs: number): string | null {
    let loudest: string | null = null;
    let loudestLevel = 0;
    for (const [userId, reading] of readings) {
      if (reading.speaking && (loudest === null || reading.level > loudestLevel || (reading.level === loudestLevel && userId < loudest))) {
        loudest = userId;
        loudestLevel = reading.level;
      }
    }

    const currentReading = this.current ? readings.get(this.current) : undefined;
    const currentSpeaking = currentReading?.speaking === true;
    if (currentSpeaking) this.lastSpokeAt = nowMs;

    if (loudest === null) {
      if (this.current !== null && !currentSpeaking && nowMs - this.lastSpokeAt > this.holdMs) this.current = null;
      if (this.current !== null && !readings.has(this.current)) this.current = null;
      return this.current;
    }
    if (this.current === null || !currentSpeaking || (loudest !== this.current && loudestLevel > (currentReading?.level ?? 0) * this.overtakeFactor)) {
      this.current = loudest;
      this.lastSpokeAt = nowMs;
    }
    return this.current;
  }

  reset(): void {
    this.current = null;
    this.lastSpokeAt = 0;
  }
}
