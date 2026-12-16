import type { RoomIdentity } from "./types";

/**
 * Where everything stands, and how far back the camera must be to see all of it. Pure numbers: no three.js,
 * no browser. Units are roughly metres; a room is about 6 across.
 */
export type Vec3 = readonly [number, number, number];

export interface UniverseLayout {
  readonly core: Vec3;
  readonly rooms: Readonly<Record<RoomIdentity, Vec3>>;
  /** Floating cover panels: position and turn (radians around the vertical axis). */
  readonly albums: readonly { readonly position: Vec3; readonly turn: number; readonly size: number }[];
  /** How much of the world must fit across and down the free part of the picture. */
  readonly spanWidth: number;
  readonly spanHeight: number;
  readonly target: Vec3;
}

/** Landscape screens: two rooms at the sides, one in front, the core behind and above. */
export const WIDE_LAYOUT: UniverseLayout = {
  core: [0, 1.85, -3.4],
  rooms: { midnight: [-7.3, -0.65, -0.1], lounge: [0, -2.3, 2.6], pulse: [7.3, -0.4, -0.7] },
  albums: [
    { position: [-4.1, 2.35, -4.2], turn: 0.42, size: 1.25 },
    { position: [4.25, 2.75, -5], turn: -0.38, size: 1.35 },
    { position: [-10.9, 2.2, -3.4], turn: 0.55, size: 1.1 },
    { position: [11.1, 2.55, -3.8], turn: -0.6, size: 1.05 },
    { position: [-4.35, -2.2, 1.7], turn: 0.5, size: 0.9 },
    { position: [4.4, -2.05, 1.5], turn: -0.5, size: 0.95 },
  ],
  spanWidth: 21.2,
  spanHeight: 9.5,
  target: [0, -0.45, 0],
};

/** Portrait screens (tablets held upright, the phone still picture): the rooms move closer together. */
export const TALL_LAYOUT: UniverseLayout = {
  core: [0, 2.1, -3],
  rooms: { midnight: [-3.55, -1.2, -0.3], lounge: [0, -5.1, 2.6], pulse: [3.55, -1.0, -0.9] },
  albums: [
    { position: [-4.3, 2.9, -4.2], turn: 0.45, size: 1.15 },
    { position: [4.4, 3.1, -4.8], turn: -0.42, size: 1.2 },
    { position: [-4.6, -4.2, 0.6], turn: 0.5, size: 0.85 },
    { position: [4.6, -4.0, 0.4], turn: -0.5, size: 0.9 },
  ],
  spanWidth: 14.2,
  spanHeight: 13,
  target: [0, -1.1, 0],
};

/** One room filling the header of its own page. Every room sits at the centre: only one is drawn. */
export const STAGE_LAYOUT: UniverseLayout = {
  core: [0, 40, -60],
  rooms: { midnight: [0, 0, 0], lounge: [0, 0, 0], pulse: [0, 0, 0] },
  albums: [],
  spanWidth: 7.8,
  spanHeight: 6.3,
  target: [0, 0.95, 0],
};

/** A destination (Discover, Friends, Library) in the band under its page's heading: framed closer than a room. */
export const DESTINATION_LAYOUT: UniverseLayout = { ...STAGE_LAYOUT, spanWidth: 8.4, spanHeight: 5.1, target: [0, 1.3, 0] };

export const TALL_BELOW_ASPECT = 1.05;

export function layoutFor(aspect: number): UniverseLayout {
  return aspect < TALL_BELOW_ASPECT ? TALL_LAYOUT : WIDE_LAYOUT;
}

export const CAMERA_FOV = 32;
/** The camera looks slightly down on the universe. */
export const CAMERA_PITCH = 0.285;

/**
 * How far the camera stands. `freeTop` is the share of the picture's height taken by the headline; the
 * universe has to fit underneath it.
 */
export function cameraDistance(layout: UniverseLayout, aspect: number, freeTop: number): number {
  const tan = Math.tan(((CAMERA_FOV / 2) * Math.PI) / 180);
  const forWidth = layout.spanWidth / (2 * tan * Math.max(aspect, 0.2));
  const forHeight = layout.spanHeight / (2 * tan * Math.max(1 - freeTop, 0.3));
  return Math.max(forWidth, forHeight);
}

export interface CameraPose {
  readonly position: Vec3;
  readonly target: Vec3;
}

/**
 * Where the camera stands and looks, from numbers alone. The base framing comes from the layout; a small tilt
 * (the mouse) and a lean toward one room (`focus`) are added on top. The later scroll journey can supply a
 * different base and keep the same two additions.
 */
export function cameraPose({
  layout,
  aspect,
  covered,
  approach = 1,
  yaw = 0,
  pitch = 0,
  focus,
}: {
  layout: UniverseLayout;
  aspect: number;
  covered: number;
  approach?: number;
  yaw?: number;
  pitch?: number;
  focus?: { at: Vec3; amount: number };
}): CameraPose {
  const amount = focus?.amount ?? 0;
  const lean = (index: 0 | 1 | 2) => layout.target[index] + ((focus?.at[index] ?? layout.target[index]) - layout.target[index]) * amount;
  const target: Vec3 = [lean(0), lean(1), lean(2)];
  const distance = cameraDistance(layout, aspect, covered) * approach * (1 - 0.36 * amount);
  const tilt = CAMERA_PITCH + pitch;
  return {
    target,
    position: [target[0] + Math.sin(yaw) * Math.cos(tilt) * distance, target[1] + Math.sin(tilt) * distance, target[2] + Math.cos(yaw) * Math.cos(tilt) * distance],
  };
}

/** Moves toward a target, halving the gap every `halfLife` seconds, at any frame rate. */
export function damp(current: number, target: number, delta: number, halfLife: number): number {
  return target + (current - target) * Math.pow(2, -delta / halfLife);
}

/** Positions on a circle, the first at the far side (facing the camera), going clockwise. */
export function circlePositions(count: number, radius: number, turn = 0): { x: number; z: number; angle: number }[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = Math.PI + turn + (i / Math.max(count, 1)) * Math.PI * 2;
    return { x: Math.sin(angle) * radius, z: Math.cos(angle) * radius, angle };
  });
}
