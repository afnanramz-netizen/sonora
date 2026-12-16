"use client";

import { useEffect, useState, useSyncExternalStore, type RefObject } from "react";

import { useSceneCapabilities } from "@/components/three/use-scene-capabilities";

import { isSoftwareRenderer, type UniverseDevice } from "../quality";

let softwareDrawing: boolean | undefined;

/** Asks a throw-away context what draws it, once, then lets it go. */
function detectSoftwareDrawing(): boolean {
  if (softwareDrawing !== undefined) return softwareDrawing;
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    softwareDrawing = gl ? isSoftwareRenderer(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER))) : false;
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    softwareDrawing = false;
  }
  return softwareDrawing;
}

const never = () => () => {};

/** How much of the stage the page's own text covers, top and bottom (0 when the text sits beside it). */
export function useCovered(stage: RefObject<HTMLDivElement | null>) {
  const [covered, setCovered] = useState({ top: 0, bottom: 0 });
  useEffect(() => {
    const element = stage.current;
    const section = element?.closest("section");
    if (!element || !section || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const box = element.getBoundingClientRect();
      if (!box.height) return;
      const above = section.querySelector("[data-universe-overlay='top']")?.getBoundingClientRect();
      const below = section.querySelector("[data-universe-overlay='bottom']")?.getBoundingClientRect();
      const overlaps = (other: DOMRect | undefined) => Boolean(other && other.bottom > box.top + 1 && other.top < box.bottom - 1);
      const top = overlaps(above) ? Math.max(0, above!.bottom - box.top) / box.height : 0;
      const bottom = overlaps(below) ? Math.max(0, box.bottom - below!.top) / box.height : 0;
      const round = (value: number) => Math.round(value * 100) / 100;
      setCovered((previous) => (previous.top === round(top) && previous.bottom === round(bottom) ? previous : { top: round(top), bottom: round(bottom) }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    for (const overlay of section.querySelectorAll("[data-universe-overlay]")) observer.observe(overlay);
    return () => observer.disconnect();
  }, [stage]);
  return covered;
}

/** What this device can do for a 3D scene, including whether its "graphics chip" is really the processor. */
export function useUniverseDevice(): UniverseDevice & { reducedMotion: boolean } {
  const basics = useSceneCapabilities();
  const software = useSyncExternalStore(never, detectSoftwareDrawing, () => false);
  return { ...basics, software };
}
