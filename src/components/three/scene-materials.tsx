"use client";

import { Lightformer, Environment } from "@react-three/drei";
import * as THREE from "three";

import type { ResolvedTheme } from "@/lib/theme/theme";

/**
 * Materials and lighting shared by the 3D scenes.
 *
 * Chrome has no colour of its own: it shows what it reflects. So the "look"
 * comes from a small studio built out of light panels (Lightformers): big soft
 * white panels give the silver, icy cyan and blue strips give the Arctic tint,
 * and dark panels give the deep contrast that makes chrome read as chrome.
 * Nothing is downloaded: the studio is generated in code.
 */

export const chromeMaterialProps = {
  color: "#dbe7ee",
  metalness: 1,
  roughness: 0.1,
  envMapIntensity: 1.5,
} as const;

export const iceChromeMaterialProps = {
  color: "#a9d4ec",
  metalness: 1,
  roughness: 0.16,
  envMapIntensity: 1.4,
} as const;

export function createRadialGlowTexture(inner: string, outer: string): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (context) {
    const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, inner);
    gradient.addColorStop(0.45, outer);
    gradient.addColorStop(1, "rgba(0,0,0,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Generated reflection studio. Re-created when the theme changes. */
export function StudioEnvironment({ theme }: { theme: ResolvedTheme }) {
  if (theme === "light") {
    return (
      <Environment key="light" resolution={256} frames={1}>
        <color attach="background" args={["#7f9db0"]} />
        <Lightformer form="rect" intensity={7} color="#ffffff" position={[0, 7, 2]} scale={[14, 4, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={4} color="#e3f6ff" position={[-7, 1, 2]} scale={[2, 9, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={4} color="#ffffff" position={[7, 2, 3]} scale={[2, 8, 1]} target={[0, 0, 0]} />
        <Lightformer form="ring" intensity={3} color="#9ad8ed" position={[0, 1, -7]} scale={8} target={[0, 0, 0]} />
        {/* Dark panels give chrome its contrast against the pale studio. */}
        <Lightformer form="rect" intensity={0.05} color="#0a1a25" position={[0, -5, 1]} scale={[16, 4, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={0.05} color="#0a1a25" position={[-4, 3, -6]} scale={[3, 6, 1]} target={[0, 0, 0]} />
      </Environment>
    );
  }

  return (
    <Environment key="dark" resolution={256} frames={1}>
      <color attach="background" args={["#050b11"]} />
      {/* Overhead softbox: the bright silver on top surfaces */}
      <Lightformer form="rect" intensity={7} color="#f2fbff" position={[0, 8, 2]} scale={[16, 5, 1]} target={[0, 0, 0]} />
      {/* Large soft front fill, so surfaces facing us show silver, not black */}
      <Lightformer form="rect" intensity={2.4} color="#cfe9f7" position={[0, 1.5, 9]} scale={[11, 5, 1]} target={[0, 0, 0]} />
      {/* Icy cyan and blue strips: the Arctic tint on the sides */}
      <Lightformer form="rect" intensity={10} color="#6fd8ff" position={[-8, 1, 0]} scale={[1.6, 10, 1]} target={[0, 0, 0]} />
      <Lightformer form="rect" intensity={7} color="#8fb8ff" position={[8, 2, 1]} scale={[1.6, 9, 1]} target={[0, 0, 0]} />
      <Lightformer form="ring" intensity={6} color="#3f7cff" position={[0, 1, -8]} scale={7} target={[0, 0, 0]} />
      {/* Low white kicker for crisp edge highlights */}
      <Lightformer form="rect" intensity={3} color="#ffffff" position={[3, -4, 5]} scale={[8, 1.2, 1]} target={[0, 0, 0]} />
    </Environment>
  );
}
