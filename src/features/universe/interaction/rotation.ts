import { damp } from "../layout";

/**
 * Turning a room (or the music core) by dragging. Pure numbers, so it can be tested: a press becomes a drag
 * only once it has clearly moved sideways; a mostly vertical movement is left to the page's scrolling; letting go
 * leaves a little spin that dies away.
 */
export const DRAG_THRESHOLD = 6;
export const ROOM_LIMIT = 0.8;
const RADIANS_PER_PIXEL = 0.0075;

export interface Rotation {
  angle: number;
  /** Radians per second, after letting go. */
  velocity: number;
  /** Easing back to the front. */
  returning: boolean;
  readonly limit: number;
}

export function createRotation(limit = ROOM_LIMIT): Rotation {
  return { angle: 0, velocity: 0, returning: false, limit };
}

export interface Press {
  readonly x: number;
  readonly y: number;
  readonly startAngle: number;
  lastX: number;
  lastTime: number;
  /** "pending" until it is clear what the movement means. */
  kind: "pending" | "drag" | "scroll";
}

export function press(rotation: Rotation, x: number, y: number, time: number): Press {
  rotation.velocity = 0;
  rotation.returning = false;
  return { x, y, startAngle: rotation.angle, lastX: x, lastTime: time, kind: "pending" };
}

const clamp = (value: number, limit: number) => Math.min(limit, Math.max(-limit, value));

export function move(rotation: Rotation, hold: Press, x: number, y: number, time: number): Press["kind"] {
  const dx = x - hold.x;
  const dy = y - hold.y;
  if (hold.kind === "pending" && Math.hypot(dx, dy) > DRAG_THRESHOLD) hold.kind = Math.abs(dx) >= Math.abs(dy) ? "drag" : "scroll";
  if (hold.kind === "drag") {
    const seconds = Math.max((time - hold.lastTime) / 1000, 1 / 240);
    rotation.angle = clamp(hold.startAngle + dx * RADIANS_PER_PIXEL, rotation.limit);
    rotation.velocity = clamp(((x - hold.lastX) * RADIANS_PER_PIXEL) / seconds, 4);
  }
  hold.lastX = x;
  hold.lastTime = time;
  return hold.kind;
}

/** A press that never moved is a click. */
export function release(rotation: Rotation, hold: Press, time: number, inertia: boolean): "click" | "drag" | "none" {
  if (hold.kind === "pending") return "click";
  if (hold.kind === "scroll") return "none";
  // A pointer that rested before letting go should not throw the room.
  if (!inertia || time - hold.lastTime > 90) rotation.velocity = 0;
  return "drag";
}

export function turnBy(rotation: Rotation, radians: number): void {
  rotation.velocity = 0;
  rotation.returning = false;
  rotation.angle = clamp(rotation.angle + radians, rotation.limit);
}

/** Start easing back to the front. */
export function sendHome(rotation: Rotation): void {
  rotation.returning = true;
}

export function reset(rotation: Rotation, instantly: boolean): void {
  rotation.velocity = 0;
  if (instantly) rotation.angle = 0;
  rotation.returning = !instantly && rotation.angle !== 0;
}

/** One frame of spin or of easing home. Returns true while still moving. */
export function step(rotation: Rotation, delta: number): boolean {
  if (rotation.returning) {
    // Come home the short way round after free spinning.
    if (!Number.isFinite(rotation.limit)) rotation.angle = Math.atan2(Math.sin(rotation.angle), Math.cos(rotation.angle));
    rotation.angle = damp(rotation.angle, 0, delta, 0.16);
    if (Math.abs(rotation.angle) < 0.002) {
      rotation.angle = 0;
      rotation.returning = false;
    }
    return rotation.returning;
  }
  if (rotation.velocity === 0) return false;
  const next = rotation.angle + rotation.velocity * delta;
  rotation.angle = clamp(next, rotation.limit);
  rotation.velocity = next !== rotation.angle ? 0 : damp(rotation.velocity, 0, delta, 0.22);
  if (Math.abs(rotation.velocity) < 0.01) rotation.velocity = 0;
  return rotation.velocity !== 0;
}
