"use client";

import * as THREE from "three";

import { useScene } from "../scene-context";

/** Small architectural pieces the three rooms share. Each room arranges them differently. */

/**
 * How finely a ring is drawn. A line of light thinner than 2 cm has four sides (its roundness cannot be seen), a rim
 * has six. A small ring needs fewer steps round it than a large one for the same smoothness: about one step every
 * 17 cm, never fewer than 40 for a full circle and never more than 88. (Redesign Stage 9: the home scene has thirty
 * of these, and every one is drawn twice where the floor mirrors.)
 */
export const ringSides = (tube: number) => (tube < 0.02 ? 4 : 6);
export const ringSteps = (radius: number, arc = Math.PI * 2) => Math.max(12, Math.round(Math.min(88, Math.max(40, radius * 36)) * (arc / (Math.PI * 2))));

/** A thin ring lying flat (or a part of one): rims, floor traces and light lines. */
export function Ring({
  radius,
  tube,
  material,
  y = 0,
  arc = Math.PI * 2,
  turn = 0,
}: {
  radius: number;
  tube: number;
  material: THREE.Material;
  y?: number;
  arc?: number;
  turn?: number;
}) {
  return (
    <mesh material={material} position={[0, y, 0]} rotation={[-Math.PI / 2, 0, turn]}>
      <torusGeometry args={[radius, tube, ringSides(tube), ringSteps(radius, arc), arc]} />
    </mesh>
  );
}

/** A soft pool of light on a floor. */
export function FloorGlow({ size, color, opacity, y = 0 }: { size: number; color: string; opacity: number; y?: number }) {
  const { materials } = useScene();
  return (
    <mesh position={[0, y, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[size, size]} />
      <meshBasicMaterial map={materials.textures.glow} color={color} transparent opacity={opacity} depthWrite={false} blending={THREE.AdditiveBlending} />
    </mesh>
  );
}

export const BEAM_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vView;
  void main() {
    vUv = uv;
    vNormalView = normalize(normalMatrix * normal);
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    vView = -view.xyz;
    gl_Position = projectionMatrix * view;
  }
`;

export const BEAM_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uStrength;
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vView;
  void main() {
    float edge = pow(abs(dot(normalize(vView), normalize(vNormalView))), 2.0);
    float fall = smoothstep(0.0, 0.85, vUv.y) * smoothstep(1.0, 0.8, vUv.y);
    gl_FragColor = vec4(uColor * uStrength * edge * fall, 1.0);
  }
`;

/** A faint cone of light from above: the look of volume without the cost of it. */
export function LightBeam({ color, height, top = 0.25, bottom = 2.2, strength = 0.055 }: { color: string; height: number; top?: number; bottom?: number; strength?: number }) {
  return (
    <mesh position={[0, height / 2, 0]} renderOrder={3}>
      <cylinderGeometry args={[top, bottom, height, 48, 1, true]} />
      <shaderMaterial
        vertexShader={BEAM_VERTEX}
        fragmentShader={BEAM_FRAGMENT}
        uniforms={{ uColor: { value: new THREE.Color(color) }, uStrength: { value: strength } }}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}
