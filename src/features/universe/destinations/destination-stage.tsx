"use client";

import { Pause, Play } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { SceneErrorBoundary } from "@/components/three/scene-error-boundary";
import type { SceneStats } from "@/components/three/universe/universe-canvas";
import { useInView } from "@/components/three/use-scene-capabilities";
import { cn } from "@/lib/utils/cn";

import { useUniverseDevice } from "../hooks/use-universe-device";
import { createInteractionStore } from "../interaction/store";
import { hasProfile, targetName, type Target } from "../interaction/targets";
import { mayAskFor3D, universeTier } from "../quality";
import type { RoomScene, ScenePerson } from "../types";
import { arrivalAt } from "./destination-data";

const UniverseCanvas = dynamic(() => import("@/components/three/universe/universe-canvas"), { ssr: false });

export interface DestinationStageProps {
  kind: "discover" | "friends" | "library";
  /** One short, true line about this place, shown in the band. */
  caption: string;
  /** Friends: the people to stand in the ring (real friends only). */
  people?: readonly ScenePerson[];
  /** Library: its sections, in order, and the one that is open. */
  spots?: readonly { id: string; label: string }[];
  active?: string | null;
  /** The centre was clicked (search, add a friend...). `coreHint` says what that does. */
  onCore?: () => void;
  coreHint?: string;
  /** A library shelf was clicked. */
  onSpot?: (id: string) => void;
  /** A gallery panel was clicked. */
  onPanel?: () => void;
  panelHint?: string;
  className?: string;
}

const NO_PEOPLE: readonly ScenePerson[] = [];
/** The three places, in the order the app's menu lists them. Each band points to the other two. */
const PLACES = [
  { kind: "discover", label: "Discover", href: "/discover" },
  { kind: "friends", label: "Friends", href: "/friends" },
  { kind: "library", label: "Library", href: "/library" },
] as const;
const IDENTITY = { discover: "midnight", friends: "pulse", library: "lounge" } as const;

/**
 * A band under a page's heading showing that page's place in the universe. It is an extra way in, never the only
 * one: everything it does (search, open a section, open a friend's profile) is also on the page as an ordinary
 * control. On a phone it is a slim strip that offers the 3D; without a graphics chip it stays a quiet backdrop.
 */
export function DestinationStage({ kind, caption, people: given = NO_PEOPLE, spots, active = null, onCore, coreHint, onSpot, onPanel, panelHint, className }: DestinationStageProps) {
  const key = given.map((entry) => `${entry.id}:${entry.name}:${entry.avatarUrl ?? ""}`).join("|");
  const [held, setHeld] = useState({ key, people: given });
  if (held.key !== key) setHeld({ key, people: given });
  const people = held.people;

  const stage = useRef<HTMLDivElement>(null);
  const device = useUniverseDevice();
  const inView = useInView(stage);
  const router = useRouter();
  // A destination turns only a little: its panels and shelves must stay facing the visitor to be pointed at.
  const [store] = useState(() => createInteractionStore(0.4));
  const interaction = useSyncExternalStore(store.subscribe, store.get, store.get);
  const [asked, setAsked] = useState(false);
  const [slow, setSlow] = useState(false);
  const [paused, setPaused] = useState(false);
  const [failed, setFailed] = useState(false);
  const [readyCanvas, setReadyCanvas] = useState(0);
  // `arrive`: which side the camera swings in from, decided each time this place comes on screen.
  const [canvas, setCanvas] = useState({ live: false, number: 0, arrive: 0 });
  useEffect(() => {
    const idle = window.requestIdleCallback ?? ((callback: () => void) => window.setTimeout(callback, 200));
    const cancel = window.cancelIdleCallback ?? window.clearTimeout;
    const id = idle(
      () => {
        const arrive = arrivalAt(kind);
        setCanvas(({ number }) => ({ live: true, number: number + 1, arrive }));
      },
      { timeout: 1200 },
    );
    return () => {
      cancel(id);
      setCanvas(({ number }) => ({ live: false, number, arrive: 0 }));
    };
  }, [kind]);

  const base = universeTier(device, asked);
  const tier = base === "full" && slow ? "lite" : base;
  const show3D = tier !== "still" && canvas.live && !failed;
  const ready = show3D && readyCanvas === canvas.number;

  const spotIds = (spots ?? []).map((spot) => spot.id).join(",");
  const single = useMemo(() => ({ playing: null, destination: { kind, spots: spotIds ? spotIds.split(",") : [], active } }), [kind, spotIds, active]);
  const scenes = useMemo<RoomScene[]>(() => [{ id: `destination-${kind}`, identity: IDENTITY[kind], name: kind, description: "", people, listeningNow: null, members: null, example: false }], [kind, people]);
  const latest = useRef({ people, onCore, onSpot, onPanel });
  useEffect(() => {
    latest.current = { people, onCore, onSpot, onPanel };
  }, [people, onCore, onSpot, onPanel]);

  const onPick = useCallback(
    (target: Target | null, pointerType: string) => {
      if (!target) return store.hover(null);
      const again = targetName(store.get().hover) === targetName(target);
      // A finger first shows what a thing is; the second tap does it. A mouse acts at once.
      if (pointerType !== "mouse" && !again) return store.hover(target);
      if (target.kind === "person") {
        const person = latest.current.people[target.index];
        if (hasProfile(person)) router.push(`/u/${person.username}`);
      } else if (target.kind === "spot") latest.current.onSpot?.(target.id);
      else if (target.kind === "album") latest.current.onPanel?.();
      else if (target.kind === "core") latest.current.onCore?.();
    },
    [router, store],
  );
  const onAnchor = useCallback(() => undefined, []);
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
  }, []);

  const hover = interaction.dragging ? null : interaction.hover;
  const person = hover?.kind === "person" ? people[hover.index] : undefined;
  const hint =
    hover?.kind === "person" && hasProfile(person)
      ? `${person.name} · @${person.username} · view profile`
      : hover?.kind === "spot"
        ? `Open ${spots?.find((spot) => spot.id === hover.id)?.label ?? "section"}`
        : hover?.kind === "core"
          ? (coreHint ?? "")
          : hover?.kind === "album"
            ? (panelHint ?? "")
            : "";
  const clickable = hover !== null && hint !== "";

  return (
    <div
      ref={stage}
      data-destination={kind}
      data-destination-state={show3D ? (ready ? "3d" : "loading") : "plain"}
      data-destination-tier={tier}
      data-destination-figures={people.length}
      data-destination-active={active ?? ""}
      data-destination-arrive={canvas.arrive}
      data-hover={targetName(hover)}
      className={cn("relative mt-6 overflow-hidden rounded-card border border-border-strong bg-[#05080d] text-white", show3D ? "h-64 md:h-[21rem]" : "h-16 md:h-[21rem]", className)}
      style={{ cursor: !ready ? undefined : clickable ? "pointer" : interaction.dragging ? "grabbing" : undefined }}
    >
      <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(60rem_22rem_at_78%_40%,#12283a_0%,transparent_70%)]" />
      {show3D ? (
        <SceneErrorBoundary onError={() => setFailed(true)}>
          <div aria-hidden="true" className={cn("absolute inset-0 transition-opacity duration-1000", ready ? "opacity-100" : "opacity-0")}>
            <UniverseCanvas
              key={canvas.number}
              rooms={scenes}
              tier={tier === "full" ? "full" : "lite"}
              store={store}
              paused={paused}
              reducedMotion={device.reducedMotion}
              single={single}
              arrive={canvas.arrive}
              active={inView}
              parallax={device.finePointer && !device.reducedMotion}
              freeTop={0.02}
              freeBottom={0.04}
              onPick={onPick}
              onAnchor={onAnchor}
              onReady={onReady}
              onSlow={onSlow}
              onLost={onLost}
              onStats={onStats}
            />
            <div className="pointer-events-none absolute inset-y-0 left-0 hidden w-1/2 bg-gradient-to-r from-black/80 to-transparent md:block" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/85 to-transparent md:hidden" />
          </div>
        </SceneErrorBoundary>
      ) : null}

      {/* Phones keep the app's own bottom menu for this; the strip there has no room for a second one. */}
      <nav aria-label="Places in your universe" className="absolute top-3 left-5 z-20 hidden items-center gap-1 md:flex">
        {/* The way back to the centre: the home page's universe, where the journey through all of these starts. */}
        <Link href="/" className="inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold text-white/65 hover:bg-white/5 hover:text-white">
          Universe
        </Link>
        <span aria-hidden="true" className="h-4 w-px bg-white/20" />
        {PLACES.map((place) =>
          place.kind === kind ? (
            <span key={place.kind} aria-current="page" className="inline-flex min-h-11 items-center rounded-full border border-white/25 bg-white/10 px-4 text-sm font-semibold text-white">
              {place.label}
            </span>
          ) : (
            <Link key={place.kind} href={place.href} className="inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold text-white/65 hover:bg-white/5 hover:text-white">
              {place.label}
            </Link>
          ),
        )}
      </nav>

      {/* Wide: the words sit at the left, the scene at the right. Phone with the 3D open: the words go underneath it. */}
      <div className={cn("pointer-events-none absolute inset-y-0 left-0 flex flex-col gap-1 px-5 md:max-w-[60%] md:justify-end md:px-7 md:pb-6", show3D ? "justify-end pb-3" : "max-w-[60%] justify-center")}>
        <p className="text-sm font-semibold text-white/90 md:text-base">{caption}</p>
        <p aria-hidden="true" data-destination-hint="" className="hidden min-h-5 text-xs text-[#75d8ed] md:block">
          {ready ? hint : ""}
        </p>
      </div>

      <div className="absolute top-2.5 right-2.5 z-20 flex items-center gap-2 md:top-3 md:right-3">
        {ready && !device.reducedMotion ? (
          <button type="button" onClick={() => setPaused((value) => !value)} aria-pressed={paused} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-white/25 bg-black/60 px-4 text-sm font-semibold text-white hover:bg-black/80">
            {paused ? <Play className="size-4" aria-hidden="true" /> : <Pause className="size-4" aria-hidden="true" />}
            {paused ? "Play motion" : "Pause motion"}
          </button>
        ) : null}
        {mayAskFor3D(device) && !asked && !failed ? (
          <button type="button" onClick={() => setAsked(true)} className="inline-flex min-h-11 items-center rounded-full border border-white/25 bg-black/60 px-4 text-sm font-semibold text-white">
            View in 3D
          </button>
        ) : null}
      </div>
    </div>
  );
}
