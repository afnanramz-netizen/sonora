"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";

import { ChromeHeadphones } from "./chrome-headphones";
import { FloatingDetails, ReadyNotifier, type SceneProps } from "./hero-scene";
import { LiquidRibbon, type RibbonShape } from "./liquid-ribbon";
import { StudioEnvironment, chromeMaterialProps } from "./scene-materials";

export type AccentVariant = "headphones" | "ribbon";

const RIBBON_MAIN: RibbonShape = {
  turns: 0.8,
  radius: 2.1,
  swell: 0.4,
  rise: 2.9,
  width: 0.46,
  twist: 1.5,
  phase: 0.3,
};

const RIBBON_THIN: RibbonShape = {
  turns: 0.65,
  radius: 1.7,
  swell: 0.28,
  rise: 2.1,
  width: 0.22,
  twist: 2.2,
  phase: 0.72,
};

function SlowSpin({
  children,
  reducedMotion,
  speed = 0.12,
}: {
  children: ReactNode;
  reducedMotion: boolean;
  speed?: number;
}) {
  const group = useRef<THREE.Group>(null);
  useFrame((state) => {
    if (!group.current || reducedMotion) return;
    const t = state.clock.elapsedTime;
    group.current.rotation.y = Math.sin(t * speed * 2) * 0.35 - 0.5;
    group.current.position.y = Math.sin(t * 0.8) * 0.08;
  });
  return (
    <group ref={group} rotation={[0.08, -0.5, -0.04]}>
      {children}
    </group>
  );
}

/**
 * A smaller, platform-free scene for the sign-in pages: either a pair of
 * floating headphones among ribbons, or a pure liquid-metal ribbon sculpture.
 */
export default function AccentScene({
  theme,
  active,
  reducedMotion,
  mobile,
  onReady,
  variant = "ribbon",
}: SceneProps & { variant?: AccentVariant }) {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(true), 1800);
    return () => window.clearTimeout(timer);
  }, []);

  const animating = active && !reducedMotion;
  const silver = useMemo(
    () => new THREE.MeshPhysicalMaterial({ ...chromeMaterialProps, side: THREE.DoubleSide, clearcoat: 0.7 }),
    [],
  );

  return (
    <Canvas
      frameloop={animating || !settled ? "always" : "demand"}
      dpr={mobile ? [1, 1.4] : [1, 1.8]}
      camera={{ position: [0, 0.3, 11.5], fov: 30 }}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      onCreated={({ gl }) => {
        gl.toneMappingExposure = 1.3;
      }}
      style={{ background: "transparent" }}
    >
      <StudioEnvironment theme={theme} />
      <ambientLight intensity={theme === "dark" ? 0.12 : 0.35} />
      <directionalLight position={[4, 6, 5]} intensity={theme === "dark" ? 1.1 : 1.7} color="#e4f7ff" />
      <pointLight position={[-4.5, 1, 3]} intensity={theme === "dark" ? 26 : 12} color="#5cd6ff" />

      {variant === "headphones" ? (
        <SlowSpin reducedMotion={reducedMotion}>
          <group scale={0.95}>
            <ChromeHeadphones />
          </group>
        </SlowSpin>
      ) : null}

      <LiquidRibbon shape={RIBBON_MAIN} animate={animating} position={[0, 0, -0.6]} />
      <LiquidRibbon shape={RIBBON_THIN} animate={animating} speed={0.8} material={silver} position={[0.3, 0.3, 0.4]} />
      <FloatingDetails reducedMotion={reducedMotion} />

      <ReadyNotifier onReady={onReady} />
    </Canvas>
  );
}
