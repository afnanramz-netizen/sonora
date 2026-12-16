import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import { createFinaleStore } from "@/features/universe/finale/finale-store";
import { POWER_LABEL, POWER_STATUS } from "@/features/universe/finale/labels";
import { advance, finaleLook, OFF_SECONDS, ON_SECONDS, stage, STEPS } from "@/features/universe/finale/timeline";
import { arrival, CONTROL_AT, CONTROL_RADIUS, FINALE_LAYOUT, finaleFramings, PLATFORM_RADIUS, RINGS, SCULPTURE_AT, SPHERE_RADIUS } from "@/features/universe/finale/views";
import { FINALE_ANCHOR, STATIONS } from "@/features/universe/journey/stations";
import { FARTHEST, framingAt, journeyView } from "@/features/universe/journey/views";
import { CAMERA_FOV } from "@/features/universe/layout";

const read = (path: string) => readFileSync(path, "utf8");
const KEYS = ["motion", "align", "light", "dust", "solid", "flight", "point", "night", "wordmark"] as const;
/** Which way each part of the look goes as the sound universe is switched off. */
const RISES = { motion: false, align: true, light: false, dust: true, solid: false, flight: true, point: true, night: true, wordmark: true } as const;

describe("the power control's transformation", () => {
  it("starts with everything on and ends with only the point of light and the lit wordmark", () => {
    expect(finaleLook(0)).toEqual({ motion: 1, align: 0, light: 1, dust: 0, solid: 1, flight: 0, point: 0, night: 0, wordmark: 0 });
    const off = finaleLook(1);
    expect(off).toMatchObject({ align: 1, light: 0, dust: 1, solid: 0, flight: 1, point: 1, night: 1, wordmark: 1 });
    // The sculpture slows to a near standstill; it does not freeze dead.
    expect(off.motion).toBeGreaterThan(0);
    expect(off.motion).toBeLessThan(0.1);
  });

  it("changes every part smoothly and one way only, so run backwards it is the restoration", () => {
    let previous = finaleLook(0);
    for (let i = 1; i <= 400; i++) {
      const now = finaleLook(i / 400);
      for (const key of KEYS) {
        expect(now[key], key).toBeGreaterThanOrEqual(0);
        expect(now[key], key).toBeLessThanOrEqual(1);
        const change = now[key] - previous[key];
        expect(RISES[key] ? change : -change, `${key} at ${i / 400}`).toBeGreaterThanOrEqual(-1e-9);
        // No jump: at most a few hundredths in a four-hundredth of the whole.
        expect(Math.abs(change), `${key} at ${i / 400}`).toBeLessThan(0.03);
      }
      previous = now;
    }
  });

  it("follows the order of the brief: slow, align, dim, dissolve, travel, point of light, with night and wordmark last", () => {
    const starts = (["slow", "align", "dim", "dust", "melt", "flight", "point"] as const).map((step) => STEPS[step][0]);
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
    // The wordmark is lit last, and the point of light and the wordmark finish it together.
    expect(STEPS.wordmark[0]).toBeGreaterThan(STEPS.flight[0]);
    expect(STEPS.point[1]).toBe(1);
    expect(STEPS.wordmark[1]).toBe(1);
    for (let i = 0; i <= 200; i++) {
      const now = finaleLook(i / 200);
      // The rings are flat before anything travels (the grains' places are worked out for flat rings).
      if (now.flight > 0) expect(now.align).toBe(1);
      // The metal never goes before its grains are lying on it, and nothing flies while the metal is still whole.
      if (now.solid < 1) expect(now.dust).toBeGreaterThan(0);
      if (now.flight > 0) expect(now.solid).toBeLessThan(1);
      // The light has gone before the sculpture has.
      if (now.solid === 0) expect(now.light).toBe(0);
    }
    expect(stage(0.5, 0.2, 0.4)).toBe(1);
    expect(stage(0.1, 0.2, 0.4)).toBe(0);
  });

  it("moves at the speed of its length, stops at the ends, and turns round from wherever it is", () => {
    let phase = 0;
    let seconds = 0;
    while (phase < 1 && seconds < 20) {
      phase = advance(phase, "off", 1 / 60);
      seconds += 1 / 60;
    }
    expect(seconds).toBeCloseTo(OFF_SECONDS, 1);
    expect(advance(1, "off", 5)).toBe(1);
    expect(advance(0, "on", 5)).toBe(0);
    // Half-way off, asked to come back: it goes back from there, no restart.
    expect(advance(0.5, "on", ON_SECONDS / 10)).toBeCloseTo(0.4, 5);
    expect(advance(0.5, "off", OFF_SECONDS / 10)).toBeCloseTo(0.6, 5);
    // Less motion: there at once.
    expect(advance(0.2, "off", 0, true)).toBe(1);
    expect(advance(0.7, "on", 0, true)).toBe(0);
    // A silly input cannot take it outside its range.
    expect(advance(7, "off", -3)).toBe(1);
    expect(advance(-2, "on", 0.1)).toBe(0);
  });
});

describe("the finale's store", () => {
  it("tells React only when the wanted state or 'still moving' changes", () => {
    const store = createFinaleStore();
    const heard = vi.fn();
    store.subscribe(heard);
    expect(store.get()).toEqual({ power: "on", moving: false });
    store.set("on");
    expect(heard).not.toHaveBeenCalled();
    store.set("off");
    expect(store.get()).toEqual({ power: "off", moving: true });
    expect(heard).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 100; i++) store.tick(0.05);
    expect(heard).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 40; i++) store.tick(0.05);
    expect(store.now.phase).toBe(1);
    expect(store.get()).toEqual({ power: "off", moving: false });
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it("cannot be put out of step by presses at any moment", () => {
    const store = createFinaleStore();
    let seed = 7;
    const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    let wanted: "on" | "off" = "on";
    for (let i = 0; i < 3000; i++) {
      if (random() < 0.06) {
        wanted = wanted === "on" ? "off" : "on";
        store.set(wanted);
      }
      const phase = store.tick(random() * 0.05);
      expect(phase).toBeGreaterThanOrEqual(0);
      expect(phase).toBeLessThanOrEqual(1);
      expect(store.get().power).toBe(wanted);
    }
    // Left alone, it always arrives at the state last asked for, and says it has stopped.
    for (let i = 0; i < 200; i++) store.tick(0.05);
    expect(store.now.phase).toBe(wanted === "off" ? 1 : 0);
    expect(store.get().moving).toBe(false);
  });

  it("with less motion is there at once", () => {
    const store = createFinaleStore();
    store.set("off");
    expect(store.tick(0.016, true)).toBe(1);
    store.set("on");
    expect(store.tick(0.016, true)).toBe(0);
  });
});

describe("the final scene's arrangement and its camera", () => {
  it("stands the sculpture clear of the platform, and the power control in front of it on the platform's edge", () => {
    for (const ring of RINGS) {
      // A ring at its own tilt, leaning as far as the pointer can make it: its lowest point is still above the floor.
      const tilt = Math.acos(Math.cos(Math.abs(ring.tilt[0]) + 0.14) * Math.cos(Math.abs(ring.tilt[1]) + 0.14));
      expect(SCULPTURE_AT[1] - ring.radius * Math.sin(tilt) - ring.band / 2, `ring ${ring.radius}`).toBeGreaterThan(0.15);
      expect(ring.radius).toBeGreaterThan(SPHERE_RADIUS * 1.3);
      expect(ring.radius).toBeLessThan(PLATFORM_RADIUS);
    }
    expect(Math.hypot(CONTROL_AT[0], CONTROL_AT[2])).toBeLessThan(PLATFORM_RADIUS);
    expect(CONTROL_AT[2]).toBeGreaterThan(RINGS[RINGS.length - 1]!.radius);
    expect(CONTROL_AT[1] + CONTROL_RADIUS).toBeLessThan(SCULPTURE_AT[1] - SPHERE_RADIUS);
  });

  it("arrives from high and far, as the journey's closing view looks down, and comes to rest level with the sculpture", () => {
    for (const tall of [false, true]) {
      const [far, rest] = finaleFramings(tall, 240);
      expect(far!.tilt).toBeGreaterThan(rest!.tilt * 3);
      expect(far!.spanWidth).toBeGreaterThan(rest!.spanWidth * 1.6);
      // The whole platform is in the resting picture, and the brand's words are given their room.
      expect(rest!.spanWidth).toBeGreaterThan(PLATFORM_RADIUS * 2);
      expect(rest!.clearBottom).toBe(240);
      expect(rest!.clearTop).toBeGreaterThan(0);
      expect(far!.lens).toBe(1);
      expect(rest!.lens).toBe(1);
    }
    expect(finaleFramings(false)[1]!.spanWidth).toBe(FINALE_LAYOUT.spanWidth);
  });

  it("keeps the camera inside the sky at every moment of the arrival, on every shape of screen, with the ordinary lens", () => {
    for (const [width, height] of [[390, 760], [820, 1180], [1024, 768], [1366, 660], [1440, 900], [2560, 1080]] as const) {
      const aspect = width / height;
      const views = finaleFramings(aspect < 1.05, 240);
      let previous = Number.POSITIVE_INFINITY;
      for (let t = 0; t <= 1.0001; t += 0.05) {
        const view = journeyView(framingAt(views, t), aspect, { top: 0, bottom: 0, height, hidden: 0 });
        const distance = Math.hypot(view.position[0] - view.target[0], view.position[1] - view.target[1], view.position[2] - view.target[2]);
        expect(distance, `${width}x${height} at ${t}`).toBeLessThanOrEqual(FARTHEST);
        // It only ever comes closer.
        expect(distance).toBeLessThanOrEqual(previous + 1e-6);
        expect(view.fov).toBe(CAMERA_FOV);
        // It stays above the platform.
        expect(view.position[1]).toBeGreaterThan(1);
        previous = distance;
      }
    }
  });

  it("reads the arrival from where the scene is on screen: 0 as it comes up from the bottom, 1 once it fills the window", () => {
    expect(arrival(900, 900, 900)).toBe(0);
    expect(arrival(1400, 900, 900)).toBe(0);
    expect(arrival(450, 900, 900)).toBeGreaterThan(0.4);
    expect(arrival(450, 900, 900)).toBeLessThan(0.6);
    expect(arrival(60, 900, 900)).toBe(1);
    expect(arrival(0, 900, 900)).toBe(1);
    expect(arrival(-500, 900, 900)).toBe(1);
    // A scene shorter than the window has arrived once all of it is in view.
    expect(arrival(900 - 600, 600, 900)).toBe(1);
    expect(arrival(0, 0, 900)).toBe(1);
  });
});

describe("the final scene's promises, read from its source", () => {
  const stageSource = read("src/features/universe/finale/finale-stage.tsx");
  const liveSource = read("src/features/universe/finale/finale-live.tsx");
  const sceneSource = read("src/components/three/universe/finale-scene.tsx");
  const footer = read("src/components/layout/site-footer.tsx");
  const css = read("src/app/globals.css");

  it("says what the brief asks, on the control and in the footer", () => {
    expect(POWER_LABEL).toEqual({ on: "Turn off the sound universe", off: "Restore the sound universe" });
    expect(POWER_STATUS.off).toMatch(/off/);
    expect(footer).toContain("The Social Sound Universe");
    expect(footer).toContain("Every room is a world. Every listener is a connection.");
    expect(footer).toContain("© 2026 SONORA");
    for (const href of ['"/"', '"/discover"', '"/friends"', '"/library"', '"/rooms"', '"/login"']) expect(footer).toContain(`href: ${href}`);
    // No social account is configured, so none is linked: nothing here points outside the site.
    expect(footer).not.toMatch(/https?:\/\//);
  });

  it("never makes a sound and never touches a player or a room", () => {
    for (const source of [stageSource, liveSource, sceneSource]) {
      expect(source).not.toMatch(/AudioContext|new Audio\(|<audio|<video|\.play\(|\.pause\(|\.mute|volume/);
      expect(source).not.toMatch(/features\/(player|rooms|room|music|voice)|lib\/music|youtube|spotify/i);
    }
  });

  it("only reads the page's scrolling, and moves the page once: to finish a link to the scene", () => {
    for (const source of [stageSource, liveSource, sceneSource]) {
      expect(source).not.toMatch(/preventDefault|stopPropagation|scrollTo\(|scrollBy\(|overflow\s*=|wheel"\s*,\s*[a-zA-Z]+\s*\)/);
    }
    expect(liveSource).toMatch(/addEventListener\("scroll", onScroll, \{ passive: true \}\)/);
    expect(stageSource.match(/scrollIntoView\(/g) ?? []).toHaveLength(1);
    expect(stageSource).toMatch(/window\.location\.hash !== "#finale"/);
    expect(liveSource + sceneSource).not.toMatch(/scrollIntoView\(/);
    expect(STATIONS[STATIONS.length - 1]!.onward).toEqual({ href: `#${FINALE_ANCHOR}`, action: "See where it ends" });
    expect(stageSource).toContain(`id="${FINALE_ANCHOR}"`);
  });

  it("keeps the part every page loads small: no 3D code, and the live scene only on demand", () => {
    expect(stageSource).not.toMatch(/from "three"|@react-three|universe-canvas|finale-store|\/timeline"/);
    expect(stageSource).toMatch(/dynamic\(\(\) => import\("\.\/finale-live"\), \{ ssr: false \}\)/);
    expect(stageSource).toMatch(/rootMargin: "100% 0px"/);
    expect(liveSource).toMatch(/dynamic\(\(\) => import\("@\/components\/three\/universe\/universe-canvas"\), \{ ssr: false \}\)/);
    // The power control is a real button, and the pictures do not hold the page up.
    expect(stageSource).toMatch(/<button type="button" onClick=\{toggle\} className="finale-power">/);
    expect(stageSource).toMatch(/loading="lazy"/);
  });

  it("draws fewer grains on a tablet and fewer still on a phone", () => {
    const grains = liveSource.match(/GRAINS = \{ full: (\d+), lite: (\d+), phone: (\d+) \}/)!.slice(1).map(Number);
    expect(grains[0]!).toBeGreaterThan(grains[1]!);
    expect(grains[1]!).toBeGreaterThan(grains[2]!);
    expect(grains[2]!).toBeGreaterThanOrEqual(2000);
    expect(grains[0]!).toBeLessThanOrEqual(20000);
  });

  it("is dark in both themes, shows a focus ring, and stands still when less motion is asked for", () => {
    const block = css.slice(css.indexOf("The final scene (redesign Stage 8"));
    expect(block).toMatch(/\.finale \{[^}]*background: #05080d;[^}]*color: #f0f4f6;/);
    expect(block).not.toMatch(/var\(--(ink|canvas|surface)\b/);
    // The scene clips its own picture, but nothing here takes hold of the page's scrolling.
    expect(block).not.toMatch(/scroll-snap|overscroll-behavior|touch-action|position:\s*(fixed|sticky)/);
    expect(block).toMatch(/\.finale-power:focus-visible \.finale-dial \{[^}]*outline: 2px solid/);
    expect(block).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^}]*\.finale-view,[^{]*\{[^}]*transition: none !important;[^}]*animation: none !important;/);
    // The picture's dial and the page's button agree on where the dial is.
    expect(block).toMatch(/--dial-y: 0\.81;/);
    expect(block).toMatch(/--dial-y: 0\.693;/);
  });
});
