/**
 * When the 3D scenes are worth loading at all. They are an enhancement: the page
 * is complete with the still poster, so the safe default is "no" for anything
 * that is not clearly a capable, mouse-driven device on a decent connection.
 *
 * Why phones and tablets get the still picture: the scene pulls in about 1 MB of
 * extra code (Three.js) and asks the phone's graphics chip for reflective, physical
 * materials. On a slow connection or a phone with little free memory that can leave
 * a page that is visible but unresponsive, and a page that does not respond is worse
 * than a page without a 3D picture. Pure functions: no browser access, easy to test.
 */

/** Connection types (from the browser's network hint) too slow for an extra megabyte of code. */
const SLOW_CONNECTIONS: readonly string[] = ["slow-2g", "2g", "3g"];

export function isSlowConnection(effectiveType: string | undefined | null): boolean {
  return typeof effectiveType === "string" && SLOW_CONNECTIONS.includes(effectiveType);
}

export interface SceneDevice {
  /** The browser can create a WebGL context. */
  readonly webgl: boolean;
  /** The visitor asked to save data, or the connection is slow. */
  readonly saveData: boolean;
  /** A phone-sized screen. */
  readonly mobile: boolean;
  /** A mouse or trackpad is the main pointer. */
  readonly finePointer: boolean;
}

/** Load the 3D scene only on a capable desktop-style device on a decent connection. */
export function shouldLoad3D(device: SceneDevice): boolean {
  return device.webgl && !device.saveData && !device.mobile && device.finePointer;
}
