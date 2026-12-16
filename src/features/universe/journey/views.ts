import { CAMERA_FOV, CAMERA_PITCH, type CameraPose, type UniverseLayout, type Vec3 } from "../layout";
import { clamp01, ease, LAST_STATION, PLACE_STATION, type PlaceId } from "./stations";

/**
 * Where the camera stands for each station of the journey, and where the journey's places stand in the world. Pure
 * numbers: no three.js, no browser. Only the 3D scene uses this, so a phone showing the still picture never
 * downloads it (stations.ts holds what every device needs).
 */

const mix = (a: number, b: number, amount: number) => a + (b - a) * amount;

/**
 * Where the three places stand, behind the rooms, and from which side each is seen. Upright screens see less to the
 * sides, so they stand closer in. The sides are chosen so that no view looks straight into the reflection of the
 * scene's back light on a glossy floor (which would white out the picture), and so that an upright screen, whose
 * camera has to stand further back, never looks at a place through the ring on its walkway or past another place:
 * there Friends, the furthest, is seen from well round its side, because from nearer the front the camera would
 * stand right behind Discover and look at Friends between its pillars.
 */
export function placesFor(tall: boolean): Readonly<Record<PlaceId, { position: Vec3; heading: number }>> {
  return tall
    ? { discover: { position: [8.6, 0.4, -21], heading: 0.25 }, friends: { position: [0, -1.2, -34], heading: 1.2 }, library: { position: [-8.6, 0.4, -21], heading: 0.3 } }
    : { discover: { position: [22, 0.4, -17], heading: 0.35 }, friends: { position: [0, -1.2, -36], heading: 0 }, library: { position: [-22, 0.4, -17], heading: 0.42 } };
}

/** One station's view: what to fit in the picture, from which side, and how much room the page's words need. */
export interface Framing {
  readonly target: Vec3;
  readonly spanWidth: number;
  readonly spanHeight: number;
  /** Which way round the subject the camera stands (radians; 0 = in front) and how far it looks down. */
  readonly heading: number;
  readonly tilt: number;
  /** Moves the scene sideways in the picture, as a share of its width, to leave room for words beside it. */
  readonly shift: number;
  /** How much of the hero's own headline (top) and room names (bottom) still count: 1 at the entrance, 0 later. */
  readonly top: number;
  readonly bottom: number;
  /** How much of the screen, in CSS pixels from its top and bottom edge, a station's words (and the site's header) need. */
  readonly clearTop: number;
  readonly clearBottom: number;
  /** How much of the screen's right edge, in CSS pixels, the journey's list needs kept clear (0 = it may lie over the scene's edge). */
  readonly clearRight: number;
  /** How far the lens may widen when the camera cannot stand back far enough to hold the view's width (1 = never). */
  readonly lens: number;
}

/** What the site's header covers, and what a station's words above or below the scene need (CSS pixels). */
export const HEADER_CLEAR = 80;
export const WORDS_ABOVE = 300;
export const WORDS_BELOW = 270;
/** What the journey's list at the right edge covers, with its margin (CSS pixels). */
export const LIST_CLEAR = 150;
/** The most the lens widens (the closing view on a screen much narrower than 16:9). */
export const WIDEST_LENS = 1.5;

/**
 * The seven views, for this arrangement of the rooms. `overlaid` says whether the stations' words lie over the
 * picture (the scroll journey) or under it as a list (a phone), where the picture needs no room kept clear.
 */
export function framings(layout: UniverseLayout, tall: boolean, overlaid = true): readonly Framing[] {
  const places = placesFor(tall);
  const room = layout.rooms.midnight;
  const aside = tall ? 0 : 0.17;
  const header = overlaid ? HEADER_CLEAR : 0;
  const above = overlaid ? WORDS_ABOVE : 0;
  const below = tall && overlaid ? WORDS_BELOW : 0;
  const place = (id: PlaceId): Framing => ({
    target: [places[id].position[0], places[id].position[1] + 1.35, places[id].position[2]],
    spanWidth: tall ? 9.4 : 13.5,
    spanHeight: tall ? 6.2 : 7.4,
    heading: places[id].heading,
    tilt: 0.22,
    shift: aside,
    top: 0,
    bottom: 0,
    clearTop: header,
    clearBottom: below,
    clearRight: 0,
    lens: 1,
  });
  return [
    { target: layout.target, spanWidth: layout.spanWidth, spanHeight: layout.spanHeight, heading: 0, tilt: CAMERA_PITCH, shift: 0, top: 1, bottom: 1, clearTop: 0, clearBottom: 0, clearRight: 0, lens: 1 },
    { target: [layout.target[0], layout.target[1] - 0.15, layout.target[2] + 0.5], spanWidth: layout.spanWidth * 0.9, spanHeight: layout.spanHeight * 0.92, heading: tall ? 0.06 : 0.14, tilt: 0.215, shift: 0, top: 0, bottom: 1, clearTop: above, clearBottom: 0, clearRight: 0, lens: 1 },
    place("discover"),
    place("friends"),
    place("library"),
    { target: [room[0], room[1] + 0.95, room[2]], spanWidth: tall ? 8.2 : 10, spanHeight: tall ? 6.4 : 7.2, heading: tall ? 0.2 : 0.45, tilt: 0.22, shift: aside, top: 0, bottom: 0, clearTop: header, clearBottom: below, clearRight: 0, lens: 1 },
    // The closing view holds the whole world: its three places must fit beside the journey's list. On a screen
    // narrower than 16:9 the camera cannot stand back far enough for that, so there the lens widens instead.
    { target: tall ? [0, -2.4, -9] : [0, -0.6, -9], spanWidth: tall ? 22.5 : 52, spanHeight: tall ? 34 : 30, heading: 0, tilt: tall ? 0.44 : 0.54, shift: 0, top: 0, bottom: 0, clearTop: above, clearBottom: 0, clearRight: overlaid ? LIST_CLEAR : 0, lens: WIDEST_LENS },
  ];
}

/** Between two subjects that stand apart, the camera pulls back by this share of the gap, so both stay in the picture. */
export const PULL_BACK = 0.62;

/**
 * The view part of the way between two stations. Every number moves together, so the path is one smooth curve.
 * Travelling between two subjects that stand far apart, the camera also draws back in the middle of the way and
 * closes in again: you see where you came from and where you are going, never empty space.
 */
export function framingAt(list: readonly Framing[], t: number): Framing {
  const bounded = Math.min(Math.max(t, 0), list.length - 1);
  const index = Math.min(Math.floor(bounded), list.length - 2);
  const a = list[index]!;
  const b = list[index + 1]!;
  const amount = bounded - index;
  const each = (pick: (framing: Framing) => number) => mix(pick(a), pick(b), amount);
  const apart = Math.hypot(b.target[0] - a.target[0], b.target[2] - a.target[2]);
  const back = apart * PULL_BACK * Math.sin(Math.PI * amount);
  return {
    target: [each((f) => f.target[0]), each((f) => f.target[1]), each((f) => f.target[2])],
    spanWidth: each((f) => f.spanWidth) + back,
    spanHeight: each((f) => f.spanHeight) + back * 0.45,
    heading: each((f) => f.heading),
    tilt: each((f) => f.tilt),
    shift: each((f) => f.shift),
    top: each((f) => f.top),
    bottom: each((f) => f.bottom),
    clearTop: each((f) => f.clearTop),
    clearBottom: each((f) => f.clearBottom),
    clearRight: each((f) => f.clearRight),
    lens: each((f) => f.lens),
  };
}

/** The camera never stands further away than this, so it stays inside the sky. */
export const FARTHEST = 60;

export interface JourneyView extends CameraPose {
  /** Share of the picture's height covered above and below, after the hero's own words have faded. */
  readonly coveredTop: number;
  readonly coveredBottom: number;
  readonly shift: number;
  /** The lens: the camera's vertical field of view, in degrees. */
  readonly fov: number;
}

/** What is known about the picture on the page: shares of its height, and CSS pixels. */
export interface Measured {
  /** Share of the picture covered by the hero's headline and by its room names, at the entrance. */
  readonly top: number;
  readonly bottom: number;
  /** The picture's height, and how much of its top is out of view above the screen (a window shorter than the hero). */
  readonly height: number;
  readonly hidden: number;
}

/**
 * Where the camera stands for a view. `yaw` and `pitch` are the small extras the mouse adds; `approach` is the
 * gentle move in at the start. The scene is fitted into what is left of the picture once the hero's own words
 * (at the entrance), the station's words and anything out of view above the screen are taken off.
 */
export function journeyView(framing: Framing, aspect: number, measured: Measured, extras: { approach?: number; yaw?: number; pitch?: number } = {}): JourneyView {
  const height = measured.height > 0 ? measured.height : 900;
  const coveredTop = measured.top * framing.top + (framing.clearTop + measured.hidden * (1 - framing.top)) / height;
  const coveredBottom = measured.bottom * framing.bottom + framing.clearBottom / height;
  const covered = Math.min(coveredTop + coveredBottom, 0.7);
  const tan = Math.tan(((CAMERA_FOV / 2) * Math.PI) / 180);
  const coveredRight = Math.min(framing.clearRight / Math.max(height * aspect, 1), 0.3);
  const forWidth = framing.spanWidth / (2 * tan * Math.max(aspect, 0.2) * (1 - coveredRight));
  const forHeight = framing.spanHeight / (2 * tan * Math.max(1 - covered, 0.3));
  const distance = Math.min(Math.max(forWidth, forHeight), FARTHEST) * (extras.approach ?? 1);
  // Where the view is too wide to hold from inside the sky, the lens widens instead (only views that allow it).
  const widen = Math.min(Math.max(forWidth / FARTHEST, 1), Math.max(framing.lens, 1));
  const fov = widen === 1 ? CAMERA_FOV : (2 * Math.atan(tan * widen) * 180) / Math.PI;
  const around = framing.heading + (extras.yaw ?? 0);
  const down = framing.tilt + (extras.pitch ?? 0);
  return {
    target: framing.target,
    position: [framing.target[0] + Math.sin(around) * Math.cos(down) * distance, framing.target[1] + Math.sin(down) * distance, framing.target[2] + Math.cos(around) * Math.cos(down) * distance],
    coveredTop,
    coveredBottom,
    // Centred in what the list leaves free.
    shift: framing.shift - coveredRight / 2,
    fov,
  };
}

/**
 * How far the walkways have extended from the rooms (0 = not there, 1 = all the way), for a point of the journey.
 * Nothing at the entrance; fully out by the time the camera reaches the rooms.
 */
export function walkwayOut(t: number): number {
  return ease(clamp01((t - 0.1) / 0.75));
}

/** Is a place worth drawing from this point of the journey? Near its own station, and in the closing wide view. */
export function placeInSight(place: PlaceId, t: number): boolean {
  return Math.abs(t - PLACE_STATION[place]) < 1.6 || t > LAST_STATION - 0.75;
}
