"use client";

import { Pause, Play } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { SceneErrorBoundary } from "@/components/three/scene-error-boundary";
import type { SceneStats } from "@/components/three/universe/universe-canvas";
import { useInView } from "@/components/three/use-scene-capabilities";
import { cn } from "@/lib/utils/cn";

import { useHoverState, useInteractionStore } from "../hooks/use-interaction";
import { useUniverseRooms } from "../hooks/use-universe-rooms";
import { hasProfile, targetName, type Target } from "../interaction/targets";
import { useCovered, useUniverseDevice } from "../hooks/use-universe-device";
import { mayAskFor3D, universeTier } from "../quality";
import { useJourney } from "../journey/journey-root";
import { PLACE_HREF } from "../journey/stations";
import { scenesFor } from "../rooms/adapter";
import { PreviewCard } from "./preview-card";

/** three.js and the scene are a separate download, fetched only in the browser and only when they will be used. */
const UniverseCanvas = dynamic(() => import("@/components/three/universe/universe-canvas"), { ssr: false });

/**
 * The stage of the universe. A still picture is always there first; the live 3D fades in over it once it has
 * really drawn. Phones, data savers and browsers without 3D keep the picture (a phone may ask for 3D). The
 * whole thing is a picture to assistive technology: the rooms are described as real text beside it.
 */
export function UniverseStage({ className }: { className?: string }) {
  const stage = useRef<HTMLDivElement>(null);
  const capabilities = useUniverseDevice();
  // What is left of the stage behind the site's header does not count as on screen: nothing is drawn for it.
  const inView = useInView(stage, "-88px 0px 120px 0px");
  const covered = useCovered(stage);
  const router = useRouter();
  const store = useInteractionStore();
  const interaction = useHoverState();
  const journey = useJourney();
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
      } else if (target.kind === "place") {
        // A far place of the journey: a finger first shows what it is, then opens it; a mouse opens it at once.
        if (pointerType === "mouse" || targetName(store.get().hover) === targetName(target)) router.push(PLACE_HREF[target.id]);
        else store.hover(target);
      } else if (target.kind === "spot") {
        store.hover(null);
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
  // Whether 3D will be drawn at all here (a page that is merely hidden for now still counts).
  const coming = tier !== "still" && !failed;
  useEffect(() => {
    store.expect(coming);
  }, [store, coming]);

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
    element.dataset.journeyAt = stats.journey;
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
                journey={journey ?? undefined}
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
          className="journey-pinned absolute top-3 right-3 z-20 inline-flex min-h-11 items-center gap-2 rounded-full border border-control-edge bg-canvas/85 px-4 text-sm font-semibold text-ink-muted hover:text-ink md:top-24 md:right-5"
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
