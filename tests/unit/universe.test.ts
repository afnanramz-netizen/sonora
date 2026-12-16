import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { EXAMPLE_ROOMS } from "@/features/universe/examples";
import { cameraDistance, circlePositions, damp, layoutFor, TALL_LAYOUT, WIDE_LAYOUT } from "@/features/universe/layout";
import { isSoftwareRenderer, mayAskFor3D, universeTier, type UniverseDevice } from "@/features/universe/quality";

const laptop: UniverseDevice = { webgl: true, saveData: false, mobile: false, finePointer: true, software: false };

describe("which version of the universe a device gets", () => {
  it("gives a mouse-driven computer everything and a touch tablet the simpler light", () => {
    expect(universeTier(laptop)).toBe("full");
    expect(universeTier({ ...laptop, finePointer: false })).toBe("lite");
  });

  it("gives a phone, a data saver and a computer without a graphics chip the still picture, until they ask", () => {
    for (const device of [{ ...laptop, mobile: true }, { ...laptop, saveData: true }, { ...laptop, software: true }]) {
      expect(universeTier(device)).toBe("still");
      expect(mayAskFor3D(device)).toBe(true);
      expect(universeTier(device, true)).toBe("lite");
    }
  });

  it("never offers 3D to a browser that cannot draw it", () => {
    const none = { ...laptop, webgl: false, mobile: true };
    expect(universeTier(none, true)).toBe("still");
    expect(mayAskFor3D(none)).toBe(false);
    expect(mayAskFor3D(laptop)).toBe(false);
  });

  it("knows a processor pretending to be a graphics chip by its name", () => {
    expect(isSoftwareRenderer("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)")).toBe(true);
    expect(isSoftwareRenderer("llvmpipe (LLVM 15.0.7, 256 bits)")).toBe(true);
    expect(isSoftwareRenderer("Microsoft Basic Render Driver")).toBe(true);
    expect(isSoftwareRenderer("ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)")).toBe(false);
  });
});

describe("the layout and the camera", () => {
  it("moves the rooms closer together on upright screens", () => {
    expect(layoutFor(16 / 9)).toBe(WIDE_LAYOUT);
    expect(layoutFor(4 / 5)).toBe(TALL_LAYOUT);
    expect(Math.abs(TALL_LAYOUT.rooms.midnight[0])).toBeLessThan(Math.abs(WIDE_LAYOUT.rooms.midnight[0]));
  });

  it("stands far enough back to fit the width, and further when text covers part of the picture", () => {
    const tan = Math.tan((16 * Math.PI) / 180);
    const open = cameraDistance(WIDE_LAYOUT, 1.6, 0);
    expect(2 * open * tan * 1.6).toBeGreaterThanOrEqual(WIDE_LAYOUT.spanWidth - 1e-9);
    expect(cameraDistance(WIDE_LAYOUT, 1.6, 0.45)).toBeGreaterThan(open);
    // Text covering nearly everything must not push the camera to infinity.
    expect(cameraDistance(WIDE_LAYOUT, 1.6, 0.99)).toBeCloseTo(cameraDistance(WIDE_LAYOUT, 1.6, 0.7), 8);
  });

  it("eases the same way at any frame rate", () => {
    const once = damp(0, 10, 0.2, 0.1);
    const twice = damp(damp(0, 10, 0.1, 0.1), 10, 0.1, 0.1);
    expect(twice).toBeCloseTo(once, 10);
    expect(damp(0, 10, 0.1, 0.1)).toBeCloseTo(5, 10);
  });

  it("places a circle of listeners evenly, the first one on the far side", () => {
    const places = circlePositions(4, 2);
    expect(places).toHaveLength(4);
    expect(places[0]!.x).toBeCloseTo(0);
    expect(places[0]!.z).toBeCloseTo(-2);
    for (const place of places) expect(Math.hypot(place.x, place.z)).toBeCloseTo(2);
    expect(circlePositions(0, 2)).toEqual([]);
  });
});

describe("the example rooms claim nothing", () => {
  it("are three different rooms, each marked as an example", () => {
    expect(new Set(EXAMPLE_ROOMS.map((room) => room.identity)).size).toBe(3);
    for (const room of EXAMPLE_ROOMS) expect(room.example).toBe(true);
  });

  it("have no counts and no named, pictured or addressable people", () => {
    for (const room of EXAMPLE_ROOMS) {
      expect(room.listeningNow).toBeNull();
      expect(room.members).toBeNull();
      expect(room.people.length).toBeGreaterThan(2);
      for (const person of room.people) expect([person.name, person.username, person.avatarUrl]).toEqual([null, null, null]);
    }
  });
});

function sources(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    return statSync(path).isDirectory() ? sources(path) : /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("the 3D stays apart from the app", () => {
  it("never reaches for the database, secrets, cookies or provider artwork", () => {
    const files = [...sources("src/components/three/universe"), ...sources("src/features/universe")];
    expect(files.length).toBeGreaterThan(20);
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      expect(text, file).not.toMatch(/from "(@\/lib\/supabase|@\/config\/env\.server|server-only|next\/headers)/);
      expect(text, file).not.toMatch(/scdn\.co|ytimg\.com|useLoader|TextureLoader/);
    }
  });

  it("has small still pictures for phones and for browsers without 3D", () => {
    for (const file of ["public/universe/universe-wide.webp", "public/universe/universe-tall.webp"]) {
      const size = statSync(file).size;
      expect(size, file).toBeGreaterThan(10_000);
      expect(size, file).toBeLessThan(100_000);
    }
  });
});
