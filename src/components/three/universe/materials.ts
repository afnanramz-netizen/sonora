import * as THREE from "three";

import type { RoomIdentity } from "@/features/universe/types";

import { brushedNormalMap, fabricNormalMap, glowTexture, grooveNormalMap } from "./textures";

/**
 * The shared materials of the universe (docs/sonora-redesign/MATERIAL_AND_LIGHTING.md). Made once per scene
 * and shared by every mesh, which keeps memory and shader start-up small. `dispose()` frees all of it.
 */
export const COLOR = {
  obsidian: "#05080d",
  deep: "#0a111a",
  midnight: "#101b27",
  cyan: "#75d8ed",
  silver: "#b7c8d4",
  white: "#f0f4f6",
  warm: "#d9c3a5",
} as const;

export const IDENTITY_LIGHT: Record<RoomIdentity, string> = {
  midnight: "#c9d6e2",
  pulse: COLOR.cyan,
  lounge: COLOR.warm,
};

/** A light line: not lit by the scene, and bright enough to glow when bloom is on. */
function lineMaterial(color: string, strength: number, opacity = 1) {
  return new THREE.MeshBasicMaterial({
    color: new THREE.Color(color).multiplyScalar(strength),
    toneMapped: false,
    transparent: opacity < 1,
    opacity,
    depthWrite: opacity >= 1,
  });
}

/** Smoked, satin figure with a soft rim of light on its edges, so people read as presences, not as dolls. */
function presenceMaterial(rim: string) {
  const material = new THREE.MeshPhysicalMaterial({ color: "#52687f", metalness: 0.6, roughness: 0.28, clearcoat: 0.7, clearcoatRoughness: 0.2 });
  const rimColor = { value: new THREE.Color(rim) };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRim = rimColor;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uRim;")
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\n  float rimAmount = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 2.4);\n  totalEmissiveRadiance += uRim * (rimAmount * 1.25 + 0.05);",
      );
  };
  material.customProgramCacheKey = () => "sonora-presence";
  return material;
}

export function createMaterials() {
  const textures = { brushed: brushedNormalMap(), grooves: grooveNormalMap(), fabric: fabricNormalMap(), glow: glowTexture() };

  const materials = {
    titanium: new THREE.MeshPhysicalMaterial({
      color: "#76879a",
      metalness: 1,
      roughness: 0.4,
      normalMap: textures.brushed,
      normalScale: new THREE.Vector2(0.22, 0.22),
      envMapIntensity: 0.95,
      side: THREE.DoubleSide,
    }),
    chrome: new THREE.MeshPhysicalMaterial({ color: "#bccad5", metalness: 1, roughness: 0.11, envMapIntensity: 0.95 }),
    silverCore: new THREE.MeshPhysicalMaterial({
      color: "#b7c8d4",
      metalness: 1,
      roughness: 0.19,
      normalMap: textures.grooves,
      normalScale: new THREE.Vector2(0.35, 0.35),
      clearcoat: 0.5,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.15,
      side: THREE.DoubleSide,
    }),
    aluminium: new THREE.MeshStandardMaterial({ color: "#9fb0bd", metalness: 0.92, roughness: 0.46 }),
    warmAluminium: new THREE.MeshStandardMaterial({ color: "#a89a86", metalness: 0.9, roughness: 0.42 }),
    matte: new THREE.MeshStandardMaterial({ color: "#070b11", metalness: 0.1, roughness: 0.82, side: THREE.DoubleSide }),
    gloss: new THREE.MeshPhysicalMaterial({ color: "#04070c", metalness: 0.4, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.06 }),
    smokedGlass: new THREE.MeshPhysicalMaterial({
      color: "#152638",
      metalness: 0.3,
      roughness: 0.1,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    /** The clear case round a floating cover. */
    case: new THREE.MeshPhysicalMaterial({
      color: "#a9c2d4",
      metalness: 0.2,
      roughness: 0.04,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
      envMapIntensity: 1.8,
      transparent: true,
      opacity: 0.17,
      depthWrite: false,
    }),
    fabric: new THREE.MeshPhysicalMaterial({
      color: "#322d28",
      roughness: 0.94,
      metalness: 0,
      sheen: 1,
      sheenColor: new THREE.Color("#b09f8a"),
      sheenRoughness: 0.55,
      normalMap: textures.fabric,
      normalScale: new THREE.Vector2(0.5, 0.5),
      side: THREE.DoubleSide,
    }),
    lineSilver: lineMaterial(COLOR.silver, 1.25),
    lineCyan: lineMaterial(COLOR.cyan, 1.5),
    lineCyanSoft: lineMaterial(COLOR.cyan, 0.75),
    lineWarm: lineMaterial(COLOR.warm, 1.2),
    presence: {
      midnight: presenceMaterial(IDENTITY_LIGHT.midnight),
      pulse: presenceMaterial(IDENTITY_LIGHT.pulse),
      lounge: presenceMaterial(IDENTITY_LIGHT.lounge),
    },
  };

  const dispose = () => {
    for (const texture of Object.values(textures)) texture.dispose();
    for (const entry of Object.values(materials)) {
      if (entry instanceof THREE.Material) entry.dispose();
      else for (const inner of Object.values(entry)) inner.dispose();
    }
  };

  return { ...materials, textures, dispose };
}

export type UniverseMaterials = ReturnType<typeof createMaterials>;
