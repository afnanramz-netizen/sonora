/**
 * How far a button leans toward a nearby pointer. Small on purpose: at most `max` pixels, so the button stays
 * where the hand is going and never becomes harder to hit.
 */
export function magneticOffset(dx: number, dy: number, halfWidth: number, halfHeight: number, reach = 40, max = 6): { x: number; y: number } {
  const outside = Math.hypot(Math.max(0, Math.abs(dx) - halfWidth), Math.max(0, Math.abs(dy) - halfHeight));
  if (outside >= reach) return { x: 0, y: 0 };
  const strength = 1 - outside / reach;
  const lean = (value: number, half: number) => Math.max(-max, Math.min(max, (value / Math.max(half, 1)) * max)) * strength;
  return { x: lean(dx, halfWidth), y: lean(dy, halfHeight) };
}
