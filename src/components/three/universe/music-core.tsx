"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { damp } from "@/features/universe/layout";
import { step } from "@/features/universe/interaction/rotation";

import { COLOR } from "./materials";
import { ParticleField } from "./particle-field";
import { useScene, useSceneTime, useSmoothDamping } from "./scene-context";
import { SoundWaveRing } from "./sound-wave-rings";

/**
 * The centre of the universe: a silver sphere cut into bands, each grooved like a record, with a living
 * cyan light inside that shows through the cuts. Wave-shaped rings circle it.
 */
const RADIUS = 1.58;

export const ENERGY_VERTEX = /* glsl */ `
  varying vec3 vPoint;
  varying vec3 vNormalView;
  varying vec3 vView;
  void main() {
    vPoint = position;
    vNormalView = normalize(normalMatrix * normal);
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    vView = -view.xyz;
    gl_Position = projectionMatrix * view;
  }
`;

/** `uLevel` dims the light (1 = as on the home page); `uSolid` below 1 lets the sphere dissolve into grains. */
export const ENERGY_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uBoost;
  uniform float uLevel;
  uniform float uSolid;
  varying vec3 vPoint;
  varying vec3 vNormalView;
  varying vec3 vView;
  void main() {
    if (uSolid < 1.0 && fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) > uSolid) discard;
    float longitude = atan(vPoint.x, vPoint.z);
    float flow = sin(vPoint.y * 9.0 + sin(longitude * 3.0 + uTime * 0.7) * 1.6 - uTime * 1.3);
    float fine = sin(longitude * 14.0 - uTime * 2.1 + vPoint.y * 5.0);
    float energy = pow(max(flow, 0.0), 3.0) * 0.8 + pow(max(fine, 0.0), 12.0) * 0.5;
    float facing = max(dot(normalize(vView), normalize(vNormalView)), 0.0);
    vec3 deep = vec3(0.005, 0.03, 0.06);
    vec3 cyan = vec3(0.18, 0.69, 0.84);
    vec3 color = (deep + cyan * (energy * (1.35 + uBoost * 1.4) + pow(1.0 - facing, 2.0) * (0.6 + uBoost * 0.6))) * uLevel;
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** Bands of the shell: from, to (share of the way from top to bottom), how far round, and how fast it turns. */
/**
 * How many rows of faces a band of the shell needs from top to bottom: a narrow band is nearly flat that way, so two
 * or three are enough; the caps need more. (Ten for every band drew 15,000 triangles where 6,000 look the same.)
 */
export const bandRows = (band: { from: number; to: number }) => Math.max(2, Math.round((band.to - band.from) * 40));

export const BANDS = [
  { from: 0.0, to: 0.165, sweep: 1, turn: 0 },
  { from: 0.19, to: 0.265, sweep: 0.86, turn: 0.11 },
  { from: 0.29, to: 0.42, sweep: 1, turn: 0 },
  { from: 0.446, to: 0.482, sweep: 0.72, turn: -0.17 },
  { from: 0.518, to: 0.556, sweep: 0.8, turn: 0.14 },
  { from: 0.58, to: 0.714, sweep: 1, turn: 0 },
  { from: 0.74, to: 0.815, sweep: 0.9, turn: -0.09 },
  { from: 0.84, to: 1.0, sweep: 1, turn: 0 },
] as const;

export function MusicCore() {
  const { materials, tier, store, picks } = useScene();
  const group = useRef<THREE.Group>(null);
  const spin = useRef<THREE.Group>(null);
  const waves = useRef<THREE.Group>(null);
  const hit = useRef<THREE.Mesh>(null);
  const pointed = useSmoothDamping(() => (store.get().hover?.kind === "core" ? 1 : 0), 0.14);
  const surge = useRef(0);
  const bands = useRef<THREE.Group>(null);
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uBoost: { value: 0 }, uLevel: { value: 1 }, uSolid: { value: 1 } }), []);
  const energy = useRef<THREE.ShaderMaterial>(null);

  useSceneTime((time) => {
    if (energy.current) {
      energy.current.uniforms.uTime!.value = time;
      energy.current.uniforms.uBoost!.value = Math.min(1, pointed.current * 0.6 + surge.current);
    }
    if (group.current) group.current.position.y = Math.sin(time * 0.42) * 0.08;
    bands.current?.children.forEach((band, i) => {
      const spin = BANDS[i]!.turn;
      if (spin) band.rotation.y = time * spin + i * 1.9;
    });
  });

  useFrame(({ invalidate }, delta) => {
    const seconds = Math.min(delta, 0.05);
    const rotation = store.rotations.core;
    if (step(rotation, seconds)) invalidate();
    if (spin.current) spin.current.rotation.y = rotation.angle;
    // A click makes the waves surge and settle.
    const last = store.pulses.core;
    const age = last ? (performance.now() - last) / 1000 : 9;
    const goal = age < 0.25 ? 1 : 0;
    const next = damp(surge.current, goal, seconds, goal ? 0.05 : 0.35);
    surge.current = next < 0.004 && !goal ? 0 : next;
    if (surge.current) invalidate();
    const lift = 1 + pointed.current * 0.7 + surge.current * 2.4;
    waves.current?.scale.set(1 + surge.current * 0.08, lift, 1 + surge.current * 0.08);
  });

  useEffect(() => {
    const mesh = hit.current;
    if (!mesh) return;
    return picks.add({ object: mesh, target: () => ({ kind: "core" }) });
  }, [picks]);

  return (
    <group ref={group}>
      <mesh ref={hit}>
        <sphereGeometry args={[RADIUS * 1.12, 20, 14]} />
        <meshBasicMaterial visible={false} />
      </mesh>
      <group ref={spin}>
      <group rotation={[0.16, 0, -0.11]}>
        <mesh>
          <sphereGeometry args={[RADIUS * 0.9, 48, 32]} />
          <shaderMaterial ref={energy} vertexShader={ENERGY_VERTEX} fragmentShader={ENERGY_FRAGMENT} uniforms={uniforms} />
        </mesh>
        <group ref={bands}>
          {BANDS.map((band) => (
            <mesh key={band.from} material={materials.silverCore}>
              <sphereGeometry args={[RADIUS, 96, bandRows(band), 0, Math.PI * 2 * band.sweep, band.from * Math.PI, (band.to - band.from) * Math.PI]} />
            </mesh>
          ))}
        </group>
      </group>

      </group>

      <group ref={waves}>
      <SoundWaveRing radius={2.18} color={COLOR.cyan} amplitude={0.3} waves={34} speed={0.5} width={0.026} tilt={[0.2, 0, -0.14]} />
      <SoundWaveRing radius={2.55} color={COLOR.silver} amplitude={0.18} waves={52} speed={-0.36} width={0.012} opacity={0.6} tilt={[-0.12, 0, 0.1]} />
      <SoundWaveRing radius={3.05} color={COLOR.cyan} amplitude={0.14} waves={60} speed={0.27} width={0.008} opacity={0.4} tilt={[0.07, 0, -0.04]} />
      </group>
      <group rotation={[0.2, 0, -0.14]}>
        <mesh material={materials.chrome} rotation={[-Math.PI / 2, 0, 0]}>
          <torusGeometry args={[1.86, 0.02, 8, 128]} />
        </mesh>
      </group>
      <ParticleField count={tier === "full" ? 420 : 300} inner={1.9} outer={3.5} thickness={1.5} color={COLOR.cyan} size={0.055} speed={0.05} seed={11} />
    </group>
  );
}
