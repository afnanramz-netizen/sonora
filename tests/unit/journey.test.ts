import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ARRIVAL_SWING, arrivalAt, forgetArrival } from "@/features/universe/destinations/destination-data";
import { createJourneyStore } from "@/features/universe/journey/journey-store";
import { activeStation, journeyT, LAST_STATION, PLACE_HREF, PLACE_STATION, progressAt, REST, SLICE_SVH, STATIONS } from "@/features/universe/journey/stations";
import { FARTHEST, framingAt, framings, HEADER_CLEAR, journeyView, LIST_CLEAR, placeInSight, placesFor, walkwayOut, WIDEST_LENS, WORDS_ABOVE } from "@/features/universe/journey/views";
import { CAMERA_FOV, TALL_BELOW_ASPECT, TALL_LAYOUT, WIDE_LAYOUT } from "@/features/universe/layout";

const PICTURE = { top: 0.3, bottom: 0.14, height: 900, hidden: 0 };
const distance = (view: { position: readonly number[]; target: readonly number[] }) => Math.hypot(view.position[0]! - view.target[0]!, view.position[1]! - view.target[1]!, view.position[2]! - view.target[2]!);

/** Where a point of the world lands in a view: across the picture (0 = its left edge, 1 = its right edge), and how far in front of the camera. */
function seen(point: readonly [number, number, number], view: ReturnType<typeof journeyView>, aspect: number) {
  const forward = view.target.map((value, i) => value - view.position[i]!) as [number, number, number];
  const length = Math.hypot(...forward);
  const [fx, , fz] = forward.map((value) => value / length) as [number, number, number];
  const flat = Math.hypot(fx, fz);
  const right = [-fz / flat, 0, fx / flat];
  const from = point.map((value, i) => value - view.position[i]!);
  const depth = (from[0]! * forward[0]! + from[1]! * forward[1]! + from[2]! * forward[2]!) / length;
  const side = from[0]! * right[0]! + from[2]! * right[2]!;
  return { across: 0.5 + side / (2 * depth * Math.tan((view.fov * Math.PI) / 360) * aspect) + view.shift, depth };
}

describe("the journey's stations", () => {
  it("are seven places on the page, each with its own address and a real destination", () => {
    expect(STATIONS).toHaveLength(7);
    expect(LAST_STATION).toBe(6);
    expect(new Set(STATIONS.map((station) => station.anchor)).size).toBe(7);
    // The landing page already uses #discover, #friends and others: the journey's addresses must not collide.
    expect(STATIONS.every((station) => station.anchor.startsWith("journey-"))).toBe(true);
    expect(STATIONS.slice(1, 6).map((station) => station.href)).toEqual(["/rooms", "/discover", "/friends", "/library", "/rooms"]);
  });

  it("never lead straight into a room: the listening station goes to the list of rooms", () => {
    expect(STATIONS.some((station) => /^\/rooms\/.+/.test(station.href))).toBe(false);
    expect(STATIONS[5]!.text).toMatch(/Nothing joins by itself/);
  });

  it("say so where the 3D is an illustration of a signed-in page", () => {
    expect(STATIONS.filter((station) => station.illustration).map((station) => station.id)).toEqual(["discover", "friends", "library"]);
    expect(PLACE_STATION).toEqual({ discover: 2, friends: 3, library: 4 });
    expect(PLACE_HREF).toEqual({ discover: "/discover", friends: "/friends", library: "/library" });
  });
});

describe("from scrolling to the camera's place", () => {
  it("rests at a station, then eases to the next, and never goes backwards", () => {
    for (let station = 0; station < LAST_STATION; station++) {
      expect(journeyT(station)).toBe(station);
      expect(journeyT(station + REST * 0.9)).toBe(station);
      expect(journeyT(station + 0.999999)).toBeCloseTo(station + 1, 4);
    }
    let last = 0;
    let largest = 0;
    for (let raw = 0; raw <= LAST_STATION; raw += 0.001) {
      const t = journeyT(raw);
      expect(t).toBeGreaterThanOrEqual(last - 1e-9);
      largest = Math.max(largest, t - last);
      last = t;
    }
    // No jump: a thousandth of a station of scrolling never moves the camera more than a few thousandths.
    expect(largest).toBeLessThan(0.004);
    expect(journeyT(-3)).toBe(0);
    expect(journeyT(99)).toBe(LAST_STATION);
  });

  it("changes a station's words when the camera is about half way there", () => {
    expect(activeStation(0)).toBe(0);
    expect(activeStation(0.6)).toBe(0);
    expect(activeStation(0.66)).toBe(1);
    expect(activeStation(3.2)).toBe(3);
    expect(activeStation(-1)).toBe(0);
    expect(activeStation(50)).toBe(LAST_STATION);
    // The words change while the camera is between a third and two thirds of the way.
    const half = journeyT(0.64);
    expect(half).toBeGreaterThan(0.3);
    expect(half).toBeLessThan(0.7);
  });

  it("reads progress from where the stations sit on the page", () => {
    const anchors = [0, 810, 1620, 2430, 3240, 4050, 4860];
    expect(progressAt(0, anchors)).toBe(0);
    expect(progressAt(-40, anchors)).toBe(0);
    expect(progressAt(405, anchors)).toBeCloseTo(0.5);
    expect(progressAt(2430, anchors)).toBe(3);
    expect(progressAt(9999, anchors)).toBe(6);
    expect(progressAt(500, [])).toBe(0);
    expect(progressAt(500, [0, 0, 0])).toBe(2);
  });
});

describe("the camera's views", () => {
  it("start exactly where the home page has always stood", () => {
    const [entrance] = framings(WIDE_LAYOUT, false);
    expect(entrance).toMatchObject({ target: WIDE_LAYOUT.target, spanWidth: WIDE_LAYOUT.spanWidth, spanHeight: WIDE_LAYOUT.spanHeight, heading: 0, shift: 0, top: 1, bottom: 1, clearTop: 0, clearBottom: 0 });
    const view = journeyView(entrance!, 1.6, PICTURE);
    expect(view.coveredTop).toBeCloseTo(PICTURE.top);
    expect(view.coveredBottom).toBeCloseTo(PICTURE.bottom);
  });

  it("are the stations' own views at whole numbers and a smooth blend in between", () => {
    const views = framings(WIDE_LAYOUT, false);
    expect(views).toHaveLength(STATIONS.length);
    for (let station = 0; station <= LAST_STATION; station++) expect(framingAt(views, station).target).toEqual([...views[station]!.target]);
    const before = framingAt(views, 2.499);
    const after = framingAt(views, 2.501);
    expect(Math.abs(before.target[0] - after.target[0])).toBeLessThan(0.1);
    expect(framingAt(views, -4).target).toEqual([...views[0]!.target]);
    expect(framingAt(views, 40).target).toEqual([...views[LAST_STATION]!.target]);
  });

  it("draw back between two places that stand far apart, so the way there is never empty space", () => {
    const views = framings(WIDE_LAYOUT, false);
    const between = framingAt(views, 2.5);
    expect(between.spanWidth).toBeGreaterThan(Math.max(views[2]!.spanWidth, views[3]!.spanWidth) + 10);
    // The entrance and the rooms look at nearly the same spot: no drawing back there.
    expect(framingAt(views, 0.5).spanWidth).toBeLessThan(WIDE_LAYOUT.spanWidth + 1);
  });

  it("hold the whole world in the closing view, beside the journey's list, on a landscape and on an upright screen", () => {
    const across = (point: readonly [number, number, number], view: ReturnType<typeof journeyView>, aspect: number) => seen(point, view, aspect).across;
    const reach = 4; // a place, from its middle to its edge: its floor is 3.6 across (destination-scene.tsx), and what stands on it reaches a little further
    for (const [width, height] of [[1024, 768], [1180, 820], [1280, 800], [1366, 768], [1440, 900], [1920, 1080], [2560, 1080], [820, 1180], [768, 1024]] as const) {
      const aspect = width / height;
      const tall = aspect < TALL_BELOW_ASPECT;
      const places = placesFor(tall);
      const closing = framings(tall ? TALL_LAYOUT : WIDE_LAYOUT, tall)[LAST_STATION]!;
      const view = journeyView(closing, aspect, { top: 0, bottom: 0, height, hidden: 0 });
      const [x, y, z] = places.library.position;
      expect(across([x - reach, y, z], view, aspect), `${width}x${height}: the library's far rim`).toBeGreaterThan(0);
      const [dx, dy, dz] = places.discover.position;
      expect(across([dx + reach, dy, dz], view, aspect), `${width}x${height}: Discover's far rim`).toBeLessThan(1 - (LIST_CLEAR - 12) / width);
      // The camera is still inside the sky: the lens did the extra work.
      expect(distance(view)).toBeLessThanOrEqual(FARTHEST + 1e-6);
    }
  });

  it("show each place with neither of the other two standing in front of it, on every shape of screen", () => {
    const ids = ["discover", "friends", "library"] as const;
    const reach = 4.3; // a place's floor and what stands on its rim (Discover's pillars reach furthest)
    // A phone's 3D view (no words over it), upright tablets, a nearly square window, tablets on their side, desktops.
    for (const [width, height, overlaid] of [[390, 844, false], [768, 1024, true], [820, 1180, true], [840, 940, true], [960, 1000, true], [1024, 768, true], [1280, 800, true], [1440, 900, true], [1920, 1080, true], [2560, 1080, true]] as const) {
      const aspect = width / height;
      const tall = aspect < TALL_BELOW_ASPECT;
      const places = placesFor(tall);
      const views = framings(tall ? TALL_LAYOUT : WIDE_LAYOUT, tall, overlaid);
      for (const id of ids) {
        const view = journeyView(views[PLACE_STATION[id]]!, aspect, { top: 0, bottom: 0, height, hidden: 0 });
        const far = distance(view);
        for (const other of ids.filter((each) => each !== id)) {
          const [x, y, z] = places[other].position;
          for (let i = 0; i < 24; i++) {
            const angle = (i / 24) * Math.PI * 2;
            const rim = seen([x + Math.cos(angle) * reach, y, z + Math.sin(angle) * reach], view, aspect);
            const between = rim.depth > 0.2 && rim.depth < far - 1 && rim.across > 0 && rim.across < 1;
            expect(between, `${width}x${height}: ${other} stands between the camera and ${id}`).toBe(false);
          }
        }
      }
    }
  });

  it("widen the lens only in the closing view, smoothly, and never past its limit", () => {
    const widest = (2 * Math.atan(Math.tan((CAMERA_FOV * Math.PI) / 360) * WIDEST_LENS) * 180) / Math.PI;
    for (const aspect of [1.05, 1.33, 1.6, 1.78, 2.4]) {
      const views = framings(WIDE_LAYOUT, false);
      // Up to the listening station nothing changes: the lens every other part of SONORA uses.
      for (let t = 0; t <= LAST_STATION - 1; t += 0.05) expect(journeyView(framingAt(views, t), aspect, PICTURE).fov).toBe(CAMERA_FOV);
      let before = CAMERA_FOV;
      for (let t = LAST_STATION - 1; t <= LAST_STATION + 1e-9; t += 0.01) {
        const fov = journeyView(framingAt(views, t), aspect, PICTURE).fov;
        expect(fov).toBeGreaterThanOrEqual(CAMERA_FOV);
        expect(fov).toBeLessThanOrEqual(widest + 1e-6);
        expect(Math.abs(fov - before)).toBeLessThan(0.6);
        before = fov;
      }
    }
    // A 16:9 screen needs no widening at all; a tablet on its side does.
    expect(journeyView(framings(WIDE_LAYOUT, false)[LAST_STATION]!, 1920 / 1080, { top: 0, bottom: 0, height: 1080, hidden: 0 }).fov).toBe(CAMERA_FOV);
    expect(journeyView(framings(WIDE_LAYOUT, false)[LAST_STATION]!, 1024 / 768, { top: 0, bottom: 0, height: 768, hidden: 0 }).fov).toBeGreaterThan(CAMERA_FOV + 5);
    // An upright screen: the same rule. The fixed lens up to the listening station, a wider one for the closing view.
    const upright = framings(TALL_LAYOUT, true);
    for (let t = 0; t <= LAST_STATION - 1; t += 0.05) expect(journeyView(framingAt(upright, t), 820 / 1180, { ...PICTURE, height: 1180 }).fov).toBe(CAMERA_FOV);
    const uprightClosing = journeyView(upright[LAST_STATION]!, 820 / 1180, { top: 0, bottom: 0, height: 1180, hidden: 0 }).fov;
    expect(uprightClosing).toBeGreaterThan(CAMERA_FOV);
    expect(uprightClosing).toBeLessThanOrEqual(widest + 1e-6);
    // Where the places are a list under the picture (a phone), no room is kept for a list at the side.
    expect(framings(WIDE_LAYOUT, false, false)[LAST_STATION]!.clearRight).toBe(0);
    expect(framings(TALL_LAYOUT, true, false)[LAST_STATION]!.clearRight).toBe(0);
  });

  it("never stand outside the sky, on any screen shape", () => {
    for (const [layout, tall] of [[WIDE_LAYOUT, false], [TALL_LAYOUT, true]] as const) {
      const views = framings(layout, tall);
      for (const aspect of [0.46, 0.69, 1.05, 1.6, 2.4]) {
        for (let t = 0; t <= LAST_STATION; t += 0.05) {
          const view = journeyView(framingAt(views, t), aspect, PICTURE);
          expect(distance(view)).toBeLessThanOrEqual(FARTHEST + 1e-6);
          expect(Math.hypot(...view.position)).toBeLessThan(68);
          expect(view.position.every(Number.isFinite)).toBe(true);
        }
      }
    }
  });

  it("keep the scene clear of the station's words, and of what a short window hides", () => {
    const rooms = framings(WIDE_LAYOUT, false)[1]!;
    expect(rooms.clearTop).toBe(WORDS_ABOVE);
    const roomy = journeyView(rooms, 1.6, { ...PICTURE, height: 900, hidden: 0 });
    const short = journeyView(rooms, 1.86, { ...PICTURE, height: 736, hidden: 76 });
    expect(roomy.coveredTop).toBeCloseTo(WORDS_ABOVE / 900);
    expect(short.coveredTop).toBeCloseTo((WORDS_ABOVE + 76) / 736);
    // Less room left for the scene: the camera stands further back.
    expect(distance(short)).toBeGreaterThan(distance(roomy));
    // Beside a place the words are at the side: only the site's header is kept clear.
    expect(framings(WIDE_LAYOUT, false)[2]!.clearTop).toBe(HEADER_CLEAR);
    // A phone has the words as a list under the picture: nothing to keep clear.
    expect(framings(TALL_LAYOUT, true, false).slice(1).every((view) => view.clearTop === 0 && view.clearBottom === 0)).toBe(true);
    expect(framings(TALL_LAYOUT, true, true)[3]!.clearBottom).toBeGreaterThan(0);
  });

  it("look at each place from its own front", () => {
    for (const tall of [false, true]) {
      const places = placesFor(tall);
      const views = framings(tall ? TALL_LAYOUT : WIDE_LAYOUT, tall);
      for (const id of ["discover", "friends", "library"] as const) {
        const view = views[PLACE_STATION[id]]!;
        expect(view.heading).toBe(places[id].heading);
        expect(view.target[0]).toBe(places[id].position[0]);
        expect(view.target[2]).toBe(places[id].position[2]);
      }
    }
  });
});

describe("what is drawn along the way", () => {
  it("shows a far place only near its own station and in the closing wide view", () => {
    expect(placeInSight("discover", 0)).toBe(false);
    expect(placeInSight("discover", 2)).toBe(true);
    expect(placeInSight("discover", 4.2)).toBe(false);
    expect(placeInSight("library", 1)).toBe(false);
    expect(placeInSight("library", 5)).toBe(true);
    for (const id of ["discover", "friends", "library"] as const) expect(placeInSight(id, LAST_STATION)).toBe(true);
  });

  it("leaves the entrance as it was: the walkways extend only as the camera moves off", () => {
    expect(walkwayOut(0)).toBe(0);
    expect(walkwayOut(0.1)).toBe(0);
    expect(walkwayOut(1)).toBe(1);
    expect(walkwayOut(LAST_STATION)).toBe(1);
    let last = 0;
    for (let t = 0; t <= 1; t += 0.01) {
      expect(walkwayOut(t)).toBeGreaterThanOrEqual(last);
      last = walkwayOut(t);
    }
  });
});

describe("the journey's state", () => {
  it("tells React only when a station, the mode or the start changes, not on every pixel", () => {
    const journey = createJourneyStore();
    const listener = vi.fn();
    journey.subscribe(listener);
    journey.progress(0.01);
    expect(listener).not.toHaveBeenCalled();
    expect(journey.get()).toEqual({ mode: "scroll", active: 0, started: false });
    journey.progress(0.1);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(journey.get().started).toBe(true);
    for (let raw = 0.1; raw < 0.6; raw += 0.01) journey.progress(raw);
    expect(listener).toHaveBeenCalledTimes(1);
    journey.progress(0.7);
    expect(journey.get().active).toBe(1);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(journey.now.raw).toBe(0.7);
    expect(journey.now.t).toBe(journeyT(0.7));
    // Back at the entrance the far places stay built.
    journey.progress(0);
    expect(journey.get()).toMatchObject({ active: 0, started: true });
  });

  it("follows the page only on the scroll journey; a phone chooses a place directly", () => {
    const journey = createJourneyStore();
    journey.mode("select");
    journey.progress(3);
    expect(journey.now.t).toBe(0);
    expect(journey.get().active).toBe(0);
    journey.go(2);
    expect(journey.now.t).toBe(2);
    expect(journey.get()).toEqual({ mode: "select", active: 2, started: true });
    journey.go(99);
    expect(journey.get().active).toBe(LAST_STATION);
    journey.go(-5);
    expect(journey.get().active).toBe(0);
    // Without 3D there is nowhere for a camera to be.
    journey.go(4);
    journey.mode("list");
    expect(journey.now.t).toBe(0);
    expect(journey.get().active).toBe(0);
  });

  it("stops telling a listener that has left", () => {
    const journey = createJourneyStore();
    const listener = vi.fn();
    const leave = journey.subscribe(listener);
    leave();
    journey.progress(2);
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("arriving at a destination's page", () => {
  beforeEach(() => forgetArrival());

  it("swings in from the side you came from, and straight on from anywhere else", () => {
    expect(arrivalAt("friends")).toBe(0);
    expect(arrivalAt("library")).toBe(ARRIVAL_SWING);
    expect(arrivalAt("discover")).toBe(-ARRIVAL_SWING);
    expect(arrivalAt("discover")).toBe(0);
    expect(arrivalAt("friends")).toBe(ARRIVAL_SWING);
    expect(Math.abs(ARRIVAL_SWING)).toBeLessThan(0.6);
  });
});

describe("the page's layout and the journey's numbers", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  const root = readFileSync("src/features/universe/journey/journey-root.tsx", "utf8");

  it("agree on how tall the journey is and where each station sits", () => {
    expect(css).toContain(`+ ${LAST_STATION} * ${SLICE_SVH}svh)`);
    expect(css).toContain(`top: calc(var(--station) * ${SLICE_SVH}svh);`);
  });

  it("agree on which screens get the scroll journey", () => {
    const media = /JOURNEY_MEDIA = "([^"]+)"/.exec(root)?.[1];
    expect(media).toBe("(min-width: 768px) and (min-height: 40rem)");
    expect(css).toContain(`@media ${media} {`);
  });

  it("never take over scrolling: no scroll snapping, no wheel or touch handlers, one passive listener", () => {
    // The journey's own block of styles: it ends where the next stage's (the final scene) begins.
    const journeyCss = css.slice(css.indexOf("The camera journey"), css.indexOf("The final scene (redesign Stage 8"));
    expect(journeyCss.length).toBeGreaterThan(2000);
    expect(journeyCss).not.toMatch(/scroll-snap|overscroll-behavior|overflow:\s*hidden|touch-action/);
    expect(root).not.toMatch(/preventDefault|"wheel"|"touchmove"|scrollTo\(|scrollBy\(/);
    expect(root.match(/addEventListener\("scroll"/g)).toHaveLength(1);
    expect(root).toContain('addEventListener("scroll", onScroll, { passive: true })');
  });

  it("move the page only to finish a link's own jump: once on arrival, to the place the address names, and only from the very top", () => {
    // The two calls are inside one effect that reads the address first and gives up when it names no station.
    expect(root.match(/scrollIntoView\(/g)).toHaveLength(2);
    const arriving = root.slice(root.indexOf("// Arriving by a link"), root.indexOf("return (\n    <JourneyContext.Provider"));
    expect(arriving.match(/scrollIntoView\(/g)).toHaveLength(2);
    expect(arriving).toContain("const anchor = window.location.hash.slice(1);");
    expect(arriving).toContain("if (index <= 0 && !wayOut) return;");
    expect(arriving).toContain("else if (window.scrollY < 2) document.getElementById(anchor)?.scrollIntoView(");
    // It answers a change of layout, never a scroll.
    expect(arriving).toContain("}, [mode]);");
    expect(arriving).not.toMatch(/addEventListener|state\.active/);
  });

  it("show less motion as no motion", () => {
    const journeyCss = css.slice(css.indexOf("The camera journey"), css.indexOf("The final scene (redesign Stage 8"));
    const reduced = journeyCss.slice(journeyCss.lastIndexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toMatch(/\.journey \.journey-caption/);
    expect(reduced).toMatch(/transition: none !important/);
  });
});
