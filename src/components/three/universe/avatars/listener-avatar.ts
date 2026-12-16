import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * The "presence figure": a smooth, faceless sculpted person. It is deliberately nobody in particular. In
 * Stage 4 a real listener's picture can sit in the ring above the shoulders; until then the ring is empty.
 * One mesh per pose, drawn many times as instances. Feet (or seat) at y = 0, about 1.25 units tall.
 */
export type Pose = "standing" | "seated";

function capsule(radius: number, from: THREE.Vector3, to: THREE.Vector3) {
  const length = from.distanceTo(to);
  const geometry = new THREE.CapsuleGeometry(radius, length, 3, 8);
  const direction = to.clone().sub(from).normalize();
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction));
  geometry.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
  return geometry;
}

/** Chest and hips as one turned shape, pressed flat front-to-back so it has shoulders, not a barrel. */
function torso(baseY: number) {
  const profile = [
    [0, 0],
    [0.1, 0.005],
    [0.118, 0.07],
    [0.092, 0.2],
    [0.112, 0.3],
    [0.165, 0.42],
    [0.17, 0.48],
    [0.12, 0.53],
    [0.05, 0.56],
    [0, 0.565],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const geometry = new THREE.LatheGeometry(profile, 18);
  geometry.scale(1, 1, 0.66);
  geometry.translate(0, baseY, 0);
  return geometry;
}

export function figureGeometry(pose: Pose): THREE.BufferGeometry {
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const parts: THREE.BufferGeometry[] = [];
  const hips = pose === "standing" ? 0.54 : 0.34;
  const shoulders = hips + 0.45;

  parts.push(torso(hips));
  parts.push(capsule(0.042, v(0, hips + 0.55, 0), v(0, hips + 0.6, 0)));
  const head = new THREE.SphereGeometry(0.105, 16, 12);
  head.scale(0.92, 1.12, 0.96);
  head.translate(0, hips + 0.73, 0);
  parts.push(head);

  // Headphones: an arch over the head and a cup at each ear.
  const band = new THREE.TorusGeometry(0.108, 0.012, 6, 24, Math.PI);
  band.translate(0, hips + 0.75, 0);
  parts.push(band);
  for (const side of [-1, 1]) {
    const cup = new THREE.CylinderGeometry(0.043, 0.043, 0.035, 14);
    cup.rotateZ(Math.PI / 2);
    cup.translate(side * 0.108, hips + 0.73, 0);
    parts.push(cup);
  }

  for (const side of [-1, 1]) {
    if (pose === "standing") {
      parts.push(capsule(0.036, v(side * 0.185, shoulders, 0), v(side * 0.215, hips + 0.17, 0.01)));
      parts.push(capsule(0.03, v(side * 0.215, hips + 0.17, 0.01), v(side * 0.21, hips - 0.08, 0.04)));
      parts.push(capsule(0.056, v(side * 0.066, hips, 0), v(side * 0.072, 0.3, 0.005)));
      parts.push(capsule(0.043, v(side * 0.072, 0.3, 0.005), v(side * 0.078, 0.04, 0)));
    } else {
      parts.push(capsule(0.036, v(side * 0.185, shoulders, 0), v(side * 0.2, hips + 0.2, 0.06)));
      parts.push(capsule(0.03, v(side * 0.2, hips + 0.2, 0.06), v(side * 0.09, hips + 0.08, 0.24)));
      parts.push(capsule(0.062, v(side * 0.075, hips, 0), v(side * 0.09, hips - 0.01, 0.34)));
      parts.push(capsule(0.044, v(side * 0.09, hips - 0.01, 0.34), v(side * 0.095, 0.03, 0.37)));
    }
  }

  const merged = mergeGeometries(parts, false)!;
  for (const part of parts) part.dispose();
  merged.computeBoundingSphere();
  return merged;
}
