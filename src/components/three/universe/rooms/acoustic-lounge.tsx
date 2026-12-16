"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import type { RoomScene } from "@/features/universe/types";

import { FloatingAlbum } from "../artwork/floating-album";
import { AvatarOrbit } from "../avatars/avatar-orbit";
import { activeRoom } from "@/features/universe/interaction/store";

import { useScene, useSmoothDamping } from "../scene-context";
import { FloorGlow, Ring } from "./room-architecture";

/** The wall reaches round the back, leaving the front open so you look in. Angles: 0 = towards you. */
const WALL_FROM = Math.PI - 1.92;
const WALL_LENGTH = 3.84;
const SLATS = 46;
/** Where the four seats are (radians, 0 = towards you): two on each sofa, the far two first. */
const SEATS = [-2.4, 2.4, -1.6, 1.6];

/** Upright slats on a curve, a little taller in the middle, like the acoustic wall of a listening room. */
function SlatWall() {
  const { materials } = useScene();
  const slats = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(() => new THREE.BoxGeometry(0.085, 1, 0.2).translate(0, 0.5, 0), []);
  useEffect(() => () => geometry.dispose(), [geometry]);

  useLayoutEffect(() => {
    if (!slats.current) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < SLATS; i++) {
      const t = i / (SLATS - 1);
      const angle = WALL_FROM + t * WALL_LENGTH;
      dummy.position.set(Math.sin(angle) * 2.86, 0, Math.cos(angle) * 2.86);
      dummy.rotation.set(0, angle, 0);
      dummy.scale.set(1, 1.05 + Math.sin(t * Math.PI) * 1.15, 1);
      dummy.updateMatrix();
      slats.current.setMatrixAt(i, dummy.matrix);
    }
    slats.current.instanceMatrix.needsUpdate = true;
  }, []);

  return <instancedMesh ref={slats} args={[geometry, materials.warmAluminium, SLATS]} frustumCulled={false} />;
}

/** A curved sofa: one side-view outline (seat and back) turned part of the way round the centre. */
function Sofa({ from, length }: { from: number; length: number }) {
  const { materials } = useScene();
  const outline = useMemo(
    () =>
      [
        [1.5, 0.02],
        [1.46, 0.3],
        [1.54, 0.36],
        [2.12, 0.36],
        [2.2, 0.44],
        [2.2, 0.82],
        [2.3, 0.9],
        [2.46, 0.86],
        [2.48, 0.02],
      ].map(([r, y]) => new THREE.Vector2(r, y)),
    [],
  );
  return (
    <mesh material={materials.fabric}>
      <latheGeometry args={[outline, 40, from, length]} />
    </mesh>
  );
}

/** Thin ribs rising from the wall and leaning in: an open roof that closes the space without hiding it. */
function Canopy() {
  const { materials } = useScene();
  const ribs = useMemo(
    () =>
      Array.from({ length: 9 }, (_, i) => {
        const angle = WALL_FROM + (i / 8) * WALL_LENGTH;
        const at = (radius: number, y: number) => new THREE.Vector3(Math.sin(angle) * radius, y, Math.cos(angle) * radius);
        const top = 1.05 + Math.sin((i / 8) * Math.PI) * 1.15;
        return new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(at(2.86, top), at(2.75, top + 1.15), at(1.15, 3.2)), 24, 0.017, 6, false);
      }),
    [],
  );
  useEffect(() => () => ribs.forEach((rib) => rib.dispose()), [ribs]);

  return (
    <group>
      {ribs.map((geometry, i) => (
        <mesh key={i} geometry={geometry} material={materials.aluminium} />
      ))}
      <Ring radius={1.15} tube={0.03} material={materials.warmAluminium} y={3.2} />
      <Ring radius={1.07} tube={0.012} material={materials.lineWarm} y={3.18} />
    </group>
  );
}

/**
 * ROOM 03, Acoustic Lounge: an enclosed circle. A curved slat wall and open ribbed roof round two curved
 * sofas and a low table, warm light from floor lamps, and framed covers hanging inside. Close and calm.
 */
/** The light warms slowly while the lounge is pointed at: a wide amber pool that fades in and out. */
function WarmthOnHover() {
  const { materials, store } = useScene();
  const awake = useSmoothDamping(() => (activeRoom(store.get()) === "lounge" ? 1 : 0), 0.35);
  const glow = useRef<THREE.Mesh>(null);
  useFrame(() => {
    if (glow.current) (glow.current.material as THREE.MeshBasicMaterial).opacity = awake.current * 0.42;
  });
  return (
    <mesh ref={glow} position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[6.4, 6.4]} />
      <meshBasicMaterial map={materials.textures.glow} color="#e09a4a" transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} />
    </mesh>
  );
}

export function AcousticLounge({ room }: { room: RoomScene }) {
  const { materials } = useScene();

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, 0]}>
        <circleGeometry args={[3.04, 96]} />
        <meshStandardMaterial color="#17130f" roughness={0.86} metalness={0.05} />
      </mesh>
      <mesh material={materials.warmAluminium} position={[0, -0.09, 0]}>
        <cylinderGeometry args={[3.08, 3.02, 0.18, 96, 1, true]} />
      </mesh>
      <Ring radius={3.07} tube={0.026} material={materials.warmAluminium} y={0.006} />
      {/* A soft bowl underneath instead of hard steps. */}
      <mesh material={materials.matte} position={[0, -0.18, 0]} scale={[1, 0.36, 1]} rotation={[Math.PI, 0, 0]}>
        <sphereGeometry args={[3, 64, 20, 0, Math.PI * 2, 0, Math.PI / 2]} />
      </mesh>
      <Ring radius={2.62} tube={0.014} material={materials.lineWarm} y={-0.7} />

      <SlatWall />
      <Canopy />
      <WarmthOnHover />

      <Sofa from={Math.PI + 0.32} length={1.7} />
      <Sofa from={Math.PI - 2.02} length={1.7} />

      {/* The low round table with fine rings of light, like a record. */}
      <mesh material={materials.matte} position={[0, 0.17, 0]}>
        <cylinderGeometry args={[0.72, 0.6, 0.34, 64]} />
      </mesh>
      {[0.2, 0.34, 0.48, 0.64].map((radius) => (
        <Ring key={radius} radius={radius} tube={0.006} material={materials.lineWarm} y={0.346} />
      ))}
      <mesh material={materials.chrome} position={[0, 0.72, 0]}>
        <sphereGeometry args={[0.2, 32, 22]} />
      </mesh>

      {/* Two floor lamps. */}
      {[-1, 1].map((side) => (
        <group key={side} position={[side * 2.42, 0, 0.95]}>
          <mesh material={materials.warmAluminium} position={[0, 0.7, 0]}>
            <cylinderGeometry args={[0.018, 0.018, 1.4, 8]} />
          </mesh>
          <mesh material={materials.lineWarm} position={[0, 1.45, 0]}>
            <sphereGeometry args={[0.095, 20, 16]} />
          </mesh>
          <FloorGlow size={1.7} color="#d9a86a" opacity={0.3} y={0.02} />
        </group>
      ))}

      <group position={[0, 1.85, -2.15]}>
        <FloatingAlbum variant={2} size={0.95} phase={0.4} near="lounge" />
      </group>
      <group position={[-1.7, 1.55, -1.55]} rotation={[0, 0.7, 0]}>
        <FloatingAlbum variant={5} size={0.66} phase={1.9} near="lounge" />
      </group>
      <group position={[1.7, 1.55, -1.55]} rotation={[0, -0.7, 0]}>
        <FloatingAlbum variant={0} size={0.66} phase={3.1} near="lounge" />
      </group>

      {/* Seated round the table; they keep their places. */}
      {room.people.length > 0 ? <AvatarOrbit identity="lounge" people={room.people} radius={1.68} height={0.06} pose="seated" angles={SEATS} /> : null}
      <FloorGlow size={5.2} color="#c89560" opacity={0.3} y={0.015} />
      <FloorGlow size={9} color="#7a6450" opacity={0.3} y={-1.5} />
    </group>
  );
}
