"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import type { RoomScene } from "@/features/universe/types";

import { AvatarOrbit } from "../avatars/avatar-orbit";
import { ConnectionTrail } from "../connection-trails";
import { activeRoom } from "@/features/universe/interaction/store";

import { useScene, useSceneTime, useSmoothDamping } from "../scene-context";
import { FloorGlow, Ring } from "./room-architecture";

const BARS = 64;
const BAR_RADIUS = 3.32;

/** A ring-shaped step: top, outer wall and a lit lip. */
function Tier({ inner, outer, y, depth }: { inner: number; outer: number; y: number; depth: number }) {
  const { materials } = useScene();
  return (
    <group position={[0, y, 0]}>
      <mesh material={materials.gloss} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[inner, outer, 96]} />
      </mesh>
      <mesh material={materials.titanium} position={[0, -depth / 2, 0]}>
        <cylinderGeometry args={[outer, outer - 0.06, depth, 96, 1, true]} />
      </mesh>
      <Ring radius={outer} tube={0.016} material={materials.lineCyan} y={0.006} />
      <Ring radius={inner + 0.02} tube={0.007} material={materials.lineCyanSoft} y={0.006} />
    </group>
  );
}

/** The ring of light bars round the room. Their rhythm runs on the room's own clock, not on any music. */
function PulseBars() {
  const { materials, store, music } = useScene();
  const awake = useSmoothDamping(() => (activeRoom(store.get()) === "pulse" ? 1 : 0), 0.18);
  const bars = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(() => new THREE.BoxGeometry(0.055, 1, 0.055).translate(0, 0.5, 0), []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  function set(time: number) {
    if (!bars.current) return;
    for (let i = 0; i < BARS; i++) {
      const angle = (i / BARS) * Math.PI * 2;
      const level = Math.abs(Math.sin(i * 0.42 + time * 1.9) * Math.sin(i * 0.17 - time * 1.1));
      // Bars in front stay low so they never hide the listeners.
      const front = Math.max(0, Math.cos(angle));
      dummy.position.set(Math.sin(angle) * BAR_RADIUS, -0.62, Math.cos(angle) * BAR_RADIUS);
      dummy.scale.set(1, (0.14 + level * music.current * (1.15 - front * 0.8)) * (1 + awake.current * 0.55), 1);
      dummy.updateMatrix();
      bars.current.setMatrixAt(i, dummy.matrix);
    }
    bars.current.instanceMatrix.needsUpdate = true;
  }
  useLayoutEffect(() => set(7.3));
  useSceneTime((time) => set(time));

  return <instancedMesh ref={bars} args={[geometry, materials.lineCyanSoft, BARS]} frustumCulled={false} />;
}

/**
 * ROOM 02, Electronic Pulse: stepped rings with open gaps, three turning metal hoops round a stack of light,
 * a fence of moving bars, two slim masts and light running along arcs. Cyan, sharp, quick.
 */
export function ElectronicPulse({ room }: { room: RoomScene }) {
  const { materials, store, music } = useScene();
  const awake = useSmoothDamping(() => (activeRoom(store.get()) === "pulse" ? 1 : 0), 0.2);
  const phase = useRef(7.3);
  const hoops = useRef<THREE.Group>(null);
  const stack = useRef<THREE.Group>(null);
  const gem = useRef<THREE.Group>(null);
  const lattice = useMemo(() => new THREE.MeshBasicMaterial({ color: "#75d8ed", wireframe: true, transparent: true, opacity: 0.45, toneMapped: false }), []);
  useEffect(() => () => lattice.dispose(), [lattice]);

  useSceneTime((clock, delta) => {
    // The room's own clock runs faster while it is pointed at: rings and waves answer the pointer.
    phase.current += delta * (1 + awake.current * 1.6) * (0.08 + 0.92 * music.current);
    const time = phase.current;
    void clock;
    hoops.current?.children.forEach((hoop, i) => {
      hoop.rotation.x = 0.55 + i * 0.95 + time * (0.22 + i * 0.07);
      hoop.rotation.y = i * 1.1 + time * (0.31 - i * 0.05);
    });
    stack.current?.children.forEach((ring, i) => {
      const wave = Math.sin((time / 4) * Math.PI * 2 - i * 0.75);
      ring.position.y = 0.34 + i * 0.3 + wave * 0.055;
      const size = 1 + wave * 0.09;
      ring.scale.set(size, size, size);
    });
    if (gem.current) gem.current.rotation.set(time * 0.4, time * 0.55, 0);
  });

  const arcs = useMemo(() => {
    const arc = (from: number, to: number, radius: number, low: number, high: number) =>
      new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(Math.sin(from) * radius, low, Math.cos(from) * radius),
        new THREE.Vector3(Math.sin((from + to) / 2) * radius * 1.45, high, Math.cos((from + to) / 2) * radius * 1.45),
        new THREE.Vector3(Math.sin(to) * radius, low, Math.cos(to) * radius),
      );
    return [arc(Math.PI - 1.5, Math.PI + 1.5, 2.75, 0.05, 4.1), arc(-1.9, -0.4, 3.05, -0.25, 1.1), arc(0.55, 2.0, 3.05, -0.25, 1.35)];
  }, []);

  return (
    <group>
      <Tier inner={0} outer={1.25} y={0} depth={0.2} />
      <Tier inner={1.48} outer={2.42} y={-0.13} depth={0.16} />
      <Tier inner={2.66} outer={3.14} y={-0.32} depth={0.2} />
      <mesh material={materials.matte} position={[0, -0.86, 0]}>
        <cylinderGeometry args={[2.1, 0.7, 0.72, 8]} />
      </mesh>
      <Ring radius={0.74} tube={0.02} material={materials.lineCyan} y={-1.24} />
      <PulseBars />

      {/* Music-shaped geometry at the centre: a rippling stack of light inside three turning hoops. */}
      <group ref={stack}>
        {[0.62, 0.52, 0.43, 0.34, 0.25].map((radius, i) => (
          <mesh key={radius} material={i % 2 ? materials.lineSilver : materials.lineCyan} position={[0, 0.34 + i * 0.3, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <torusGeometry args={[radius, 0.017, 8, 96]} />
          </mesh>
        ))}
      </group>
      {/* A small lattice of light round a chrome bead. */}
      <group ref={gem} position={[0, 2.12, 0]}>
        <mesh material={materials.chrome}>
          <sphereGeometry args={[0.15, 24, 18]} />
        </mesh>
        <mesh material={lattice}>
          <icosahedronGeometry args={[0.31, 1]} />
        </mesh>
      </group>
      <group ref={hoops} position={[0, 1.25, 0]}>
        {[1.18, 1.38, 1.58].map((radius) => (
          <mesh key={radius} material={materials.chrome}>
            <torusGeometry args={[radius, 0.026, 10, 128]} />
          </mesh>
        ))}
      </group>

      {[-1, 1].map((side) => (
        <group key={side} position={[side * 2.86, -0.32, -1.05]}>
          <mesh material={materials.titanium} position={[0, 1.75, 0]}>
            <cylinderGeometry args={[0.045, 0.07, 3.5, 12]} />
          </mesh>
          <mesh material={materials.lineCyan} position={[-side * 0.07, 2.05, 0.02]}>
            <boxGeometry args={[0.022, 2.5, 0.022]} />
          </mesh>
        </group>
      ))}

      {arcs.map((curve, i) => (
        <ConnectionTrail key={i} curve={curve} color="#75d8ed" thickness={0.012} speed={0.2 + i * 0.07} offset={i * 0.33} />
      ))}

      {room.people.length > 0 ? <AvatarOrbit identity="pulse" people={room.people} radius={1.95} height={-0.12} period={70} scale={1.04} /> : null}
      <FloorGlow size={6.6} color="#2f9fc4" opacity={0.24} y={0.03} />
      <FloorGlow size={9} color="#1d7ea6" opacity={0.34} y={-1.55} />
    </group>
  );
}
