"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

import type { ResolvedTheme } from "@/lib/theme/theme";

import { ChromeHeadphones } from "./chrome-headphones";
import { LiquidRibbon, type RibbonShape } from "./liquid-ribbon";
import { Platform } from "./platform";
import {
  StudioEnvironment,
  chromeMaterialProps,
  iceChromeMaterialProps,
} from "./scene-materials";

export interface SceneProps {
  theme: ResolvedTheme;
  /** False while the scene is scrolled out of view: rendering pauses. */
  active: boolean;
  reducedMotion: boolean;
  mobile: boolean;
  finePointer: boolean;
  /** Called once the first frames have been drawn. */
  onReady: () => void;
}

/** A wide, slow loop that sweeps behind the headphones. */
const RIBBON_ICE: RibbonShape = {
  turns: 0.62,
  radius: 4.3,
  swell: 0.45,
  rise: 2.4,
  width: 0.34,
  twist: 1.1,
  phase: 0.62,
};

/** A thin silver thread that crosses in front and below. */
const RIBBON_SILVER: RibbonShape = {
  turns: 0.5,
  radius: 3.6,
  swell: 0.3,
  rise: 1.6,
  width: 0.2,
  twist: 1.7,
  phase: 0.03,
};

/** Tells the page once the scene has really been drawn, so the poster can fade. */
export function ReadyNotifier({ onReady }: { onReady: () => void }) {
  const frames = useRef(0);
  const done = useRef(false);
  useFrame(() => {
    frames.current += 1;
    if (!done.current && frames.current > 3) {
      done.current = true;
      onReady();
    }
  });
  return null;
}

/**
 * Slow sway, gentle floating and (on desktop) a soft follow of the pointer.
 * With reduced motion it simply holds a good three-quarter pose.
 */
function HeadphonesRig({
  reducedMotion,
  finePointer,
  scale = 1,
}: {
  reducedMotion: boolean;
  finePointer: boolean;
  scale?: number;
}) {
  const group = useRef<THREE.Group>(null);
  const pointer = useRef({ x: 0, y: 0 });

  useEffect(() => {
    if (!finePointer || reducedMotion) return;
    const onMove = (event: PointerEvent) => {
      pointer.current.x = (event.clientX / window.innerWidth) * 2 - 1;
      pointer.current.y = (event.clientY / window.innerHeight) * 2 - 1;
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, [finePointer, reducedMotion]);

  useFrame((state, delta) => {
    const target = group.current;
    if (!target || reducedMotion) return;
    const t = state.clock.elapsedTime;
    const yaw = -0.55 + Math.sin(t * 0.32) * 0.3 + pointer.current.x * 0.32;
    const pitch = 0.1 + Math.sin(t * 0.47) * 0.035 + pointer.current.y * 0.1;
    target.rotation.y = THREE.MathUtils.damp(target.rotation.y, yaw, 3.2, delta);
    target.rotation.x = THREE.MathUtils.damp(target.rotation.x, pitch, 3.2, delta);
    target.position.y = 0.55 + Math.sin(t * 0.85) * 0.09;
  });

  return (
    <group ref={group} position={[0, 0.55, 0]} rotation={[0.1, -0.55, -0.04]} scale={scale}>
      <ChromeHeadphones />
    </group>
  );
}

/** Small chrome and glass objects drifting around the main piece. */
export function FloatingDetails({ reducedMotion }: { reducedMotion: boolean }) {
  const group = useRef<THREE.Group>(null);
  const chrome = useMemo(
    () => new THREE.MeshPhysicalMaterial({ ...chromeMaterialProps, clearcoat: 0.6 }),
    [],
  );
  const ice = useMemo(
    () => new THREE.MeshPhysicalMaterial({ ...iceChromeMaterialProps, clearcoat: 0.6 }),
    [],
  );
  const glass = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({
        color: "#cfefff",
        metalness: 0.1,
        roughness: 0.04,
        transparent: true,
        opacity: 0.35,
        clearcoat: 1,
        envMapIntensity: 1.6,
      }),
    [],
  );

  useFrame((state) => {
    if (!group.current || reducedMotion) return;
    const t = state.clock.elapsedTime;
    group.current.children.forEach((child, index) => {
      child.position.y += Math.sin(t * 0.8 + index * 1.7) * 0.0016;
      child.rotation.y += 0.004 + index * 0.0007;
      child.rotation.x += 0.002;
    });
  });

  return (
    <group ref={group}>
      <mesh material={chrome} position={[-3.1, 1.9, 0.6]}>
        <sphereGeometry args={[0.19, 48, 48]} />
      </mesh>
      <mesh material={glass} position={[3.2, 2.3, -0.4]} rotation={[1.1, 0.4, 0]}>
        <torusGeometry args={[0.42, 0.05, 24, 80]} />
      </mesh>
      <mesh material={ice} position={[-3.5, -0.2, -0.8]} rotation={[0.4, 0.6, 0.2]}>
        <icosahedronGeometry args={[0.16, 1]} />
      </mesh>
      <mesh material={chrome} position={[3.3, 0.4, 0.9]}>
        <sphereGeometry args={[0.11, 32, 32]} />
      </mesh>
    </group>
  );
}

export default function HeroScene({
  theme,
  active,
  reducedMotion,
  mobile,
  finePointer,
  onReady,
}: SceneProps) {
  // Keep drawing for a moment so the generated reflections settle, then stop
  // completely for visitors who asked for less motion.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(true), 1800);
    return () => window.clearTimeout(timer);
  }, []);

  const animating = active && !reducedMotion;
  const frameloop = animating || !settled ? "always" : "demand";
  const silver = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({
        ...chromeMaterialProps,
        side: THREE.DoubleSide,
        clearcoat: 0.7,
      }),
    [],
  );

  return (
    <Canvas
      frameloop={frameloop}
      dpr={mobile ? [1, 1.5] : [1, 2]}
      camera={{ position: [0, 1.1, 10.2], fov: 30, near: 0.1, far: 60 }}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      onCreated={({ gl }) => {
        gl.toneMappingExposure = 1.35;
      }}
      style={{ background: "transparent" }}
    >
      <StudioEnvironment theme={theme} />
      <ambientLight intensity={theme === "dark" ? 0.12 : 0.35} />
      <directionalLight position={[4, 6, 5]} intensity={theme === "dark" ? 1.1 : 1.7} color="#e4f7ff" />
      <pointLight position={[-4.5, 1, 3]} intensity={theme === "dark" ? 28 : 12} color="#5cd6ff" />

      <HeadphonesRig reducedMotion={reducedMotion} finePointer={finePointer} scale={mobile ? 0.95 : 1.08} />
      <Platform theme={theme} reflective={!mobile} position={[0, -1.2, 0]} scale={0.82} />

      <LiquidRibbon shape={RIBBON_ICE} animate={animating} position={[0, 0.2, -2]} />
      <LiquidRibbon
        shape={RIBBON_SILVER}
        animate={animating}
        speed={0.8}
        position={[0.2, -0.5, 0.5]}
        material={silver}
      />
      <FloatingDetails reducedMotion={reducedMotion} />

      <ReadyNotifier onReady={onReady} />
    </Canvas>
  );
}
