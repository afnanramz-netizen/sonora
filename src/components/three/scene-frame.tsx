"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { useTheme } from "@/components/providers/theme-provider";
import { cn } from "@/lib/utils/cn";

import type { AccentVariant } from "./accent-scene";
import { HeadphonesPoster } from "./headphones-poster";
import { SceneErrorBoundary } from "./scene-error-boundary";
import { shouldLoad3D } from "./scene-policy";
import { useEverInView, useInView, useSceneCapabilities } from "./use-scene-capabilities";

/**
 * The 3D scenes are loaded only in the browser, only when it is worth it, and
 * only as a code-split chunk, so the first paint never waits for Three.js.
 */
const HeroScene = dynamic(() => import("./hero-scene"), { ssr: false });
const AccentScene = dynamic(() => import("./accent-scene"), { ssr: false });

type FrameKind = { kind: "hero" } | { kind: "accent"; variant: AccentVariant };

/**
 * Shows a still `poster` first, then fades the live 3D scene in over it once
 * it has really drawn. If the device has no WebGL, asked to save data, or the
 * scene throws, the poster simply stays. The poster is always in the page, so
 * layout never jumps. The caller's `className` must position the frame
 * (`absolute inset-0` or `relative` with a size), because the layers inside
 * are absolutely positioned against it.
 */
function SceneFrame({
  poster,
  label,
  className,
  ...frame
}: {
  poster: ReactNode;
  label: string;
  className?: string;
} & FrameKind) {
  const { theme } = useTheme();
  const capabilities = useSceneCapabilities();
  const containerRef = useRef<HTMLDivElement>(null);
  const inView = useInView(containerRef);
  const everInView = useEverInView(containerRef);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  // Phones, tablets and slow connections keep the still picture (see scene-policy.ts).
  const canRender3D = shouldLoad3D(capabilities) && !failed;

  // If the graphics chip takes the picture away (a lost WebGL context), nothing is thrown: the canvas simply goes
  // blank. Listening on the way down catches it whatever canvas the scene made, and the still picture comes back.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const lost = () => setFailed(true);
    container.addEventListener("webglcontextlost", lost, true);
    return () => container.removeEventListener("webglcontextlost", lost, true);
  }, []);

  const sceneProps = {
    theme,
    active: inView,
    reducedMotion: capabilities.reducedMotion,
    mobile: capabilities.mobile,
    finePointer: capabilities.finePointer,
    onReady: () => setReady(true),
  };

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={label}
      data-scene-state={canRender3D ? (ready ? "3d" : "loading") : "poster"}
      className={className}
    >
      <div
        className={cn(
          "absolute inset-0 transition-opacity duration-1000",
          ready && canRender3D ? "opacity-0" : "opacity-100",
        )}
      >
        {poster}
      </div>
      {canRender3D && everInView ? (
        <SceneErrorBoundary onError={() => setFailed(true)}>
          <div
            className={cn(
              "absolute inset-0 transition-opacity duration-1000",
              ready ? "opacity-100" : "opacity-0",
            )}
          >
            {frame.kind === "hero" ? (
              <HeroScene {...sceneProps} />
            ) : (
              <AccentScene {...sceneProps} variant={frame.variant} />
            )}
          </div>
        </SceneErrorBoundary>
      ) : null}
    </div>
  );
}

/** The landing page hero: chrome headphones above a reflective platform. */
export function HeroHeadphones({ className }: { className?: string }) {
  return (
    <SceneFrame
      kind="hero"
      label="Chrome headphones floating above a reflective circular platform"
      poster={<HeadphonesPoster />}
      className={className}
    />
  );
}

/** A liquid-chrome accent for the sign-in pages. */
export function LiquidMetal({
  variant = "ribbon",
  className,
}: {
  variant?: AccentVariant;
  className?: string;
}) {
  return (
    <SceneFrame
      kind="accent"
      variant={variant}
      label="Flowing liquid chrome ribbons"
      poster={<LiquidMetalPoster variant={variant} />}
      className={className}
    />
  );
}

function LiquidMetalPoster({ variant }: { variant: AccentVariant }) {
  if (variant === "headphones") {
    return <HeadphonesPoster className="scale-110" />;
  }
  return (
    <svg viewBox="0 0 400 600" className="size-full" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="lm-a" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="0.3" stopColor="#74b8de" stopOpacity="0.95" />
          <stop offset="0.65" stopColor="#10304a" stopOpacity="0.95" />
          <stop offset="1" stopColor="#c6ebf8" stopOpacity="0.95" />
        </linearGradient>
      </defs>
      <path d="M340 20 C 120 70, 60 230, 220 300 C 380 370, 330 520, 80 580 C 250 520, 250 420, 150 350 C 10 260, 120 90, 340 20 Z" fill="url(#lm-a)" />
      <path d="M390 160 C 250 200, 210 300, 300 360 C 230 330, 190 250, 250 190 C 290 150, 350 150, 390 160 Z" fill="url(#lm-a)" opacity="0.7" />
    </svg>
  );
}
