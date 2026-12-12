/**
 * Helpers for the generated cover artwork.
 *
 * SONORA has no licensed artwork yet, and must not borrow other people's
 * covers. Every cover is drawn from a small "spec" (scene, hues, seed) by the
 * <CoverArt> component, so the same spec always gives the same picture. These
 * helpers hold the random numbers and colours, which keeps them testable.
 */

/** Small, fast, seedable random number generator. Returns numbers in [0, 1). */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Keeps a hue in the 0-360 range, including negatives. */
export function wrapHue(hue: number): number {
  return ((hue % 360) + 360) % 360;
}

/** A CSS colour from a hue. Lightness and chroma are 0-1 and 0-0.4 (OKLCH). */
export function tone(hue: number, lightness: number, chroma: number, alpha = 1): string {
  const a = alpha === 1 ? "" : ` / ${alpha}`;
  return `oklch(${lightness} ${chroma} ${wrapHue(hue)}${a})`;
}

/** Whole numbers from the generator, inclusive of `min`, exclusive of `max`. */
export function randomInt(random: () => number, min: number, max: number): number {
  return Math.floor(min + random() * (max - min));
}

/** A float in [min, max). */
export function randomBetween(random: () => number, min: number, max: number): number {
  return min + random() * (max - min);
}

/** Points of a smooth horizontal wave across a 0-200 square, as an SVG path. */
export function wavePath(
  random: () => number,
  baseY: number,
  amplitude: number,
  segments = 4,
  width = 200,
  bottom = 200,
): string {
  const step = width / segments;
  let path = `M0 ${bottom} L0 ${baseY.toFixed(1)}`;
  let previousY = baseY;
  for (let i = 1; i <= segments; i += 1) {
    const targetY = baseY + (random() - 0.5) * 2 * amplitude;
    const controlX1 = (i - 1) * step + step * 0.5;
    const controlX2 = i * step - step * 0.5;
    path += ` C${controlX1.toFixed(1)} ${previousY.toFixed(1)} ${controlX2.toFixed(1)} ${targetY.toFixed(1)} ${(i * step).toFixed(1)} ${targetY.toFixed(1)}`;
    previousY = targetY;
  }
  return `${path} L${width} ${bottom} Z`;
}

/** Jagged mountain ridge polygon across the picture. */
export function ridgePath(
  random: () => number,
  baseY: number,
  peak: number,
  peaks = 5,
): string {
  const points: string[] = [`0 200`, `0 ${baseY}`];
  const step = 200 / peaks;
  for (let i = 0; i < peaks; i += 1) {
    const x = i * step + step * (0.35 + random() * 0.3);
    const y = baseY - peak * (0.45 + random() * 0.55);
    points.push(`${x.toFixed(1)} ${y.toFixed(1)}`);
    points.push(`${((i + 1) * step).toFixed(1)} ${(baseY - random() * 6).toFixed(1)}`);
  }
  points.push("200 200");
  return `M${points.join(" L")} Z`;
}
