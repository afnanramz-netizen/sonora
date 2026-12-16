"use client";

import { RoundedBox } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { activeRoom } from "@/features/universe/interaction/store";
import { damp } from "@/features/universe/layout";
import type { RoomIdentity } from "@/features/universe/types";

import { useScene, useSceneTime, useSmoothDamping } from "../scene-context";
import { placeholderCover, sheenTexture } from "../textures";

/**
 * A cover in a clear case: a dark inner box, the picture, and a glossy shell with a highlight that slides as it
 * turns. With `index` it can be pointed at: it tilts toward the pointer, grows and comes forward, then settles
 * back. The picture is SONORA's own placeholder. Do not pass Spotify or YouTube artwork here (their rules forbid
 * tilting or covering it); a host's own room cover is the only real picture that may go in later.
 */
export function FloatingAlbum({ variant, size = 1, phase = 0, index, near, plain = false }: { variant: number; size?: number; phase?: number; index?: number; near?: RoomIdentity; /** A decorative panel, not a stand-in for an album: no "PLACEHOLDER" word. */ plain?: boolean }) {
  const { materials, picks, store, field, reducedMotion } = useScene();
  const group = useRef<THREE.Group>(null);
  const tilt = useRef<THREE.Group>(null);
  const hit = useRef<THREE.Mesh>(null);
  const sheen = useRef<THREE.Mesh>(null);
  const cover = useMemo(() => placeholderCover(variant, !plain), [variant, plain]);
  const shine = useMemo(() => sheenTexture(), []);
  useEffect(() => () => void (cover.dispose(), shine.dispose()), [cover, shine]);

  const hovered = () => {
    const hover = store.get().hover;
    return hover?.kind === "album" && hover.index === index;
  };
  const amount = useSmoothDamping(() => (index !== undefined && hovered() ? 1 : 0), 0.11);
  const beside = useSmoothDamping(() => (near && activeRoom(store.get()) === near ? 1 : 0), 0.18);
  const lean = useRef({ x: 0, y: 0 });
  const float = useRef({ y: 0, turn: 0, nod: 0 });
  const scratch = useMemo(() => new THREE.Vector3(), []);

  useSceneTime((time) => {
    float.current = { y: Math.sin(time * 0.5 + phase) * 0.09, turn: Math.sin(time * 0.27 + phase) * 0.09, nod: Math.sin(time * 0.21 + phase * 2) * 0.035 };
  });

  useFrame(({ camera, invalidate }, delta) => {
    if (!group.current || !tilt.current) return;
    const value = amount.current;
    const step = Math.min(delta, 0.05);
    // Which way is the pointer from the middle of the case? Taken from the shared pointer ray.
    let toX = 0;
    let toY = 0;
    if (value > 0.01 && !reducedMotion) {
      group.current.getWorldPosition(scratch);
      const depth = scratch.distanceTo(camera.position);
      scratch.project(camera);
      const centre = { x: scratch.x, y: scratch.y };
      scratch.copy(field.uRayDirection.value).multiplyScalar(depth).add(field.uRayOrigin.value).project(camera);
      toX = THREE.MathUtils.clamp((scratch.x - centre.x) * 7, -1, 1);
      toY = THREE.MathUtils.clamp((scratch.y - centre.y) * 7, -1, 1);
    }
    const x = damp(lean.current.x, -toY * 0.34 * value, step, 0.08);
    const y = damp(lean.current.y, toX * 0.46 * value, step, 0.08);
    const settling = Math.abs(x - lean.current.x) > 0.0005 || Math.abs(y - lean.current.y) > 0.0005;
    lean.current = { x, y };

    group.current.position.set(0, float.current.y + beside.current * 0.1, value * 0.75 + beside.current * 0.45);
    group.current.scale.setScalar(1 + value * 0.2 + beside.current * 0.08);
    tilt.current.rotation.set(float.current.nod + x, float.current.turn + y, 0);
    if (sheen.current) {
      (sheen.current.material as THREE.MeshBasicMaterial).opacity = 0.16 + value * 0.3;
      shine.offset.set(-y * 0.9 - float.current.turn, x * 0.9);
    }
    if (settling) invalidate();
  }, -0.9);

  useEffect(() => {
    const mesh = hit.current;
    if (!mesh || index === undefined) return;
    return picks.add({
      object: mesh,
      target: () => ({ kind: "album", index }),
      anchor(target, out) {
        if (target.kind !== "album" || target.index !== index) return false;
        out.set(0, -size * 0.72, 0);
        mesh.localToWorld(out);
        return true;
      },
    });
  }, [picks, index, size]);

  return (
    <>
      {/* What the pointer is tested against stays put while the case lifts and tilts, so a hovered case can
          never slide out from under the pointer and flicker. */}
      <mesh ref={hit}>
        <boxGeometry args={[size * 1.3, size * 1.3, size * 0.5]} />
        <meshBasicMaterial visible={false} />
      </mesh>
      <group ref={group}>
      <group ref={tilt}>
        {/* The inner box and its picture. */}
        <RoundedBox args={[size * 1.06, size * 1.06, size * 0.06]} radius={size * 0.02} smoothness={2} bevelSegments={2} material={materials.matte} position={[0, 0, -size * 0.045]} />
        <mesh position={[0, 0, 0]}>
          <planeGeometry args={[size, size]} />
          <meshStandardMaterial map={cover} emissiveMap={cover} emissive="#ffffff" emissiveIntensity={0.42} roughness={0.35} metalness={0.1} envMapIntensity={0.5} />
        </mesh>
        {/* The clear case round it, and the light it catches. */}
        <RoundedBox args={[size * 1.13, size * 1.13, size * 0.17]} radius={size * 0.03} smoothness={3} bevelSegments={2} material={materials.case} position={[0, 0, -size * 0.01]} />
        <mesh ref={sheen} position={[0, 0, size * 0.078]}>
          <planeGeometry args={[size * 1.1, size * 1.1]} />
          <meshBasicMaterial map={shine} transparent opacity={0.16} depthWrite={false} blending={THREE.AdditiveBlending} />
        </mesh>
      </group>
      </group>
    </>
  );
}
