"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { useScene, useSceneTime } from "./scene-context";
import { seeded } from "./textures";

/** Motes near the pointer's ray are pushed out of its way, on the graphics chip: no work per particle in code. */
const PARTICLE_VERTEX = /* glsl */ `
  uniform vec3 uRayOrigin;
  uniform vec3 uRayDirection;
  uniform float uPush;
  uniform float uScale;
  uniform float uSize;
  varying float vStir;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vec3 closest = uRayOrigin + uRayDirection * dot(world.xyz - uRayOrigin, uRayDirection);
    vec3 away = world.xyz - closest;
    float near = max(0.0, 1.0 - length(away) / 1.9);
    vStir = near * uPush;
    world.xyz += normalize(away + 0.0001) * near * near * uPush * 1.6;
    vec4 view = viewMatrix * world;
    gl_Position = projectionMatrix * view;
    gl_PointSize = uSize * (1.0 + vStir * 1.2) * uScale / -view.z;
  }
`;

const PARTICLE_FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vStir;
  void main() {
    float alpha = texture2D(uMap, gl_PointCoord).a * uOpacity * (1.0 + vStir * 1.5);
    gl_FragColor = vec4(uColor * (1.0 + vStir), alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function dim(material: THREE.ShaderMaterial, opacity: number): void {
  material.uniforms.uOpacity!.value = opacity;
}

/** Fine motes of light in a ring-shaped cloud that turns very slowly. One draw call. */
export function ParticleField({
  count,
  inner,
  outer,
  thickness,
  color,
  size = 0.05,
  speed = 0.02,
  seed = 1,
  opacity = 0.7,
  level,
}: {
  count: number;
  inner: number;
  outer: number;
  thickness: number;
  color: string;
  size?: number;
  speed?: number;
  seed?: number;
  opacity?: number;
  /** Dims the whole cloud (0 to 1), read every frame: for a scene that changes its own light. */
  level?: { current: number };
}) {
  const { materials, tier, field } = useScene();
  const amount = tier === "full" ? count : Math.round(count * 0.35);

  const cloud = useMemo(() => {
    const random = seeded(seed);
    const positions = new Float32Array(amount * 3);
    for (let i = 0; i < amount; i++) {
      const angle = random() * Math.PI * 2;
      const radius = inner + random() * (outer - inner);
      positions.set([Math.sin(angle) * radius, (random() - 0.5) * thickness * (0.35 + random()), Math.cos(angle) * radius], i * 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const material = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERTEX,
      fragmentShader: PARTICLE_FRAGMENT,
      // The pointer uniforms are the shared ones: moving the mouse updates every cloud at once.
      uniforms: { ...field, uColor: { value: new THREE.Color(color) }, uSize: { value: size }, uOpacity: { value: opacity }, uMap: { value: materials.textures.glow } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    return { geometry, material };
  }, [amount, inner, outer, thickness, color, size, seed, opacity, materials, field]);
  useEffect(() => () => void (cloud.geometry.dispose(), cloud.material.dispose()), [cloud]);

  const points = useRef<THREE.Points>(null);
  useSceneTime((time) => {
    if (points.current) points.current.rotation.y = time * speed;
    if (level) dim(cloud.material, opacity * level.current);
  });

  return <points ref={points} geometry={cloud.geometry} material={cloud.material} frustumCulled={false} />;
}
