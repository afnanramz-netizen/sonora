"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useRef } from "react";
import * as THREE from "three";

import { cameraPose, damp, TALL_LAYOUT, type UniverseLayout, type Vec3 } from "@/features/universe/layout";
import { activeRoom } from "@/features/universe/interaction/store";

import { useScene } from "./scene-context";

export const YAW_LIMIT = (3 * Math.PI) / 180;
export const PITCH_LIMIT = (1.3 * Math.PI) / 180;

/** How far the view leans toward a room that is opened, or merely pointed at. */
const LEAN_SELECTED = 0.48;
const LEAN_POINTED = 0.05;

/**
 * A gentle move in, then a steady view. The mouse tilts it by a few degrees; pointing at a room leans a touch
 * toward it and opening one leans further. Everything is damped and bounded, it never touches the page's
 * scrolling, and with less motion asked for it does not move at all.
 */
export function CameraController({
  layout,
  freeTop,
  freeBottom,
  shiftX = 0,
  parallax,
}: {
  layout: UniverseLayout;
  /** Share of the picture's height covered at the top and bottom by page text. */
  freeTop: number;
  freeBottom: number;
  /** Moves the scene sideways in the picture, as a share of its width (positive = to the right). */
  shiftX?: number;
  parallax: boolean;
}) {
  const { store, reducedMotion } = useScene();
  const camera = useThree((state) => state.camera) as THREE.PerspectiveCamera;
  const width = useThree((state) => state.size.width);
  const height = useThree((state) => state.size.height);
  const invalidate = useThree((state) => state.invalidate);

  const pointer = useRef({ x: 0, y: 0 });
  const state = useRef({ yaw: 0, pitch: 0, approach: reducedMotion ? 1 : 1.16, amount: 0, at: [...layout.target] as [number, number, number] });

  useEffect(() => {
    if (!parallax) return;
    const move = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      pointer.current.x = (event.clientX / window.innerWidth) * 2 - 1;
      pointer.current.y = (event.clientY / window.innerHeight) * 2 - 1;
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => window.removeEventListener("pointermove", move);
  }, [parallax]);

  function frame() {
    const current = state.current;
    const pose = cameraPose({
      layout,
      aspect: width / height,
      covered: Math.min(freeTop + freeBottom, 0.7),
      approach: current.approach,
      yaw: current.yaw,
      pitch: current.pitch,
      focus: { at: current.at as Vec3, amount: current.amount },
    });
    camera.position.set(...pose.position);
    camera.lookAt(...pose.target);
    camera.updateMatrixWorld();
  }

  useLayoutEffect(() => {
    // Shift the picture down (or up) so the universe sits between the headline and the room names.
    camera.setViewOffset(width, height, -shiftX * width, (-(freeTop - freeBottom) / 2) * height, width, height);
    camera.updateProjectionMatrix();
    frame();
    invalidate();
    return () => camera.clearViewOffset();
  });

  useFrame((_, delta) => {
    const step = Math.min(delta, 0.05);
    const current = state.current;
    const interaction = store.get();
    const room = reducedMotion ? null : (interaction.selected ?? activeRoom(interaction));
    const tall = layout === TALL_LAYOUT;
    const opened = interaction.selected === room;
    const wanted = !room ? 0 : opened ? LEAN_SELECTED * (tall ? 0.65 : 1) : LEAN_POINTED;
    if (room && !interaction.dragging) {
      const [x, y, z] = layout.rooms[room];
      // The middle room is aimed off-centre when opened, so its panel sits beside it rather than on it.
      const aside = opened && room === "lounge" ? (tall ? 3.6 : 4) : 0;
      const to = [x + aside, y + (room === "lounge" ? 2.3 : 0.9), z];
      for (let i = 0; i < 3; i++) current.at[i] = current.amount < 0.01 ? to[i]! : damp(current.at[i]!, to[i]!, step, 0.22);
    }
    current.amount = reducedMotion ? 0 : damp(current.amount, wanted, step, 0.24);
    current.approach = reducedMotion ? 1 : damp(current.approach, 1, step, 0.45);
    current.yaw = parallax ? damp(current.yaw, pointer.current.x * YAW_LIMIT, step, 0.25) : 0;
    current.pitch = parallax ? damp(current.pitch, -pointer.current.y * PITCH_LIMIT, step, 0.25) : 0;
    frame();
  }, -2);

  return null;
}
