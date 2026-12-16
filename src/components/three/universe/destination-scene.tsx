"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import * as THREE from "three";

import { step } from "@/features/universe/interaction/rotation";
import type { UniverseLayout } from "@/features/universe/layout";
import type { ScenePerson } from "@/features/universe/types";

import { FloatingAlbum } from "./artwork/floating-album";
import { Atmosphere } from "./atmosphere";
import { AvatarOrbit } from "./avatars/avatar-orbit";
import { LightingSystem } from "./lighting-system";
import { COLOR } from "./materials";
import { ParticleField } from "./particle-field";
import { FloorGlow, LightBeam, Ring } from "./rooms/room-architecture";
import { useScene, useSceneTime, useSmoothDamping } from "./scene-context";
import { SoundWaveRing } from "./sound-wave-rings";

/**
 * The three destinations of the signed-in app, as scenes in the same universe: a gallery for Discover, a ring of
 * people for Friends, a wall of shelves for the Library. They draw only what they are given (friends, the open
 * section); the panels, pylons and shelves themselves are architecture, not content.
 */
export interface DestinationSpec {
  readonly kind: "discover" | "friends" | "library";
  /** Library: the shelves, in order, and which one is open. */
  readonly spots?: readonly string[];
  readonly active?: string | null;
}

/** The centre of a scene: something to point at, click, and spin the scene by. */
function Core({ radius, y, decor, children }: { radius: number; y: number; decor?: boolean; children: ReactNode }) {
  const { picks } = useScene();
  const hit = useRef<THREE.Mesh>(null);
  useEffect(() => {
    const mesh = hit.current;
    if (!mesh || decor) return;
    return picks.add({ object: mesh, target: () => ({ kind: "core" }) });
  }, [picks, decor]);
  return (
    <group position={[0, y, 0]}>
      {children}
      <mesh ref={hit}>
        <sphereGeometry args={[radius, 16, 12]} />
        <meshBasicMaterial visible={false} />
      </mesh>
    </group>
  );
}

/**
 * Discover: tall gateway pylons, lit panels in an arc, and a dark sphere banded by a moving wave.
 * `decor`: the whole place is one thing to look at (in the home universe's journey), not parts to point at.
 */
export function Gallery({ decor = false }: { decor?: boolean }) {
  const { materials, store } = useScene();
  const awake = useSmoothDamping(() => (store.get().hover?.kind === "core" ? 1 : 0), 0.15);
  const orb = useRef<THREE.Group>(null);
  useSceneTime((time) => {
    if (orb.current) orb.current.position.y = Math.sin(time * 0.5) * 0.07;
    orb.current?.scale.setScalar(1 + awake.current * 0.08);
  });
  const pylons = [
    { x: -3.05, z: -1.5, height: 2.9, lean: 0.1 },
    { x: -1.65, z: -2.35, height: 3.7, lean: 0.07 },
    { x: 1.65, z: -2.35, height: 3.7, lean: -0.07 },
    { x: 3.05, z: -1.5, height: 2.9, lean: -0.1 },
  ];
  const panels = [-1.25, -0.62, 0, 0.62, 1.25];
  return (
    <>
      <mesh material={materials.gloss} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}>
        <circleGeometry args={[3.5, 96]} />
      </mesh>
      <Ring radius={3.5} tube={0.03} material={materials.titanium} y={0.014} />
      <Ring radius={2.55} tube={0.007} material={materials.lineSilver} y={0.024} />
      <mesh material={materials.matte} position={[0, -0.5, 0]}>
        <cylinderGeometry args={[3.3, 1.9, 1, 64]} />
      </mesh>
      {pylons.map((pylon) => (
        <group key={pylon.x} position={[pylon.x, 0, pylon.z]} rotation={[0, 0, pylon.lean]}>
          <mesh material={materials.titanium} position={[0, pylon.height / 2, 0]}>
            <boxGeometry args={[0.62, pylon.height, 0.5]} />
          </mesh>
          <mesh material={materials.lineWarm} position={[0, pylon.height * 0.56, 0.26]}>
            <boxGeometry args={[0.035, pylon.height * 0.62, 0.02]} />
          </mesh>
        </group>
      ))}
      {panels.map((angle, i) => (
        <group key={angle} position={[Math.sin(angle) * 2.7, 1.45 + (i % 2) * 0.28, -Math.cos(angle) * 2.0 + 0.9]} rotation={[0, -angle * 0.55, 0]}>
          <FloatingAlbum variant={i} size={0.86} phase={i * 1.3} index={decor ? undefined : i} plain />
        </group>
      ))}
      <Core radius={0.85} y={1.25} decor={decor}>
        <group ref={orb}>
          <mesh material={materials.matte}>
            <sphereGeometry args={[0.62, 48, 32]} />
          </mesh>
          <SoundWaveRing radius={0.635} color={COLOR.cyan} amplitude={0.26} waves={26} speed={0.5} width={0.012} />
          <mesh material={materials.chrome} rotation={[-Math.PI / 2 + 0.25, 0.2, 0]}>
            <torusGeometry args={[0.92, 0.012, 8, 96]} />
          </mesh>
        </group>
      </Core>
      <LightBeam color={COLOR.silver} height={3.8} top={0.2} bottom={1.5} strength={0.03} />
      <FloorGlow size={6.5} color="#3b6f96" opacity={0.26} y={0.03} />
    </>
  );
}

/** Friends: a ring of people round a small core of turning rings. With `decor` the figures are an illustration. */
export function Connections({ people, decor = false }: { people: readonly ScenePerson[]; decor?: boolean }) {
  const { materials } = useScene();
  const rings = useRef<THREE.Group>(null);
  useSceneTime((time) => {
    rings.current?.children.forEach((ring, i) => {
      ring.rotation.x = 1.1 + i * 0.7 + time * (0.16 + i * 0.05);
      ring.rotation.y = i * 1.3 + time * 0.2;
    });
  });
  return (
    <>
      <mesh material={materials.gloss} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}>
        <circleGeometry args={[3.2, 96]} />
      </mesh>
      <Ring radius={3.2} tube={0.04} material={materials.titanium} y={0.014} />
      <Ring radius={2.3} tube={0.008} material={materials.lineCyanSoft} y={0.024} />
      <Ring radius={1.0} tube={0.008} material={materials.lineSilver} y={0.024} />
      <mesh material={materials.matte} position={[0, -0.45, 0]}>
        <cylinderGeometry args={[3.0, 1.6, 0.9, 64]} />
      </mesh>
      <Core radius={0.9} y={1.05} decor={decor}>
        <mesh material={materials.chrome}>
          <sphereGeometry args={[0.36, 40, 28]} />
        </mesh>
        <group ref={rings}>
          {[0.62, 0.8].map((radius) => (
            <mesh key={radius} material={materials.chrome}>
              <torusGeometry args={[radius, 0.014, 8, 96]} />
            </mesh>
          ))}
        </group>
      </Core>
      {people.length > 0 ? <AvatarOrbit identity="pulse" people={people} radius={2.3} period={240} scale={1.06} decor={decor} /> : null}
      <FloorGlow size={6} color="#2f9fc4" opacity={0.2} y={0.03} />
    </>
  );
}

const SLATS = 14;

/** One bay of the library wall: three shelves of upright sleeves and a line of light that marks the open one. */
function Bay({ id, angle, active, decor }: { id: string; angle: number; active: boolean; decor: boolean }) {
  const { materials, picks, store } = useScene();
  const group = useRef<THREE.Group>(null);
  const hit = useRef<THREE.Mesh>(null);
  const slats = useRef<THREE.InstancedMesh>(null);
  const light = useRef<THREE.Mesh>(null);
  const back = useRef<THREE.Mesh>(null);
  const geometry = useMemo(() => new THREE.BoxGeometry(0.045, 0.52, 0.34), []);
  const glow = useMemo(() => new THREE.MeshBasicMaterial({ color: COLOR.cyan, toneMapped: false, transparent: true }), []);
  const wash = useMemo(() => new THREE.MeshBasicMaterial({ color: COLOR.cyan, toneMapped: false, transparent: true, opacity: 0, depthWrite: false }), []);
  useEffect(() => () => void (geometry.dispose(), glow.dispose(), wash.dispose()), [geometry, glow, wash]);
  const lit = useSmoothDamping(() => {
    const hover = store.get().hover;
    return active ? 1 : hover?.kind === "spot" && hover.id === id ? 0.6 : 0;
  }, 0.14);

  useLayoutEffect(() => {
    if (!slats.current) return;
    const dummy = new THREE.Object3D();
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < SLATS; i++) {
        dummy.position.set(-0.52 + i * 0.08, 0.5 + row * 0.72, 0);
        dummy.rotation.set(0, 0, i % 5 === 3 ? 0.12 : 0);
        dummy.updateMatrix();
        slats.current.setMatrixAt(row * SLATS + i, dummy.matrix);
      }
    }
    slats.current.instanceMatrix.needsUpdate = true;
  }, []);
  useFrame(() => {
    if (group.current) group.current.position.set(Math.sin(angle) * (3.0 - lit.current * 0.22), 0, -Math.cos(angle) * (3.0 - lit.current * 0.22) + 0.6);
    if (light.current) (light.current.material as THREE.MeshBasicMaterial).opacity = 0.12 + lit.current * 0.88;
    // The open section also glows from behind its covers, so it reads at a glance and not only by its top line.
    if (back.current) (back.current.material as THREE.MeshBasicMaterial).opacity = lit.current * 0.3;
  });
  useEffect(() => {
    const mesh = hit.current;
    if (!mesh || decor) return;
    return picks.add({ object: mesh, target: () => ({ kind: "spot", id }) });
  }, [picks, id, decor]);

  return (
    <group ref={group} rotation={[0, -angle, 0]}>
      <mesh material={materials.matte} position={[0, 1.3, -0.2]}>
        <boxGeometry args={[1.3, 2.6, 0.06]} />
      </mesh>
      {[0.2, 0.92, 1.64, 2.36].map((y) => (
        <mesh key={y} material={materials.titanium} position={[0, y, 0]}>
          <boxGeometry args={[1.34, 0.04, 0.42]} />
        </mesh>
      ))}
      <instancedMesh ref={slats} args={[geometry, materials.aluminium, SLATS * 3]} frustumCulled={false} />
      <mesh ref={light} material={glow} position={[0, 2.63, 0.02]}>
        <boxGeometry args={[1.3, 0.05, 0.04]} />
      </mesh>
      <mesh ref={back} material={wash} position={[0, 1.3, -0.16]}>
        <planeGeometry args={[1.26, 2.5]} />
      </mesh>
      <mesh ref={hit} position={[0, 1.3, 0]}>
        <boxGeometry args={[1.36, 2.7, 0.5]} />
        <meshBasicMaterial visible={false} />
      </mesh>
    </group>
  );
}

/** Library: a curved wall of shelves, one bay for each real section, warm light from one side. */
export function Shelves({ spots, active, decor = false }: { spots: readonly string[]; active: string | null; decor?: boolean }) {
  const { materials } = useScene();
  const spread = 0.52;
  return (
    <>
      <mesh material={materials.gloss} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}>
        <circleGeometry args={[3.6, 96]} />
      </mesh>
      <Ring radius={3.6} tube={0.03} material={materials.warmAluminium} y={0.014} />
      <mesh material={materials.matte} position={[0, -0.5, 0]}>
        <cylinderGeometry args={[3.4, 2, 1, 64]} />
      </mesh>
      {spots.map((id, i) => (
        <Bay key={id} id={id} angle={(i - (spots.length - 1) / 2) * spread} active={id === active} decor={decor} />
      ))}
      {/* A light added after the scene has started would make every material rebuild its shader: the journey goes without. */}
      {decor ? null : <pointLight position={[-2.6, 2.2, 2.4]} color={COLOR.warm} intensity={14} distance={8} decay={1.7} />}
      <FloorGlow size={6} color="#b98d5c" opacity={0.2} y={0.03} />
    </>
  );
}

export function DestinationScene({ spec, people, layout, onBuilt }: { spec: DestinationSpec; people: readonly ScenePerson[]; layout: UniverseLayout; onBuilt: () => void }) {
  const { store } = useScene();
  const root = useRef<THREE.Group>(null);
  useEffect(() => {
    onBuilt();
  }, [onBuilt]);
  // Dragging the centre turns the whole place; it eases to a stop.
  useFrame(({ invalidate }, delta) => {
    const rotation = store.rotations.core;
    if (step(rotation, Math.min(delta, 0.05))) invalidate();
    if (root.current) root.current.rotation.y = rotation.angle;
  }, -1.1);

  return (
    <>
      <fogExp2 attach="fog" args={[COLOR.deep, 0.014]} />
      <Atmosphere />
      <LightingSystem layout={layout} only={spec.kind === "friends" ? "pulse" : "midnight"} />
      <group ref={root}>
        {spec.kind === "discover" ? <Gallery /> : spec.kind === "friends" ? <Connections people={people} /> : <Shelves spots={spec.spots ?? []} active={spec.active ?? null} />}
      </group>
      <ParticleField count={200} inner={4} outer={11} thickness={6} color={COLOR.silver} size={0.04} speed={0.008} seed={47} opacity={0.4} />
    </>
  );
}
