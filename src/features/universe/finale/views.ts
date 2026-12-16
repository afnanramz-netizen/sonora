import type { Framing } from "../journey/views";
import type { UniverseLayout, Vec3 } from "../layout";

/**
 * The final scene: where its things stand and how the camera arrives. Pure numbers.
 *
 * The sound sculpture floats over the middle of a round platform; the power control stands at the platform's
 * front edge, between the sculpture and the visitor.
 */
export const SCULPTURE_AT: Vec3 = [0, 2.5, 0];
export const SPHERE_RADIUS = 1.2;
/** The concentric rings: radius, height of the band, its own tilt (radians round x and z) and how fast it turns. */
export const RINGS = [
  { radius: 1.62, band: 0.2, tilt: [0.5, -0.22], turn: 0.11, ticks: 0 },
  { radius: 2.02, band: 0.13, tilt: [-0.62, 0.3], turn: -0.08, ticks: 72 },
  { radius: 2.46, band: 0.24, tilt: [0.86, 0.16], turn: 0.06, ticks: 0 },
  { radius: 2.92, band: 0.1, tilt: [-0.3, -0.58], turn: -0.045, ticks: 120 },
] as const;
export const PLATFORM_RADIUS = 4.2;
/** The power control: where its dial is, and how far it leans back towards the visitor. */
export const CONTROL_AT: Vec3 = [0, 0.5, 4.02];
export const CONTROL_LEAN = -0.42;
export const CONTROL_RADIUS = 0.3;

/** Everything stands at the middle: the shared canvas needs a layout, and this scene has no rooms. */
export const FINALE_LAYOUT: UniverseLayout = {
  core: [0, 40, -60],
  rooms: { midnight: [0, 0, 0], lounge: [0, 0, 0], pulse: [0, 0, 0] },
  albums: [],
  spanWidth: 10.4,
  spanHeight: 6.6,
  target: [0, 1.75, 0.6],
};

/** What the site's header covers (CSS pixels), and the room the brand's words need until they have been measured. */
const HEADER = 80;
export const WORDS_BELOW = 250;

/**
 * The two views of the arrival, for the shared camera. The first is where the journey's closing view left off:
 * high and far back, looking down. The second is the view at rest: level with the sculpture, the platform's edge
 * and the power control in front. `below` is the height of the brand's words at the foot of the scene (CSS
 * pixels): the scene is fitted above them.
 */
export function finaleFramings(tall: boolean, below = WORDS_BELOW): readonly Framing[] {
  const header = HEADER;
  return [
    { target: [0, 1.1, 0], spanWidth: tall ? 15 : 25, spanHeight: tall ? 21 : 15, heading: 0, tilt: tall ? 0.44 : 0.54, shift: 0, top: 0, bottom: 0, clearTop: header, clearBottom: 0, clearRight: 0, lens: 1 },
    { target: tall ? [0, 1.95, 0.4] : FINALE_LAYOUT.target, spanWidth: tall ? 8.8 : FINALE_LAYOUT.spanWidth, spanHeight: tall ? 8.4 : FINALE_LAYOUT.spanHeight, heading: 0, tilt: 0.105, shift: 0, top: 0, bottom: 0, clearTop: header, clearBottom: below, clearRight: 0, lens: 1 },
  ];
}

/**
 * How far the final scene has arrived on screen: 0 as its top edge comes up from the bottom of the window, 1 once
 * it nearly fills it. `top` and `height` are the scene's own box, `screen` the window's height.
 */
export function arrival(top: number, height: number, screen: number): number {
  if (height <= 0 || screen <= 0) return 1;
  return Math.min(Math.max((screen - top) / (Math.min(height, screen) * 0.92), 0), 1);
}
