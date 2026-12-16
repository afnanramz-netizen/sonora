"use client";

import { Environment, Lightformer } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import type * as THREE from "three";

import { activeRoom } from "@/features/universe/interaction/store";
import type { UniverseLayout } from "@/features/universe/layout";

import { COLOR, IDENTITY_LIGHT } from "./materials";
import { useScene, useSmoothDamping } from "./scene-context";

/**
 * Cinematic light without a single download: a small studio of light panels that the metals mirror, one
 * silver key, one cool rim from behind, a very low fill, and a light of its own in each room. No shadow maps.
 */
/**
 * A single light that goes to whichever room is awake and brightens it: more light on it and crisper
 * highlights on its metal. It is always in the scene (at zero), so switching it on costs nothing extra.
 */
function FocusLight({ layout }: { layout: UniverseLayout }) {
  const { store } = useScene();
  const light = useRef<THREE.PointLight>(null);
  const amount = useSmoothDamping(() => (activeRoom(store.get()) ? 1 : 0), 0.15);
  useFrame(() => {
    if (!light.current) return;
    const room = activeRoom(store.get());
    if (room) {
      const [x, y, z] = layout.rooms[room];
      light.current.position.set(x + 1.4, y + 3.4, z + 3.6);
      light.current.color.set(IDENTITY_LIGHT[room]);
    }
    light.current.intensity = amount.current * 30;
  });
  return <pointLight ref={light} intensity={0} distance={10} decay={1.6} />;
}

export function LightingSystem({ layout, only }: { layout: UniverseLayout; only?: keyof UniverseLayout["rooms"] }) {
  const rooms = (Object.entries(layout.rooms) as [keyof UniverseLayout["rooms"], readonly [number, number, number]][]).filter(([identity]) => !only || identity === only);
  return (
    <>
      <hemisphereLight args={["#9fb8cc", "#03050a", 0.42]} />
      <directionalLight position={[-9, 11, 9]} intensity={1.5} color="#e8f1f8" />
      <directionalLight position={[7, 5, -12]} intensity={1.7} color="#7fb6d6" />
      <FocusLight layout={layout} />

      {rooms.map(([identity, [x, y, z]]) => (
        <pointLight
          key={identity}
          position={identity === "lounge" ? [x - 0.35, y + 2.25, z + 0.1] : [x - 2.1, y + 2.9, z + (identity === "midnight" ? 1.9 : 0.6)]}
          color={IDENTITY_LIGHT[identity]}
          intensity={identity === "pulse" ? 12 : identity === "lounge" ? 11 : 8}
          distance={8.5}
          decay={1.7}
        />
      ))}
      {only ? null : <pointLight position={[layout.core[0], layout.core[1], layout.core[2] + 0.4]} color={COLOR.cyan} intensity={14} distance={8} decay={1.8} />}

      <Environment resolution={256} frames={1}>
        <color attach="background" args={["#05080d"]} />
        <Lightformer form="rect" intensity={1.9} color="#eef6fb" position={[0, 9, 1]} scale={[14, 3.5, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={2.2} color="#b7c8d4" position={[-10, 2, 3]} scale={[1.6, 9, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={2.6} color="#75d8ed" position={[10, 1.5, -2]} scale={[1.2, 9, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={1.1} color="#d9c3a5" position={[-3, -5, 6]} scale={[9, 1, 1]} target={[0, 0, 0]} />
        <Lightformer form="ring" intensity={1.6} color="#3f8fb5" position={[0, 2, -12]} scale={8} target={[0, 0, 0]} />
        {/* The horizon: a thin band that gives chrome its "landscape" reflection. */}
        <Lightformer form="rect" intensity={0.9} color="#56749a" position={[0, -0.4, -14]} scale={[34, 1.1, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={0.5} color="#8fa6bd" position={[0, 1.5, 14]} scale={[20, 5, 1]} target={[0, 0, 0]} />
        {/* A soft upright panel front-left: the long highlight down curved metal. */}
        <Lightformer form="rect" intensity={1.5} color="#dce9f2" position={[-7, 3, 11]} scale={[1.8, 9, 1]} target={[0, 0, 0]} />
      </Environment>
    </>
  );
}
