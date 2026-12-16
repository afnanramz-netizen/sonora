/**
 * The power control's transformation, as one number. `phase` runs from 0 (the sound universe is on) to 1 (it is
 * off). Everything on screen is worked out from that one number, so turning it off, restoring it, and changing
 * your mind half-way are all the same thing: the number moves towards 1 or towards 0 from wherever it is. Nothing
 * can be left half-done or out of step. Pure numbers: no three.js, no browser.
 */
export type Power = "on" | "off";

/** How long the whole transformation takes, in seconds. Restoring is a little quicker than switching off. */
export const OFF_SECONDS = 5.6;
export const ON_SECONDS = 4.6;

const clamp01 = (value: number) => Math.min(Math.max(value, 0), 1);
const smooth = (value: number) => value * value * (3 - 2 * value);

/** 0 before `from`, 1 after `to`, eased in between: one step of the sequence. */
export function stage(phase: number, from: number, to: number): number {
  return smooth(clamp01((phase - from) / (to - from)));
}

/** When each step of switching off begins and ends, as shares of the whole. They overlap, so nothing waits for the last thing to finish. */
export const STEPS = {
  /** 1. The sculpture's movement slows. */
  slow: [0, 0.24],
  /** 2. The rings fold into one plane. */
  align: [0.06, 0.34],
  /** 3. The ice-cyan light fades. */
  dim: [0.14, 0.42],
  /** 4. Fine particles appear on the metal, and the metal itself goes. */
  dust: [0.32, 0.46],
  melt: [0.36, 0.56],
  /** 5. The particles travel to the power symbol. */
  flight: [0.44, 0.93],
  /** 6. The power symbol becomes the last point of light. */
  point: [0.7, 1],
  /** 7. The scene sinks into a deeper night. */
  night: [0.38, 0.96],
  /** 8. The wordmark is lit. */
  wordmark: [0.76, 1],
} as const;

export interface FinaleLook {
  /** How much of its ordinary movement the sculpture keeps (1 to a near standstill). */
  readonly motion: number;
  /** How far the rings have folded into one plane (0 = each at its own tilt, 1 = aligned). */
  readonly align: number;
  /** The ice-cyan light in the structure (1 to 0). */
  readonly light: number;
  /** The fine particles lying on the sculpture's surface (0 to 1). */
  readonly dust: number;
  /** How much of the metal is still there (1 to 0). */
  readonly solid: number;
  /** How far the particles have travelled to the power symbol (0 to 1). */
  readonly flight: number;
  /** The power symbol as the last point of light (0 to 1). */
  readonly point: number;
  /** How deep the night is (0 to 1). */
  readonly night: number;
  /** The wordmark's own light (0 to 1). */
  readonly wordmark: number;
}

/** What the scene looks like at a moment of the transformation. */
export function finaleLook(phase: number): FinaleLook {
  const at = (step: keyof typeof STEPS) => stage(phase, STEPS[step][0], STEPS[step][1]);
  return {
    motion: 1 - 0.94 * at("slow"),
    align: at("align"),
    light: 1 - at("dim"),
    dust: at("dust"),
    solid: 1 - at("melt"),
    flight: at("flight"),
    point: at("point"),
    night: at("night"),
    wordmark: at("wordmark"),
  };
}

/**
 * Moves the transformation on by `seconds` towards the state that is wanted. With less motion asked for (or no
 * 3D to animate) it is there at once.
 */
export function advance(phase: number, power: Power, seconds: number, instantly = false): number {
  const goal = power === "off" ? 1 : 0;
  if (instantly) return goal;
  const step = Math.max(seconds, 0) / (goal === 1 ? OFF_SECONDS : ON_SECONDS);
  return goal === 1 ? Math.min(1, clamp01(phase) + step) : Math.max(0, clamp01(phase) - step);
}

