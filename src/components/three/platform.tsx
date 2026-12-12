"use client";

import { MeshReflectorMaterial } from "@react-three/drei";
import type { ThreeElements } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";

import type { ResolvedTheme } from "@/lib/theme/theme";

import { chromeMaterialProps, createRadialGlowTexture } from "./scene-materials";

/**
 * The circular stage the headphones float above: a dark mirror-polished disc
 * set in a chrome rim, with an icy glowing edge and a soft pool of light. On
 * phones the live reflection is skipped (it renders the scene twice) and a
 * glossy plain material is used instead.
 */
export function Platform({
  theme,
  reflective,
  ...group
}: { theme: ResolvedTheme; reflective: boolean } & ThreeElements["group"]) {
  const dark = theme === "dark";

  const rimMaterial = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({
        ...chromeMaterialProps,
        roughness: 0.07,
        clearcoat: 0.6,
      }),
    [],
  );

  const baseMaterial = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({
        color: dark ? "#0b1822" : "#aebfca",
        metalness: 0.9,
        roughness: 0.28,
        envMapIntensity: dark ? 0.9 : 1.1,
      }),
    [dark],
  );

  const glowMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#c6f4ff",
        emissive: new THREE.Color(dark ? "#4fd2ff" : "#5cc3ec"),
        emissiveIntensity: dark ? 2.6 : 1.6,
        toneMapped: false,
      }),
    [dark],
  );

  const poolTexture = useMemo(
    () =>
      createRadialGlowTexture(
        dark ? "rgba(110,205,255,0.85)" : "rgba(120,200,235,0.7)",
        dark ? "rgba(40,110,190,0.35)" : "rgba(150,210,240,0.3)",
      ),
    [dark],
  );

  useEffect(() => () => poolTexture.dispose(), [poolTexture]);

  const topColor = dark ? "#07131c" : "#9fb3c0";

  return (
    <group {...group}>
      {/* Pool of light spilling onto the surroundings */}
      <mesh position={[0, -0.1, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[8.4, 8.4]} />
        <meshBasicMaterial map={poolTexture} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>

      {/* Body of the plinth */}
      <mesh material={baseMaterial} position={[0, 0.0, 0]}>
        <cylinderGeometry args={[2.62, 2.78, 0.3, 96]} />
      </mesh>
      {/* Chrome rim */}
      <mesh material={rimMaterial} position={[0, 0.17, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[2.58, 0.06, 24, 160]} />
      </mesh>
      {/* Glowing edge line */}
      <mesh material={glowMaterial} position={[0, 0.17, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[2.4, 0.012, 12, 160]} />
      </mesh>
      <mesh material={glowMaterial} position={[0, 0.0, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[2.8, 0.014, 12, 160]} />
      </mesh>

      {/* Mirror top */}
      <mesh position={[0, 0.17, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[2.36, 96]} />
        {reflective ? (
          <MeshReflectorMaterial
            blur={[260, 80]}
            resolution={512}
            mixBlur={1}
            mixStrength={dark ? 55 : 28}
            roughness={0.9}
            depthScale={1.1}
            minDepthThreshold={0.4}
            maxDepthThreshold={1.4}
            color={topColor}
            metalness={0.6}
            mirror={0}
          />
        ) : (
          <meshPhysicalMaterial color={topColor} metalness={0.8} roughness={0.18} clearcoat={1} />
        )}
      </mesh>
    </group>
  );
}
