"use client";

import { useEffect, useState, useSyncExternalStore, type RefObject } from "react";

import { useMediaQuery } from "@/hooks/use-media-query";

import { isSlowConnection } from "./scene-policy";

/**
 * What this device can reasonably do for the 3D scenes. The scenes are an
 * enhancement: every page must look finished without them, so any "no" here
 * simply keeps the static poster.
 */
export interface SceneCapabilities {
  /** The browser can create a WebGL context. */
  webgl: boolean;
  /** The visitor asked the system for less motion. */
  reducedMotion: boolean;
  /** A phone-sized screen: lighter rendering. */
  mobile: boolean;
  /** A mouse or trackpad is the main pointer (pointer parallax makes sense). */
  finePointer: boolean;
  /** The visitor asked the browser to save data, or the connection is slow. */
  saveData: boolean;
}

let webglSupport: boolean | undefined;

/** Creates a throw-away context once, then releases it right away. */
function detectWebGL(): boolean {
  if (webglSupport !== undefined) return webglSupport;
  try {
    const canvas = document.createElement("canvas");
    const gl = (canvas.getContext("webgl2") ?? canvas.getContext("webgl")) as
      | WebGLRenderingContext
      | WebGL2RenderingContext
      | null;
    webglSupport = Boolean(gl);
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    webglSupport = false;
  }
  return webglSupport;
}

interface NetworkInformationLike {
  saveData?: boolean;
  effectiveType?: string;
}

function detectSaveData(): boolean {
  const connection = (navigator as Navigator & { connection?: NetworkInformationLike })
    .connection;
  return connection?.saveData === true || isSlowConnection(connection?.effectiveType);
}

const noopSubscribe = () => () => {};

export function useSceneCapabilities(): SceneCapabilities {
  const webgl = useSyncExternalStore(noopSubscribe, detectWebGL, () => false);
  const saveData = useSyncExternalStore(noopSubscribe, detectSaveData, () => false);
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const mobile = useMediaQuery("(max-width: 767px)");
  const finePointer = useMediaQuery("(pointer: fine)");
  return { webgl, saveData, reducedMotion, mobile, finePointer };
}

/**
 * True once the element has been on screen at least once. A scene that is never
 * scrolled to (or sits in a hidden panel) is never loaded.
 */
export function useEverInView(ref: RefObject<Element | null>, rootMargin = "200px"): boolean {
  const unsupported = typeof IntersectionObserver === "undefined";
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element || unsupported) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setSeen(true);
          observer.disconnect();
        }
      },
      { rootMargin },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, rootMargin, unsupported]);

  return seen || unsupported;
}

/** True while the element is on screen, so off-screen scenes can stop rendering. */
export function useInView(ref: RefObject<Element | null>, rootMargin = "120px"): boolean {
  const [inView, setInView] = useState(true);

  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => setInView(entry?.isIntersecting ?? true),
      { rootMargin },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, rootMargin]);

  return inView;
}
