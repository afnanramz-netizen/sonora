"use client";

import { useFrame } from "@react-three/fiber";
import { useRef, type ReactNode } from "react";
import type * as THREE from "three";

import { useScene } from "./scene-context";

/**
 * The layer for things the mirror floor does not need to draw. The scene's own camera sees layers 0 and 1; the
 * mirror's second camera sees only layer 0.
 */
export const BEYOND_MIRROR_LAYER = 1;

function moveOut(object: THREE.Object3D): void {
  // Lights stay where they are: the mirror's picture must be lit exactly like the real one.
  if ((object as THREE.Light).isLight) return;
  if (object.layers.mask !== 1 << BEYOND_MIRROR_LAYER) object.layers.set(BEYOND_MIRROR_LAYER);
}

/**
 * Keeps what is inside it out of the mirror floor's reflection (redesign Stage 9).
 *
 * On capable computers the Midnight room's floor really mirrors: the whole scene is drawn a second time, every
 * frame, from under the floor. That second drawing doubled the cost of everything in the scene, including the two
 * other rooms and the far places of the journey, which a blurred floor a few metres across hardly shows. Things
 * wrapped in this are drawn once, not twice. Nothing else about them changes: they are lit, pointed at and clicked
 * as before.
 *
 * What is inside arrives over time (figures, the journey's places), so it looks again a few times a second.
 */
export function OutOfMirror({ children }: { children: ReactNode }) {
  const { tier } = useScene();
  const group = useRef<THREE.Group>(null);
  const frames = useRef(0);
  useFrame(() => {
    // Only the full version of the scene has a mirror.
    if (tier !== "full" || !group.current) return;
    if (frames.current++ % 12 !== 0) return;
    group.current.traverse(moveOut);
  });
  return <group ref={group}>{children}</group>;
}
