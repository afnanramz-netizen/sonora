import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { previewFor } from "@/features/universe/components/preview-card";
import { EXAMPLE_ROOMS } from "@/features/universe/examples";
import { magneticOffset } from "@/features/universe/interaction/magnetic";
import { createRotation, DRAG_THRESHOLD, move, press, release, reset, ROOM_LIMIT, step, turnBy } from "@/features/universe/interaction/rotation";
import { activeRoom, createInteractionStore } from "@/features/universe/interaction/store";
import { choose, cursorLabel, sameTarget, targetName, type Target } from "@/features/universe/interaction/targets";
import { cameraPose, WIDE_LAYOUT } from "@/features/universe/layout";
import { UniverseProvider } from "@/features/universe/hooks/use-interaction";
import { UniverseRoomsProvider } from "@/features/universe/hooks/use-universe-rooms";
import { environmentViews, INITIAL_ROOMS, scenesFor, type RoomsState } from "@/features/universe/rooms/adapter";
import { RoomSelector } from "@/features/universe/components/room-selector";

const room = (id: "midnight" | "pulse"): Target => ({ kind: "room", room: id });
const person = (id: "midnight" | "pulse", index = 0): Target => ({ kind: "person", room: id, index });

describe("what the pointer means", () => {
  it("prefers a listener or a cover over the roomy volume round them", () => {
    expect(choose([{ target: room("midnight"), distance: 10 }, { target: person("midnight"), distance: 12 }])).toEqual(person("midnight"));
    expect(choose([{ target: room("midnight"), distance: 10 }, { target: { kind: "album", index: 2 }, distance: 14 }])).toEqual({ kind: "album", index: 2 });
  });

  it("does not pick a listener of another room hidden behind the one pointed at", () => {
    expect(choose([{ target: room("midnight"), distance: 10 }, { target: person("pulse"), distance: 15 }])).toEqual(room("midnight"));
    // ...but one standing in front of that room is fair game.
    expect(choose([{ target: room("midnight"), distance: 10 }, { target: person("pulse"), distance: 8 }])).toEqual(person("pulse"));
  });

  it("takes the nearest of equals, and nothing when there is nothing", () => {
    expect(choose([{ target: room("pulse"), distance: 9 }, { target: room("midnight"), distance: 7 }])).toEqual(room("midnight"));
    expect(choose([])).toBeNull();
    expect(sameTarget(person("pulse", 1), person("pulse", 2))).toBe(false);
    expect(targetName(person("pulse", 1))).toBe("person:pulse:1");
  });

  it("says what a click or drag would do, and offers a profile only to someone who has one", () => {
    const state = { selected: null, dragging: false } as const;
    expect(cursorLabel({ ...state, hover: room("midnight") })).toBe("Explore room");
    expect(cursorLabel({ ...state, hover: room("midnight"), selected: "midnight" })).toBe("Drag to rotate");
    expect(cursorLabel({ ...state, hover: { kind: "album", index: 0 } })).toBe("Discover");
    expect(cursorLabel({ ...state, hover: { kind: "core" } })).toBe("Drag to rotate");
    expect(cursorLabel({ ...state, hover: person("midnight"), person: EXAMPLE_ROOMS[0].people[0] })).toBe("Preview");
    expect(cursorLabel({ ...state, hover: person("midnight"), person: { id: "1", name: "A", username: "a_user", avatarUrl: null } })).toBe("View profile");
    expect(cursorLabel({ ...state, hover: null })).toBe("");
  });
});

describe("the preview words", () => {
  const guest: RoomsState = { ...INITIAL_ROOMS, viewer: "guest" };
  const words = (target: Target, state: RoomsState = guest) => previewFor(target, scenesFor(state), environmentViews(state));

  it("calls a guest's figure a placeholder, with no name, activity or presence", () => {
    const preview = words(person("midnight", 2))!;
    expect(preview.title).toBe("Listener place 3");
    expect(preview.note).toBe("A placeholder, not a real person.");
    expect(preview.person).toBeUndefined();
    expect(JSON.stringify(preview)).not.toMatch(/online|listening|playing/i);
  });

  it("tells a guest to sign in, and says nothing about covers that is not true", () => {
    expect(words(room("midnight"))).toMatchObject({ title: "Midnight Sessions", eyebrow: "Sign in to see rooms" });
    expect(words({ kind: "core" })).toBeNull();
    expect(words({ kind: "album", index: 0 })!.note).toContain("No real track");
  });
});

describe("dragging", () => {
  it("is a click until the pointer has clearly moved", () => {
    const rotation = createRotation();
    const hold = press(rotation, 100, 100, 0);
    expect(move(rotation, hold, 100 + DRAG_THRESHOLD - 1, 100, 10)).toBe("pending");
    expect(release(rotation, hold, 20, true)).toBe("click");
    expect(rotation.angle).toBe(0);
  });

  it("turns sideways, stops at the limit, and leaves vertical movement to the page", () => {
    const rotation = createRotation();
    const hold = press(rotation, 0, 0, 0);
    expect(move(rotation, hold, 60, 4, 16)).toBe("drag");
    expect(rotation.angle).toBeGreaterThan(0.3);
    move(rotation, hold, 2000, 4, 32);
    expect(rotation.angle).toBe(ROOM_LIMIT);

    const other = createRotation();
    const scroll = press(other, 0, 0, 0);
    expect(move(other, scroll, 3, 40, 16)).toBe("scroll");
    expect(move(other, scroll, 80, 90, 32)).toBe("scroll");
    expect(release(other, scroll, 48, true)).toBe("none");
    expect(other.angle).toBe(0);
  });

  it("keeps spinning after a flick, dies away, and not at all when less motion is wanted or the hand rested", () => {
    const flick = (inertia: boolean, restFor = 0) => {
      const rotation = createRotation();
      const hold = press(rotation, 0, 0, 0);
      // Gentle, so the spin runs out before it reaches the limit.
      move(rotation, hold, 8, 0, 16);
      move(rotation, hold, 11, 0, 32);
      release(rotation, hold, 33 + restFor, inertia);
      return rotation;
    };
    const rotation = flick(true);
    const at = rotation.angle;
    let frames = 0;
    while (step(rotation, 1 / 60) && frames < 600) frames += 1;
    expect(rotation.angle).toBeGreaterThan(at);
    expect(frames).toBeGreaterThan(10);
    expect(frames).toBeLessThan(600);
    expect(flick(false).velocity).toBe(0);
    expect(flick(true, 200).velocity).toBe(0);
  });

  it("comes home on Reset, at once or easing, and the core takes the short way round", () => {
    const rotation = createRotation();
    turnBy(rotation, 5);
    expect(rotation.angle).toBe(ROOM_LIMIT);
    reset(rotation, false);
    for (let i = 0; i < 200; i++) step(rotation, 1 / 60);
    expect(rotation.angle).toBe(0);
    turnBy(rotation, 0.3);
    reset(rotation, true);
    expect(rotation.angle).toBe(0);

    const core = createRotation(Number.POSITIVE_INFINITY);
    turnBy(core, Math.PI * 4 + 0.5);
    reset(core, false);
    step(core, 1 / 60);
    expect(Math.abs(core.angle)).toBeLessThan(0.5);
  });
});

describe("shared state, magnetic pull and camera", () => {
  it("tells listeners only when something changes, and wakes one room at a time", () => {
    const store = createInteractionStore();
    let calls = 0;
    store.subscribe(() => (calls += 1));
    store.hover(room("pulse"));
    store.hover(room("pulse"));
    expect(calls).toBe(1);
    expect(activeRoom(store.get())).toBe("pulse");
    store.hover(null);
    store.select("midnight");
    expect(activeRoom(store.get())).toBe("midnight");
    expect(store.pulses.midnight).toBeGreaterThan(0);
  });

  it("leans a button a few pixels toward a near pointer and ignores a far one", () => {
    expect(magneticOffset(0, 0, 80, 24)).toEqual({ x: 0, y: 0 });
    const near = magneticOffset(95, 0, 80, 24);
    expect(near.x).toBeGreaterThan(0);
    expect(near.x).toBeLessThanOrEqual(6);
    expect(magneticOffset(200, 0, 80, 24)).toEqual({ x: 0, y: 0 });
    for (const dx of [-500, -90, 90, 500]) expect(Math.abs(magneticOffset(dx, 0, 80, 24).x)).toBeLessThanOrEqual(6);
  });

  it("keeps the base framing with no tilt or lean, and comes closer when leaning toward a room", () => {
    const base = cameraPose({ layout: WIDE_LAYOUT, aspect: 1.6, covered: 0.3 });
    expect(base.target).toEqual(WIDE_LAYOUT.target);
    const leaned = cameraPose({ layout: WIDE_LAYOUT, aspect: 1.6, covered: 0.3, focus: { at: WIDE_LAYOUT.rooms.midnight, amount: 0.48 } });
    expect(leaned.target[0]).toBeLessThan(base.target[0]);
    const away = (pose: typeof base) => Math.hypot(pose.position[0] - pose.target[0], pose.position[1] - pose.target[1], pose.position[2] - pose.target[2]);
    expect(away(leaned)).toBeLessThan(away(base));
  });
});

describe("reaching the universe without a mouse", () => {
  it("renders a real button for each environment, claiming nothing before the viewer is known", () => {
    const html = renderToStaticMarkup(createElement(UniverseProvider, null, createElement(UniverseRoomsProvider, null, createElement(RoomSelector))));
    expect(html.match(/<button/g)).toHaveLength(3);
    for (const entry of EXAMPLE_ROOMS) expect(html).toContain(entry.name);
    // Before anyone is known to be signed in, nothing is claimed about what is inside.
    expect(html.match(/Listening rooms<\/span>/g)).toHaveLength(3);
    expect(html).toContain('aria-expanded="false"');
  });

  it("hides the system pointer only while the custom one is shown", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css.match(/cursor: none/g)).toHaveLength(1);
    expect(css).toContain('html[data-universe-cursor="on"]');
  });
});
