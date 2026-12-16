"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import * as THREE from "three";

import { activeRoom } from "@/features/universe/interaction/store";
import { sendHome, step } from "@/features/universe/interaction/rotation";
import type { RoomIdentity } from "@/features/universe/types";

import { IDENTITY_LIGHT } from "../materials";
import { useScene, useSceneTime, useSmoothDamping } from "../scene-context";

const RIPPLES = 3;
const RIPPLE_SECONDS = 1.5;

/** Rings of light that run outward across a room's floor when it wakes or is chosen. */
function Ripples({ room }: { room: RoomIdentity }) {
  const { store, reducedMotion } = useScene();
  const rings = useRef<THREE.Group>(null);
  const started = useRef(-10);
  const was = useRef(false);
  const seen = useRef(0);

  useFrame(({ clock, invalidate }) => {
    if (!rings.current || reducedMotion) return;
    const now = clock.elapsedTime;
    const awake = activeRoom(store.get()) === room;
    const chosen = store.pulses[room];
    if ((awake && !was.current) || chosen !== seen.current) started.current = now;
    was.current = awake;
    seen.current = chosen;

    const age = now - started.current;
    rings.current.visible = age < RIPPLE_SECONDS + 0.4;
    if (!rings.current.visible) return;
    rings.current.children.forEach((ring, i) => {
      const t = Math.min(Math.max((age - i * 0.18) / RIPPLE_SECONDS, 0), 1);
      const size = 0.35 + t * 0.95;
      ring.scale.set(size, size, 1);
      ((ring as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = t > 0 ? (1 - t) * 0.7 : 0;
    });
    invalidate();
  });

  return (
    <group ref={rings} position={[0, 0.06, 0]} visible={false}>
      {Array.from({ length: RIPPLES }, (_, i) => (
        <mesh key={i} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[2.96, 3.02, 96]} />
          <meshBasicMaterial color={IDENTITY_LIGHT[room]} transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

/** The mark of the chosen room: a broken ring of light just outside its floor, turning slowly. */
function Halo({ room }: { room: RoomIdentity }) {
  const { store, animate } = useScene();
  const amount = useSmoothDamping(() => (store.get().selected === room ? 1 : 0), 0.16);
  const group = useRef<THREE.Group>(null);
  const material = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(IDENTITY_LIGHT[room]).multiplyScalar(1.3), transparent: true, opacity: 0, depthWrite: false, toneMapped: false }), [room]);
  const arc = useMemo(() => new THREE.TorusGeometry(3.42, 0.026, 8, 64, Math.PI * 0.36), []);
  useEffect(() => () => void (material.dispose(), arc.dispose()), [material, arc]);

  useFrame((_, delta) => {
    if (!group.current) return;
    const value = amount.current;
    group.current.visible = value > 0.001;
    // All four arcs share one material.
    ((group.current.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = value * 0.9;
    group.current.position.y = -0.12 - (1 - value) * 0.5;
    group.current.scale.setScalar(1 + (1 - value) * 0.12);
    if (animate) group.current.rotation.y += Math.min(delta, 0.05) * 0.18;
  });

  return (
    <group ref={group} visible={false}>
      {[0, 1, 2, 3].map((i) => (
        <mesh key={i} geometry={arc} material={material} rotation={[-Math.PI / 2, 0, (i * Math.PI) / 2]} />
      ))}
    </group>
  );
}

/**
 * A room in the universe: it floats on its own slow rhythm, rises toward you when pointed at, turns when
 * dragged, and offers one roomy invisible volume to point at. Returns smoothly when left alone.
 */
export function RoomNode({
  room,
  position,
  phase,
  children,
}: {
  room: RoomIdentity;
  position: readonly [number, number, number];
  phase: number;
  children: ReactNode;
}) {
  const { store, picks } = useScene();
  const group = useRef<THREE.Group>(null);
  const hit = useRef<THREE.Mesh>(null);
  const amount = useSmoothDamping(() => (activeRoom(store.get()) === room ? 1 : 0), 0.13);
  const bob = useRef(0);
  const idle = useRef(0);

  useSceneTime((time) => {
    bob.current = Math.sin(time * 0.34 + phase) * 0.09;
  });

  useFrame(({ invalidate }, delta) => {
    if (!group.current) return;
    const rotation = store.rotations[room];
    const state = store.get();
    const left = activeRoom(state) !== room && state.selected !== room && !state.dragging;
    idle.current = left && rotation.angle !== 0 ? idle.current + Math.min(delta, 0.05) : 0;
    if (idle.current > 1.4) sendHome(rotation);
    if (step(rotation, Math.min(delta, 0.05)) || (left && rotation.angle !== 0)) invalidate();
    const value = amount.current;
    group.current.position.set(position[0], position[1] + bob.current + value * 0.12, position[2] + value * 0.62);
    group.current.scale.setScalar(1 + value * 0.06);
    group.current.rotation.y = rotation.angle;
  }, -1.1);

  useEffect(() => {
    const mesh = hit.current;
    if (!mesh) return;
    return picks.add({
      object: mesh,
      target: () => ({ kind: "room", room }),
      anchor(target, out) {
        if (target.kind !== "room" || target.room !== room) return false;
        // Under the side rooms; beside the one in front, so the words never cover it.
        out.set(room === "lounge" ? 3.6 : 0, room === "lounge" ? 0.6 : -1.3, 0);
        mesh.parent!.localToWorld(out);
        return true;
      },
    });
  }, [picks, room]);

  const tall = room === "lounge" ? 3.4 : 3;

  return (
    <group ref={group} position={[...position]}>
      {children}
      <Ripples room={room} />
      <Halo room={room} />
      <mesh ref={hit} position={[0, tall / 2 - 0.4, 0]}>
        <cylinderGeometry args={[3.05, 2.9, tall, 20]} />
        <meshBasicMaterial visible={false} />
      </mesh>
    </group>
  );
}
