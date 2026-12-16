"use client";

import { useFrame, type RootState } from "@react-three/fiber";
import { createContext, useContext, useRef, type RefObject } from "react";

import { damp } from "@/features/universe/layout";
import type { InteractionStore } from "@/features/universe/interaction/store";
import type { UniverseTier } from "@/features/universe/quality";

import type { UniverseMaterials } from "./materials";
import type { PickRegistry, PointerField } from "./pointer";

/** What every part of the scene needs to know: materials, quality, motion, and what the visitor is doing. */
export interface SceneSettings {
  readonly materials: UniverseMaterials;
  readonly tier: Exclude<UniverseTier, "still">;
  /** false = the ambient movement stands still (less motion was asked for, or "Pause motion"). */
  readonly animate: boolean;
  /** The visitor asked their system for less motion: responses happen at once, with no travel or spin. */
  readonly reducedMotion: boolean;
  readonly store: InteractionStore;
  readonly picks: PickRegistry;
  readonly field: PointerField;
  /**
   * 0 to 1: how much the music-like motion (bars, wave rings) may move. On the home page it is always 1 (ambient
   * decoration). In a room it follows the room's real playback state, so nothing "plays" while the music is paused.
   */
  readonly music: { current: number };
}

export const SceneContext = createContext<SceneSettings | null>(null);

export function useScene(): SceneSettings {
  const value = useContext(SceneContext);
  if (!value) throw new Error("useScene must be used inside the universe scene");
  return value;
}

/** The moment shown when nothing moves: chosen so rings and waves are part-way, not all lined up. */
export const STILL_TIME = 7.3;

/** A clock for ambient animation that stands still when motion is off. */
export function useSceneTime(onFrame: (time: number, delta: number, state: RootState) => void) {
  const { animate } = useScene();
  const time = useRef(STILL_TIME);
  useFrame((state, delta) => {
    const step = animate ? Math.min(delta, 0.05) : 0;
    time.current += step;
    onFrame(time.current, step, state);
  });
}

/**
 * A number that glides toward a target read every frame (a hover fading in and out). It runs on the real clock,
 * so it still works while the ambient motion is paused, and asks for further frames until it has arrived.
 */
export function useSmoothDamping(target: () => number, halfLife = 0.12): RefObject<number> {
  const { reducedMotion } = useScene();
  const value = useRef(0);
  useFrame(({ invalidate }, delta) => {
    const goal = target();
    if (value.current === goal) return;
    const next = reducedMotion ? goal : damp(value.current, goal, Math.min(delta, 0.05), halfLife);
    value.current = Math.abs(next - goal) < 0.002 ? goal : next;
    invalidate();
  }, -1.2);
  return value;
}

/** Sets how strongly the music-like motion may move (see `music` above). */
export function setMusicLevel(music: { current: number }, value: number): void {
  music.current = value;
}
