import { describe, expect, it } from "vitest";

import { mulberry32, randomBetween, randomInt, ridgePath, wavePath, wrapHue } from "@/lib/art/cover";

describe("generated artwork helpers", () => {
  it("draws the same picture for the same seed", () => {
    const a = mulberry32(501);
    const b = mulberry32(501);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(mulberry32(1)()).not.toBe(mulberry32(2)());
  });

  it("keeps random numbers in range", () => {
    const random = mulberry32(7);
    for (let i = 0; i < 200; i += 1) {
      const value = random();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
      const whole = randomInt(random, 3, 9);
      expect(whole).toBeGreaterThanOrEqual(3);
      expect(whole).toBeLessThanOrEqual(9);
      const between = randomBetween(random, -2, 2);
      expect(between).toBeGreaterThanOrEqual(-2);
      expect(between).toBeLessThanOrEqual(2);
    }
  });

  it("wraps hues into 0 to 360", () => {
    expect(wrapHue(370)).toBe(10);
    expect(wrapHue(-20)).toBe(340);
    expect(wrapHue(180)).toBe(180);
  });

  it("builds closed SVG paths, the same every time for one seed", () => {
    const wave = wavePath(mulberry32(3), 120, 20, 4);
    expect(wave).toMatch(/^M0 200 L0 120\.0/);
    expect(wave.match(/C/g)).toHaveLength(4);
    expect(wave).toMatch(/Z$/);
    expect(wavePath(mulberry32(3), 120, 20, 4)).toBe(wave);
    expect(wavePath(mulberry32(4), 120, 20, 4)).not.toBe(wave);

    const ridge = ridgePath(mulberry32(3), 140, 60, 5);
    expect(ridge).toMatch(/^M0 200 L0 140/);
    expect(ridge).toMatch(/L200 200 Z$/);
    expect(ridgePath(mulberry32(3), 140, 60, 5)).toBe(ridge);
  });
});
