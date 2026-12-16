"use client";

import { Pause, Play } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type RefObject } from "react";

import { SceneErrorBoundary } from "@/components/three/scene-error-boundary";
import type { SceneStats } from "@/components/three/universe/universe-canvas";
import { useInView } from "@/components/three/use-scene-capabilities";
import { cn } from "@/lib/utils/cn";

import { useUniverseDevice } from "../hooks/use-universe-device";
import { createInteractionStore } from "../interaction/store";
import { targetName, type Target } from "../interaction/targets";
import { mayAskFor3D, universeTier } from "../quality";
import type { RoomScene } from "../types";
import { createFinaleStore } from "./finale-store";
import type { FinaleView } from "./finale-stage";
import { arrival, WORDS_BELOW } from "./views";

const UniverseCanvas = dynamic(() => import("@/components/three/universe/universe-canvas"), { ssr: false });

const NO_ROOMS: readonly RoomScene[] = [];

/** Lays the page's power button over the dial the scene has drawn (CSS reads these three lengths). */
function placeControl(scene: RefObject<HTMLElement | null>, x: number, y: number, radius: number): void {
  const element = scene.current;
  if (!element) return;
  element.style.setProperty("--cx", `${x.toFixed(1)}px`);
  element.style.setProperty("--cy", `${y.toFixed(1)}px`);
  element.style.setProperty("--cr", `${radius.toFixed(1)}px`);
}

/** Says on the element how far the transformation has got (0 = on, 1 = off), while it moves. */
function reportPhase(scene: RefObject<HTMLElement | null>, phase: number): void {
  const element = scene.current;
  if (element) element.dataset.phase = phase.toFixed(3);
}

/** Writes what the scene costs, and where it is, on the element: for the speed, leak and behaviour checks. */
function report(scene: RefObject<HTMLElement | null>, stats: SceneStats, phase: number): void {
  const element = scene.current;
  if (!element) return;
  element.dataset.calls = String(stats.calls);
  element.dataset.triangles = String(stats.triangles);
  element.dataset.geometries = String(stats.geometries);
  element.dataset.textures = String(stats.textures);
  element.dataset.frames = String(stats.frames);
  element.dataset.turns = stats.turns;
  element.dataset.arrival = stats.journey;
  element.dataset.phase = phase.toFixed(3);
}
/** How many grains the sculpture dissolves into: a mouse-driven computer, a tablet, a phone. */
export const GRAINS = { full: 14000, lite: 6000, phone: 3000 } as const;

/**
 * The final scene in 3D: decides whether this device draws it, mounts the shared canvas, and joins the page to it.
 * The page's scrolling moves the camera's arrival (read only, as on the home journey), the power control's state
 * goes in, and the place of the control's dial on screen comes out, so the real button can lie exactly over it.
 */
export default function FinaleLive({ scene, power, auto, onView }: { scene: RefObject<HTMLDivElement | null>; power: "on" | "off"; auto: boolean; onView: (view: FinaleView) => void }) {
  const device = useUniverseDevice();
  const inView = useInView(scene);
  const [finale] = useState(createFinaleStore);
  // The sculpture turns only a little under the hand: it is not a thing to spin.
  const [store] = useState(() => createInteractionStore(0.55));
  const interaction = useSyncExternalStore(store.subscribe, store.get, store.get);
  const [asked, setAsked] = useState(false);
  const [slow, setSlow] = useState(false);
  const [paused, setPaused] = useState(false);
  const [failed, setFailed] = useState(false);
  const [readyCanvas, setReadyCanvas] = useState(0);
  const [canvas, setCanvas] = useState({ live: false, number: 0 });
  useEffect(() => {
    const idle = window.requestIdleCallback ?? ((callback: () => void) => window.setTimeout(callback, 200));
    const cancel = window.cancelIdleCallback ?? window.clearTimeout;
    const id = idle(() => setCanvas(({ number }) => ({ live: true, number: number + 1 })), { timeout: 1200 });
    return () => {
      cancel(id);
      setCanvas(({ number }) => ({ live: false, number }));
    };
  }, []);

  const base = universeTier(device, asked);
  const tier = base === "full" && slow ? "lite" : base;
  const wanted = tier !== "still" && (auto || asked) && !failed;
  const show3D = wanted && canvas.live;
  const ready = show3D && readyCanvas === canvas.number;
  const view: FinaleView = ready ? "3d" : show3D ? "loading" : "poster";
  useEffect(() => onView(view), [onView, view]);
  useEffect(() => () => onView("poster"), [onView]);

  useEffect(() => finale.set(power), [finale, power]);

  // The arrival: how far the scene has scrolled into view. Only read; the page scrolls as it always does.
  useEffect(() => {
    const element = scene.current;
    if (!show3D || !element) return;
    let frame = 0;
    const read = () => {
      frame = 0;
      const box = element.getBoundingClientRect();
      finale.camera.progress(device.reducedMotion ? 1 : arrival(box.top, box.height, window.innerHeight));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    read();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [show3D, finale, scene, device.reducedMotion]);

  // The brand's words stand at the foot of the scene: the camera fits the sculpture into what is above them.
  const [below, setBelow] = useState(WORDS_BELOW);
  useEffect(() => {
    const words = scene.current?.querySelector<HTMLElement>(".finale-brand");
    if (!words || typeof ResizeObserver === "undefined") return;
    const measure = () => setBelow(Math.round((words.offsetHeight + 12) / 8) * 8);
    const observer = new ResizeObserver(measure);
    observer.observe(words);
    return () => observer.disconnect();
  }, [scene]);

  const settings = useMemo(
    () => ({
      store: finale,
      below,
      grains: tier === "full" ? GRAINS.full : device.mobile ? GRAINS.phone : GRAINS.lite,
      // Where the power control's dial is drawn, so the page's button lies exactly over it.
      onControl: (x: number, y: number, radius: number) => placeControl(scene, x, y, radius),
      onPhase: (phase: number) => reportPhase(scene, phase),
    }),
    [finale, below, tier, device.mobile, scene],
  );

  const onPick = useCallback(
    (target: Target | null, pointerType: string) => {
      if (target?.kind !== "core") return store.hover(null);
      // A finger first shows what the thing is; the second tap makes its light surge. A mouse acts at once.
      if (pointerType !== "mouse" && store.get().hover?.kind !== "core") return store.hover(target);
      store.burst();
    },
    [store],
  );
  const onAnchor = useCallback(() => undefined, []);
  const onReady = useCallback(() => setReadyCanvas(canvas.number), [canvas.number]);
  const onSlow = useCallback(() => setSlow(true), []);
  const onLost = useCallback(() => setFailed(true), []);
  const onStats = useCallback((stats: SceneStats) => report(scene, stats, finale.now.phase), [scene, finale]);

  const hover = interaction.dragging ? null : interaction.hover;
  const pointing = ready && hover?.kind === "core";

  return (
    <>
      {show3D ? (
        <SceneErrorBoundary onError={() => setFailed(true)}>
          <div
            aria-hidden="true"
            data-finale-tier={tier}
            data-hover={targetName(hover)}
            className={cn("finale-canvas", ready ? "opacity-100" : "opacity-0")}
            style={{ cursor: !ready ? undefined : interaction.dragging ? "grabbing" : pointing ? "grab" : undefined }}
          >
            <UniverseCanvas
              key={canvas.number}
              rooms={NO_ROOMS}
              tier={tier === "full" ? "full" : "lite"}
              store={store}
              paused={paused}
              reducedMotion={device.reducedMotion}
              finale={settings}
              active={inView}
              parallax={device.finePointer && !device.reducedMotion}
              freeTop={0}
              freeBottom={0}
              onPick={onPick}
              onAnchor={onAnchor}
              onReady={onReady}
              onSlow={onSlow}
              onLost={onLost}
              onStats={onStats}
            />
          </div>
        </SceneErrorBoundary>
      ) : null}
      <p aria-hidden="true" className={cn("finale-hint", pointing ? "opacity-100" : "opacity-0")}>
        The SONORA sound sculpture · {device.finePointer ? "drag to turn it, click to wake its light" : "tap again to wake its light"}
      </p>
      <div className="finale-tools">
        {ready && !device.reducedMotion ? (
          <button type="button" onClick={() => setPaused((value) => !value)} aria-pressed={paused} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-white/25 bg-black/60 px-4 text-sm font-semibold text-white hover:bg-black/80">
            {paused ? <Play className="size-4" aria-hidden="true" /> : <Pause className="size-4" aria-hidden="true" />}
            {paused ? "Play motion" : "Pause motion"}
          </button>
        ) : null}
        {!wanted && !failed && !asked && (mayAskFor3D(device) || tier !== "still") ? (
          <button type="button" onClick={() => setAsked(true)} className="inline-flex min-h-11 items-center rounded-full border border-white/25 bg-black/60 px-4 text-sm font-semibold text-white hover:bg-black/80">
            View in 3D
          </button>
        ) : null}
      </div>
    </>
  );
}
