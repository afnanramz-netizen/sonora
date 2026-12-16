import * as THREE from "three";

import type { Target } from "@/features/universe/interaction/targets";

/** Things that can be pointed at register here; the interaction manager asks only these. */
export interface Pickable {
  readonly object: THREE.Object3D;
  target(hit: THREE.Intersection): Target | null;
  /** Where on screen a label for this target should sit (a world position). */
  anchor?(target: Target, out: THREE.Vector3): boolean;
}

export interface PickRegistry {
  add(pickable: Pickable): () => void;
  readonly all: ReadonlySet<Pickable>;
}

export function createPickRegistry(): PickRegistry {
  const all = new Set<Pickable>();
  return {
    all,
    add(pickable) {
      all.add(pickable);
      return () => void all.delete(pickable);
    },
  };
}

/** Where the pointer's ray is, shared by every shader that reacts to it (one set of uniforms, no copying). */
export function createPointerField() {
  return {
    uRayOrigin: { value: new THREE.Vector3(0, 0, 100) },
    uRayDirection: { value: new THREE.Vector3(0, 0, -1) },
    /** How strongly things are pushed away from the pointer; 0 when it is elsewhere. */
    uPush: { value: 0 },
    /** Half the drawing buffer's height: turns a particle size in world units into pixels. */
    uScale: { value: 450 },
  };
}

export type PointerField = ReturnType<typeof createPointerField>;

/** Once a frame: the pixel scale, how hard to push, and (while the mouse is over the scene) where its ray is. */
export function updateField(field: PointerField, next: { scale: number; push: number; ray: THREE.Ray | null }): void {
  field.uScale.value = next.scale;
  field.uPush.value = next.push;
  if (next.ray) {
    field.uRayOrigin.value.copy(next.ray.origin);
    field.uRayDirection.value.copy(next.ray.direction);
  }
}

/** Moves a point away from the pointer's ray (the same rule the particle shader uses, for the few CPU points). */
export function pushFromPointer(point: THREE.Vector3, field: PointerField, reach = 1.5): THREE.Vector3 {
  const push = field.uPush.value;
  if (!push) return point;
  const origin = field.uRayOrigin.value;
  const direction = field.uRayDirection.value;
  const along = (point.x - origin.x) * direction.x + (point.y - origin.y) * direction.y + (point.z - origin.z) * direction.z;
  const dx = point.x - (origin.x + direction.x * along);
  const dy = point.y - (origin.y + direction.y * along);
  const dz = point.z - (origin.z + direction.z * along);
  const distance = Math.hypot(dx, dy, dz);
  if (distance >= reach || distance < 1e-4) return point;
  const amount = ((1 - distance / reach) ** 2 * push) / distance;
  return point.set(point.x + dx * amount, point.y + dy * amount, point.z + dz * amount);
}
