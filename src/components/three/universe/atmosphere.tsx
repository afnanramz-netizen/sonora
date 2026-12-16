"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { useScene, useSceneTime } from "./scene-context";
import { seeded } from "./textures";

/**
 * The dusk around the universe: a sky that lifts towards a cool horizon, sparse stars and a soft mist far
 * below. One shader and one set of points, so it costs very little.
 */
const SKY_VERTEX = /* glsl */ `
  varying vec3 vDirection;
  void main() {
    vDirection = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT = /* glsl */ `
  varying vec3 vDirection;
  void main() {
    float height = vDirection.y;
    vec3 zenith = vec3(0.0011, 0.0021, 0.0042);
    vec3 horizon = vec3(0.0042, 0.0115, 0.0255);
    vec3 below = vec3(0.0006, 0.0012, 0.0026);
    vec3 color = mix(horizon, zenith, smoothstep(-0.12, 0.34, height));
    color = mix(color, below, smoothstep(-0.16, -0.5, height));
    // A cool glow behind the music core.
    float glow = pow(max(dot(vDirection, normalize(vec3(0.0, -0.03, -1.0))), 0.0), 9.0);
    color += vec3(0.002, 0.012, 0.022) * glow;
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function Atmosphere() {
  const { materials, tier } = useScene();
  const count = tier === "full" ? 520 : 220;

  const stars = useMemo(() => {
    const random = seeded(3);
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const azimuth = random() * Math.PI * 2;
      const height = Math.pow(random(), 1.4) * 0.85 - 0.04;
      const radius = 62;
      const flat = Math.sqrt(1 - height * height);
      positions.set([Math.cos(azimuth) * flat * radius, height * radius, Math.sin(azimuth) * flat * radius], i * 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    return geometry;
  }, [count]);
  useEffect(() => () => stars.dispose(), [stars]);

  const starMaterial = useMemo(
    () => new THREE.PointsMaterial({ color: "#c9dcea", size: 1.5, sizeAttenuation: false, transparent: true, opacity: 0.55, depthWrite: false, fog: false, map: materials.textures.glow }),
    [materials],
  );
  useEffect(() => () => starMaterial.dispose(), [starMaterial]);

  const points = useRef<THREE.Points>(null);
  useSceneTime((time) => {
    if (points.current) points.current.rotation.y = time * 0.0025;
  });

  return (
    <>
      <mesh renderOrder={-2} frustumCulled={false}>
        <sphereGeometry args={[70, 32, 24]} />
        <shaderMaterial vertexShader={SKY_VERTEX} fragmentShader={SKY_FRAGMENT} side={THREE.BackSide} depthWrite={false} fog={false} />
      </mesh>
      <points ref={points} geometry={stars} material={starMaterial} />
      {/* Mist far below the rooms: gives depth without a floor. */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -9.5, -6]}>
        <planeGeometry args={[60, 40]} />
        <meshBasicMaterial map={materials.textures.glow} color="#163a55" transparent opacity={0.22} depthWrite={false} blending={THREE.AdditiveBlending} fog={false} />
      </mesh>
    </>
  );
}
