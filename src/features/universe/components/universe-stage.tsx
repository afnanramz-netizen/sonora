"use client";

import { Pause, Play } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { SceneErrorBoundary } from "@/components/three/scene-error-boundary";
import type { SceneStats } from "@/components/three/universe/universe-canvas";
import { useInView, useSceneCapabilities } from "@/components/three/use-scene-capabilities";
import { cn } from "@/lib/utils/cn";

import { useHoverState, useInteractionStore } from "../hooks/use-interaction";
import { useUniverseRooms } from "../hooks/use-universe-rooms";
import { hasProfile, targetName, type Target } from "../interaction/targets";
import { isSoftwareRenderer, mayAskFor3D, universeTier } from "../quality";
import { scenesFor } from "../rooms/adapter";
import { PreviewCard } from "./preview-card";

/** three.js and the scene are a separate download, fetched only in the browser and only when they will be used. */
const UniverseCanvas = dynamic(() => import("@/components/three/universe/universe-canvas"), { ssr: false });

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
function useCovered(stage: React.RefObject<HTMLDivElement | null>) {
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

/**
 * The stage of the universe. A still picture is always there first; the live 3D fades in over it once it has
 * really drawn. Phones, data savers and browsers without 3D keep the picture (a phone may ask for 3D). The
 * whole thing is a picture to assistive technology: the rooms are described as real text beside it.
 */
export function UniverseStage({ className }: { className?: string }) {
  const stage = useRef<HTMLDivElement>(null);
  const basics = useSceneCapabilities();
  const software = useSyncExternalStore(never, detectSoftwareDrawing, () => false);
  const capabilities = { ...basics, software };
  const inView = useInView(stage);
  const covered = useCovered(stage);
  const router = useRouter();
  const store = useInteractionStore();
  const interaction = useHoverState();
  const card = useRef<HTMLDivElement>(null);
  // What the scene draws: real, visible people for someone signed in; labelled placeholders for a guest.
  const { snapshot, views } = useUniverseRooms();
  const scenes = useMemo(() => scenesFor(snapshot, snapshot.picked), [snapshot]);
  const latest = useRef(scenes);
  useEffect(() => {
    latest.current = scenes;
  }, [scenes]);

  // A click or tap on the scene. A finger first previews a figure or a cover; a mouse acts at once.
  const onPick = useCallback(
    (target: Target | null, pointerType: string) => {
      if (!target) {
        store.select(null);
        store.hover(null);
      } else if (target.kind === "room") {
        store.select(target.room);
        if (pointerType !== "mouse") store.hover(null);
      } else if (target.kind === "core") {
        store.burst();
      } else if (target.kind === "person") {
        const person = latest.current.find((room) => room.identity === target.room)?.people[target.index];
        if (hasProfile(person) && pointerType === "mouse") router.push(`/u/${person.username}`);
        else {
          store.select(target.room);
          store.hover(target);
        }
      } else if (pointerType === "mouse" || targetName(store.get().hover) === targetName(target)) {
        router.push("/discover");
      } else {
        store.hover(target);
      }
    },
    [router, store],
  );

  // The preview follows what it describes, frame by frame, and stays inside the picture.
  const onAnchor = useCallback((name: string, x: number, y: number) => {
    const element = card.current;
    const box = stage.current;
    if (!element || !box) return;
    const width = element.offsetWidth;
    const height = element.offsetHeight;
    // Beside a figure's head, on whichever side has room; centred under a room or a cover.
    const beside = name.startsWith("person:");
    const wantLeft = beside ? (x + 46 + width < box.clientWidth ? x + 46 : x - 46 - width) : x - width / 2;
    const wantTop = beside ? y - height * 0.8 : y + 10;
    const left = Math.min(Math.max(wantLeft, 8), box.clientWidth - width - 8);
    const top = Math.min(Math.max(wantTop, 8), box.clientHeight - height - 8);
    element.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    element.dataset.placed = "true";
  }, []);

  const [asked, setAsked] = useState(false);
  const [slow, setSlow] = useState(false);
  const [paused, setPaused] = useState(false);
  const [failed, setFailed] = useState(false);
  // Which canvas has drawn its first pictures (0 = none yet).
  const [readyCanvas, setReadyCanvas] = useState(0);
  // Pages you leave are kept hidden, not destroyed (Next.js "Activity"): effects stop and start again. Each time
  // they start, the canvas gets a new number and is made anew, so it never comes back holding a dead graphics
  // context or still waiting to announce itself.
  const [canvas, setCanvas] = useState({ live: false, number: 0 });

  useEffect(() => {
    const idle = window.requestIdleCallback ?? ((callback: () => void) => window.setTimeout(callback, 200));
    const cancel = window.cancelIdleCallback ?? window.clearTimeout;
    const id = idle(() => setCanvas(({ number }) => ({ live: true, number: number + 1 })), { timeout: 900 });
    return () => {
      cancel(id);
      setCanvas(({ number }) => ({ live: false, number }));
    };
  }, []);

  const base = universeTier(capabilities, asked);
  const tier = base === "full" && slow ? "lite" : base;
  const show3D = tier !== "still" && canvas.live && !failed;
  const ready = readyCanvas === canvas.number;
  const drawn = show3D && ready;
  useEffect(() => {
    store.drawn(drawn);
  }, [store, drawn]);

  const onReady = useCallback(() => setReadyCanvas(canvas.number), [canvas.number]);
  const onSlow = useCallback(() => setSlow(true), []);
  const onLost = useCallback(() => setFailed(true), []);
  const onStats = useCallback((stats: SceneStats) => {
    const element = stage.current;
    if (!element) return;
    element.dataset.calls = String(stats.calls);
    element.dataset.triangles = String(stats.triangles);
    element.dataset.geometries = String(stats.geometries);
    element.dataset.textures = String(stats.textures);
    element.dataset.frames = String(stats.frames);
    element.dataset.turns = stats.turns;
    element.dataset.push = stats.push;
  }, []);

  return (
    <div
      ref={stage}
      data-universe-state={show3D ? (ready ? "3d" : "loading") : "still"}
      data-universe-tier={tier}
      data-hover={targetName(interaction.hover)}
      data-selected={interaction.selected ?? ""}
      data-dragging={interaction.dragging ? "true" : undefined}
      data-viewer={snapshot.viewer}
      data-figures={scenes.map((scene) => scene.people.length).join(",")}
      className={cn("overflow-hidden", className)}
    >
      <div role="img" aria-label="Three example listening rooms floating around a silver sphere of light in a dark sky" className="absolute inset-0">
        <picture>
          <source media="(max-width: 1023px) and (orientation: portrait)" srcSet="/universe/universe-tall.webp" />
          {/* A fixed local still, already compressed and art-directed with <picture>. */}
          <img src="/universe/universe-wide.webp" alt="" fetchPriority="high" className={cn("size-full object-cover transition-opacity duration-1000", ready && show3D ? "opacity-0" : "opacity-100")} />
        </picture>

        {show3D ? (
          <SceneErrorBoundary onError={() => setFailed(true)}>
            <div aria-hidden="true" className={cn("absolute inset-0 transition-opacity duration-1000", ready ? "opacity-100" : "opacity-0")}>
              <UniverseCanvas
                key={canvas.number}
                rooms={scenes}
                tier={tier === "full" ? "full" : "lite"}
                store={store}
                paused={paused}
                reducedMotion={capabilities.reducedMotion}
                onPick={onPick}
                onAnchor={onAnchor}
                active={inView}
                parallax={capabilities.finePointer && !capabilities.reducedMotion}
                freeTop={covered.top}
                freeBottom={covered.bottom}
                onReady={onReady}
                onSlow={onSlow}
                onLost={onLost}
                onStats={onStats}
              />
            </div>
          </SceneErrorBoundary>
        ) : null}
        {/* On a phone the picture sits between blocks of text: fade its top and bottom into the page. */}
        <div aria-hidden="true" className="absolute inset-x-0 top-0 h-20 bg-linear-to-b from-canvas to-transparent md:hidden" />
        <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-20 bg-linear-to-t from-canvas to-transparent md:hidden" />
      </div>

      {show3D && ready ? <PreviewCard ref={card} scenes={scenes} views={views} /> : null}

      {show3D && ready && !capabilities.reducedMotion ? (
        <button
          type="button"
          onClick={() => setPaused((value) => !value)}
          aria-pressed={paused}
          className="absolute top-3 right-3 z-20 inline-flex min-h-11 items-center gap-2 rounded-full border border-control-edge bg-canvas/85 px-4 text-sm font-semibold text-ink-muted hover:text-ink md:top-24 md:right-5"
        >
          {paused ? <Play className="size-4" aria-hidden="true" /> : <Pause className="size-4" aria-hidden="true" />}
          {paused ? "Play motion" : "Pause motion"}
        </button>
      ) : null}

      {mayAskFor3D(capabilities) && !asked && !failed ? (
        <button
          type="button"
          onClick={() => setAsked(true)}
          className="absolute bottom-3 left-1/2 z-20 inline-flex min-h-11 -translate-x-1/2 items-center rounded-full border border-control-edge bg-canvas/85 px-5 text-sm font-semibold text-ink"
        >
          View in 3D
        </button>
      ) : null}
    </div>
  );
}
