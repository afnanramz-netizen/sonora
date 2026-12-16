"use client";

import { useEffect, useMemo } from "react";
import * as THREE from "three";

import { useSceneTime } from "./scene-context";

/**
 * A ribbon of light shaped like a sound wave bent into a circle. The wave is drawn from the room's own
 * clock: it is a picture of sound, not a measurement of any.
 */
const SEGMENTS = 360;

function setOpacity(material: THREE.MeshBasicMaterial, opacity: number): void {
  material.opacity = opacity;
}

export function SoundWaveRing({
  radius,
  color,
  amplitude,
  waves,
  speed,
  width = 0.02,
  opacity = 0.85,
  tilt = [0, 0, 0],
  level,
  fade,
}: {
  radius: number;
  color: string;
  amplitude: number;
  waves: number;
  speed: number;
  width?: number;
  opacity?: number;
  tilt?: [number, number, number];
  /** Scales the wave: 0 leaves a flat, still ring. */
  level?: { current: number };
  /** Fades the whole ring (0 to 1), read every frame. */
  fade?: { current: number };
}) {
  const geometry = useMemo(() => {
    const buffer = new THREE.BufferGeometry();
    buffer.setAttribute("position", new THREE.BufferAttribute(new Float32Array((SEGMENTS + 1) * 6), 3));
    const index: number[] = [];
    for (let i = 0; i < SEGMENTS; i++) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    buffer.setIndex(index);
    return buffer;
  }, []);
  const material = useMemo(
    () => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.35), transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    [color, opacity],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);

  useSceneTime((time) => {
    const position = geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i <= SEGMENTS; i++) {
      const angle = (i / SEGMENTS) * Math.PI * 2;
      // Two bursts travel round the ring; between them it lies quiet.
      const burst = Math.pow(Math.max(0, Math.cos(angle - time * speed)), 6) + 0.6 * Math.pow(Math.max(0, Math.cos(angle + Math.PI * 0.85 - time * speed)), 8);
      const lift = Math.sin(angle * waves + time * speed * 6) * amplitude * burst * (level ? level.current : 1);
      const x = Math.sin(angle) * radius;
      const z = Math.cos(angle) * radius;
      const half = width / 2 + Math.abs(lift) * 0.02;
      position.setXYZ(i * 2, x, lift - half, z);
      position.setXYZ(i * 2 + 1, x, lift + half, z);
    }
    position.needsUpdate = true;
    if (fade) setOpacity(material, opacity * fade.current);
  });

  return (
    <group rotation={tilt}>
      <mesh geometry={geometry} material={material} frustumCulled={false} />
    </group>
  );
}
