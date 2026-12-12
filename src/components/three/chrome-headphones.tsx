"use client";

import type { ThreeElements } from "@react-three/fiber";
import { useMemo } from "react";
import * as THREE from "three";

import { chromeMaterialProps } from "./scene-materials";

/**
 * Procedural over-ear headphones: polished chrome shell, flat chrome headband
 * with a soft padded underside, dark glass ear-cup faces with an icy inlay,
 * and leather-look cushions. Built entirely from geometry (no model file), in
 * a coordinate system where the head sits at the origin and 1 unit is about
 * 10 cm. The cups face outwards along the X axis.
 */

const CUP_X = 1.3;
const CUP_Y = -0.1;
const BAND_HALF_WIDTH = 1.24;
const BAND_BASE_Y = 0.78;
const BAND_HEIGHT = 1.02;

/** Points of the headband arc, from the right cup over the top to the left cup. */
function headbandPoints(scale = 1, from = 0, to = 1, segments = 96): THREE.Vector3[] {
  const points: THREE.Vector3[] = [];
  for (let i = 0; i <= segments; i += 1) {
    const phi = Math.PI * (from + (to - from) * (i / segments));
    const c = Math.cos(phi);
    const s = Math.sin(phi);
    // A slightly squared arc: the band rises steeply, then rounds over the top.
    const x = BAND_HALF_WIDTH * Math.sign(c) * Math.abs(c) ** 0.88 * scale;
    const y = BAND_BASE_Y + BAND_HEIGHT * s ** 0.92 * scale;
    points.push(new THREE.Vector3(x, y, 0));
  }
  return points;
}

/** The cup's outer shell as a surface of revolution (axis = local Y). */
function useShellProfile(): THREE.Vector2[] {
  return useMemo(() => {
    const curve = new THREE.SplineCurve([
      new THREE.Vector2(0.5, -0.17),
      new THREE.Vector2(0.58, -0.15),
      new THREE.Vector2(0.64, -0.08),
      new THREE.Vector2(0.655, 0.02),
      new THREE.Vector2(0.61, 0.12),
      new THREE.Vector2(0.5, 0.19),
      new THREE.Vector2(0.28, 0.215),
      new THREE.Vector2(0.0, 0.22),
    ]);
    return curve.getPoints(56);
  }, []);
}

interface Materials {
  chrome: THREE.MeshPhysicalMaterial;
  glass: THREE.MeshPhysicalMaterial;
  leather: THREE.MeshPhysicalMaterial;
  pad: THREE.MeshPhysicalMaterial;
  glow: THREE.MeshStandardMaterial;
}

function useHeadphoneMaterials(): Materials {
  return useMemo(
    () => ({
      chrome: new THREE.MeshPhysicalMaterial({
        ...chromeMaterialProps,
        clearcoat: 0.5,
        clearcoatRoughness: 0.04,
        side: THREE.DoubleSide,
      }),
      glass: new THREE.MeshPhysicalMaterial({
        color: "#04090e",
        metalness: 0.55,
        roughness: 0.06,
        clearcoat: 1,
        clearcoatRoughness: 0.02,
        envMapIntensity: 1.1,
      }),
      leather: new THREE.MeshPhysicalMaterial({
        color: "#0c1822",
        roughness: 0.52,
        metalness: 0,
        sheen: 1,
        sheenRoughness: 0.45,
        sheenColor: new THREE.Color("#5b86a0"),
        clearcoat: 0.25,
        clearcoatRoughness: 0.55,
      }),
      pad: new THREE.MeshPhysicalMaterial({
        color: "#0a141c",
        roughness: 0.62,
        sheen: 1,
        sheenRoughness: 0.5,
        sheenColor: new THREE.Color("#4a7088"),
      }),
      glow: new THREE.MeshStandardMaterial({
        color: "#baf0ff",
        emissive: new THREE.Color("#4fd2ff"),
        emissiveIntensity: 2.4,
        toneMapped: false,
      }),
    }),
    [],
  );
}

function EarCup({ side, materials }: { side: 1 | -1; materials: Materials }) {
  const profile = useShellProfile();
  const { chrome, glass, leather, glow } = materials;

  return (
    <group
      position={[side * CUP_X, CUP_Y, 0]}
      // Local Y is the cup axis; turn it to point out of the head.
      rotation={[0, 0, side === 1 ? -Math.PI / 2 : Math.PI / 2]}
    >
      {/* Outer shell */}
      <mesh material={chrome}>
        <latheGeometry args={[profile, 80]} />
      </mesh>

      {/* Dark glass face and its chrome bezel */}
      <mesh material={glass} position={[0, 0.224, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.37, 72]} />
      </mesh>
      <mesh material={chrome} position={[0, 0.215, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.385, 0.022, 20, 96]} />
      </mesh>

      {/* Icy inlay ring and centre emblem */}
      <mesh material={glow} position={[0, 0.228, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.2, 0.007, 12, 96]} />
      </mesh>
      <mesh material={chrome} position={[0, 0.23, 0]}>
        <cylinderGeometry args={[0.07, 0.07, 0.014, 40]} />
      </mesh>

      {/* Rim where the shell meets the cushion */}
      <mesh material={chrome} position={[0, -0.155, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.56, 0.034, 20, 96]} />
      </mesh>

      {/* Cushion: a soft torus, flattened along the cup axis */}
      <mesh material={leather} position={[0, -0.27, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[1, 1, 0.86]}>
        <torusGeometry args={[0.45, 0.175, 40, 96]} />
      </mesh>

      {/* The dark driver visible inside the cushion */}
      <mesh position={[0, -0.34, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.34, 48]} />
        <meshStandardMaterial color="#03070a" roughness={0.9} />
      </mesh>
    </group>
  );
}

export function ChromeHeadphones(props: ThreeElements["group"]) {
  const materials = useHeadphoneMaterials();
  const { chrome, pad, glow } = materials;

  const bandCurve = useMemo(() => new THREE.CatmullRomCurve3(headbandPoints(1)), []);
  const padCurve = useMemo(
    () => new THREE.CatmullRomCurve3(headbandPoints(0.9, 0.2, 0.8, 64)),
    [],
  );
  const inlayCurve = useMemo(() => new THREE.CatmullRomCurve3(headbandPoints(1.045, 0.08, 0.92, 96)), []);

  return (
    <group {...props}>
      {/* Headband: a flat chrome strap (the round tube is stretched along Z) */}
      <mesh material={chrome} scale={[1, 1, 2.9]}>
        <tubeGeometry args={[bandCurve, 160, 0.075, 24, false]} />
      </mesh>
      {/* Padded underside */}
      <mesh material={pad} scale={[1, 1, 2.5]} position={[0, -0.02, 0]}>
        <tubeGeometry args={[padCurve, 96, 0.082, 20, false]} />
      </mesh>
      {/* Thin glowing line along the top */}
      <mesh material={glow} position={[0, 0.0, 0]}>
        <tubeGeometry args={[inlayCurve, 160, 0.011, 8, false]} />
      </mesh>

      {/* Sliders and collars that join the band to each cup */}
      {([1, -1] as const).map((side) => (
        <group key={side} position={[side * (BAND_HALF_WIDTH + 0.04), 0, 0]}>
          <mesh material={chrome} position={[0, 0.62, 0]}>
            <cylinderGeometry args={[0.062, 0.062, 0.5, 28]} />
          </mesh>
          <mesh material={chrome} position={[0, 0.5, 0]}>
            <capsuleGeometry args={[0.1, 0.16, 12, 24]} />
          </mesh>
          <mesh material={chrome} position={[0, 0.83, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.085, 0.022, 12, 40]} />
          </mesh>
        </group>
      ))}

      <EarCup side={1} materials={materials} />
      <EarCup side={-1} materials={materials} />
    </group>
  );
}
