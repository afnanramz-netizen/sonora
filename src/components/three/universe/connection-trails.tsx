"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { activeRoom } from "@/features/universe/interaction/store";
import type { RoomIdentity } from "@/features/universe/types";

import { pushFromPointer } from "./pointer";
import { useScene, useSceneTime, useSmoothDamping } from "./scene-context";
import { seeded } from "./textures";

/**
 * Light that joins things: a thin path with pulses running along it, and fine particles drifting the same
 * way. These are decoration that stands for connection between people. They do not show, and are not tied to,
 * what anyone is hearing.
 */
const TRAIL_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const TRAIL_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uSpeed;
  uniform float uOffset;
  uniform float uBoost;
  varying vec2 vUv;
  void main() {
    float ends = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
    float travel = fract(vUv.x * 2.0 - uTime * uSpeed + uOffset);
    float pulse = smoothstep(0.55, 1.0, travel) * smoothstep(1.0, 0.985, travel);
    gl_FragColor = vec4(uColor * (0.14 + uBoost * 0.55 + pulse * (1.6 + uBoost * 2.0)) * ends, 1.0);
  }
`;

export function ConnectionTrail({
  curve,
  color,
  thickness = 0.014,
  speed = 0.18,
  offset = 0,
  particles = 0,
  room,
}: {
  curve: THREE.Curve<THREE.Vector3>;
  color: string;
  thickness?: number;
  speed?: number;
  offset?: number;
  particles?: number;
  /** The room this path leads to: it lights up when that room is awake. */
  room?: RoomIdentity;
}) {
  const { materials, tier, store, field } = useScene();
  const boost = useSmoothDamping(() => (room && activeRoom(store.get()) === room ? 1 : 0), 0.14);
  const amount = tier === "full" ? particles : Math.round(particles / 2);

  const tube = useMemo(() => new THREE.TubeGeometry(curve, 96, thickness, 6, false), [curve, thickness]);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: TRAIL_VERTEX,
        fragmentShader: TRAIL_FRAGMENT,
        uniforms: { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 }, uSpeed: { value: speed }, uOffset: { value: offset }, uBoost: { value: 0 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    [color, speed, offset],
  );

  const dust = useMemo(() => {
    const random = seeded(Math.round(offset * 1000) + 41);
    const lead = Array.from({ length: amount }, () => ({ at: random(), pace: 0.6 + random() * 0.8, spread: new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(0.28) }));
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(amount * 3), 3));
    const look = new THREE.PointsMaterial({ color, map: materials.textures.glow, size: 0.11, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    return { lead, geometry, look };
  }, [amount, color, materials, offset]);

  useEffect(() => () => tube.dispose(), [tube]);
  useEffect(() => () => material.dispose(), [material]);
  useEffect(() => () => void (dust.geometry.dispose(), dust.look.dispose()), [dust]);

  const line = useRef<THREE.Mesh>(null);
  const motes = useRef<THREE.Points>(null);
  const point = useMemo(() => new THREE.Vector3(), []);
  useSceneTime((time) => {
    if (line.current) {
      const uniforms = (line.current.material as THREE.ShaderMaterial).uniforms;
      uniforms.uTime!.value = time;
      uniforms.uBoost!.value = boost.current;
    }
    if (!motes.current) return;
    const attribute = motes.current.geometry.getAttribute("position") as THREE.BufferAttribute;
    dust.lead.forEach((particle, i) => {
      const along = (particle.at + time * speed * 0.28 * particle.pace) % 1;
      pushFromPointer(curve.getPoint(along, point).add(particle.spread), field);
      attribute.setXYZ(i, point.x, point.y, point.z);
    });
    attribute.needsUpdate = true;
  });

  return (
    <>
      <mesh ref={line} geometry={tube} material={material} />
      {amount > 0 ? <points ref={motes} geometry={dust.geometry} material={dust.look} frustumCulled={false} /> : null}
    </>
  );
}
