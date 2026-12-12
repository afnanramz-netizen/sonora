"use client";

import { useFrame, type ThreeElements } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";

import { iceChromeMaterialProps } from "./scene-materials";

/**
 * A flowing ribbon of liquid metal. The strip's centre line and twist are
 * computed from a few smooth functions, and updated every frame, so the metal
 * seems to drift and fold. The ribbon is a single small mesh (a few hundred
 * vertices), so it stays cheap.
 */

export interface RibbonShape {
  /** How many turns the ribbon makes around the vertical axis. */
  turns: number;
  /** Radius of the loop and how far it swells. */
  radius: number;
  swell: number;
  /** Height range the ribbon climbs through. */
  rise: number;
  /** Strip half-width. */
  width: number;
  /** How many times the strip twists along its length. */
  twist: number;
  /** Starting angle, in turns (0-1). */
  phase: number;
}

const LENGTH_SEGMENTS = 220;
const WIDTH_SEGMENTS = 6;

const up = new THREE.Vector3(0, 1, 0);

function createRibbonGeometry(): THREE.BufferGeometry {
  const vertexCount = (LENGTH_SEGMENTS + 1) * (WIDTH_SEGMENTS + 1);
  const positions = new Float32Array(vertexCount * 3);
  const indices: number[] = [];

  for (let i = 0; i < LENGTH_SEGMENTS; i += 1) {
    for (let j = 0; j < WIDTH_SEGMENTS; j += 1) {
      const a = i * (WIDTH_SEGMENTS + 1) + j;
      const b = a + WIDTH_SEGMENTS + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  return geometry;
}

const centre = new THREE.Vector3();
const ahead = new THREE.Vector3();
const tangent = new THREE.Vector3();
const side = new THREE.Vector3();
const lift = new THREE.Vector3();

function centreAt(u: number, time: number, shape: RibbonShape, target: THREE.Vector3) {
  const theta = (shape.phase + u * shape.turns) * Math.PI * 2 + time * 0.12;
  const swell = shape.radius + shape.swell * Math.sin(u * Math.PI * 3 + time * 0.5);
  return target.set(
    Math.cos(theta) * swell,
    (u - 0.5) * shape.rise + Math.sin(u * Math.PI * 4 + time * 0.6) * 0.18,
    Math.sin(theta) * swell * 0.55,
  );
}

function updateRibbon(geometry: THREE.BufferGeometry, shape: RibbonShape, time: number) {
  const position = geometry.getAttribute("position") as THREE.BufferAttribute;
  const array = position.array as Float32Array;

  for (let i = 0; i <= LENGTH_SEGMENTS; i += 1) {
    const u = i / LENGTH_SEGMENTS;
    centreAt(u, time, shape, centre);
    centreAt(Math.min(1, u + 0.004), time, shape, ahead);
    tangent.subVectors(ahead, centre);
    if (tangent.lengthSq() < 1e-9) tangent.set(1, 0, 0);
    tangent.normalize();

    // Frame around the centre line, spun by the twist.
    side.crossVectors(tangent, up).normalize();
    lift.crossVectors(side, tangent).normalize();
    const angle = u * Math.PI * 2 * shape.twist + time * 0.35;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    // Narrow at both ends so the ribbon grows out of nothing.
    const half = shape.width * Math.sin(u * Math.PI) ** 0.7;

    for (let j = 0; j <= WIDTH_SEGMENTS; j += 1) {
      const s = (j / WIDTH_SEGMENTS) * 2 - 1;
      const bulge = (1 - s * s) * half * 0.35;
      const index = (i * (WIDTH_SEGMENTS + 1) + j) * 3;
      array[index] = centre.x + (side.x * cos + lift.x * sin) * s * half + (lift.x * cos - side.x * sin) * bulge;
      array[index + 1] = centre.y + (side.y * cos + lift.y * sin) * s * half + (lift.y * cos - side.y * sin) * bulge;
      array[index + 2] = centre.z + (side.z * cos + lift.z * sin) * s * half + (lift.z * cos - side.z * sin) * bulge;
    }
  }

  position.needsUpdate = true;
  geometry.computeVertexNormals();
}

export function LiquidRibbon({
  shape,
  animate = true,
  speed = 1,
  material,
  ...group
}: {
  shape: RibbonShape;
  /** When false the ribbon is drawn once and then left alone. */
  animate?: boolean;
  speed?: number;
  material?: THREE.Material;
} & ThreeElements["group"]) {
  const geometry = useMemo(() => {
    const created = createRibbonGeometry();
    updateRibbon(created, shape, 0);
    return created;
    // The shape is fixed for the life of the ribbon.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chrome = useMemo(
    () =>
      material ??
      new THREE.MeshPhysicalMaterial({
        ...iceChromeMaterialProps,
        side: THREE.DoubleSide,
        clearcoat: 0.6,
        clearcoatRoughness: 0.08,
      }),
    [material],
  );

  const meshRef = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    if (!animate || !meshRef.current) return;
    updateRibbon(geometry, shape, state.clock.elapsedTime * speed);
  });

  return (
    <group {...group}>
      <mesh ref={meshRef} geometry={geometry} material={chrome} frustumCulled={false} />
    </group>
  );
}
