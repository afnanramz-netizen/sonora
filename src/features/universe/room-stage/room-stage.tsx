"use client";

import { Pause, Play } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { SceneErrorBoundary } from "@/components/three/scene-error-boundary";
import type { SceneStats } from "@/components/three/universe/universe-canvas";
import { useInView } from "@/components/three/use-scene-capabilities";
import { Avatar } from "@/components/ui/avatar";
import { hueFromId } from "@/lib/profiles/profile";
import { cn } from "@/lib/utils/cn";

import { useUniverseDevice } from "../hooks/use-universe-device";
import { createInteractionStore } from "../interaction/store";
import { hasProfile, targetName, type Target } from "../interaction/targets";
import { mayAskFor3D, universeTier } from "../quality";
import type { RoomIdentity, RoomScene, ScenePerson } from "../types";
import { STAGE_ROLE_LABEL } from "./stage-people";

/** The same 3D code as the home page (already downloaded if the visitor came from there), fetched only when used. */
const UniverseCanvas = dynamic(() => import("@/components/three/universe/universe-canvas"), { ssr: false });

export interface RoomStageProps {
  identity: RoomIdentity;
  roomName: string;
  /** Real members only (see stage-people.ts). */
  people: readonly ScenePerson[];
  /** The room's shared playback: true, false, or null when there is none to show. */
  playing: boolean | null;
  /** Called when the room or its centre is clicked: take the visitor to the music. */
  onShowMusic?: () => void;
  className?: string;
}

/**
 * The room's own 3D environment, as a layer over the header of its page. It adds nothing to what the page
 * already knows: the figures are the members it is given, and the scene only "plays" while the room does. On a
 * phone, without a graphics chip, on a slow connection or after an error it stays out of the way and the room's
 * ordinary cover shows (a phone may ask for the 3D). It never covers the music player.
 */
export function RoomStage({ identity, roomName, people: given, playing, onShowMusic, className }: RoomStageProps) {
  // The page re-renders often (clocks, chat); the scene should only change when the people really do.
  const key = given.map((entry) => `${entry.id}:${entry.name}:${entry.avatarUrl ?? ""}:${entry.relation}:${entry.online}`).join("|");
  const [held, setHeld] = useState({ key, people: given });
  if (held.key !== key) setHeld({ key, people: given });
  const people = held.people;
  const single = useMemo(() => ({ playing }), [playing]);
  const stage = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const device = useUniverseDevice();
  const inView = useInView(stage);
  const router = useRouter();
  const [store] = useState(createInteractionStore);
  const interaction = useSyncExternalStore(store.subscribe, store.get, store.get);

  const [asked, setAsked] = useState(false);
  const [slow, setSlow] = useState(false);
  const [paused, setPaused] = useState(false);
  const [failed, setFailed] = useState(false);
  const [readyCanvas, setReadyCanvas] = useState(0);
  // A page you leave is kept hidden, not destroyed: each time it comes back the canvas is made anew.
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
  const show3D = tier !== "still" && canvas.live && !failed;
  const ready = show3D && readyCanvas === canvas.number;

  const scenes = useMemo<RoomScene[]>(
    () => [{ id: "stage", identity, name: roomName, description: "", people, listeningNow: null, members: null, example: false }],
    [identity, roomName, people],
  );
  const latest = useRef({ people, onShowMusic });
  useEffect(() => {
    latest.current = { people, onShowMusic };
  }, [people, onShowMusic]);

  const onPick = useCallback(
    (target: Target | null, pointerType: string) => {
      if (!target) return store.hover(null);
      if (target.kind === "person") {
        const person = latest.current.people[target.index];
        // A mouse goes straight to the profile; a finger first shows who it is, and a second tap opens it.
        if (hasProfile(person) && (pointerType === "mouse" || targetName(store.get().hover) === targetName(target))) router.push(`/u/${person.username}`);
        else store.hover(target);
        return;
      }
      latest.current.onShowMusic?.();
    },
    [router, store],
  );
  const onAnchor = useCallback((name: string, x: number, y: number) => {
    const element = card.current;
    const box = stage.current;
    if (!element || !box || !name.startsWith("person:")) return;
    const width = element.offsetWidth;
    const left = Math.min(Math.max(x + 40 + width < box.clientWidth ? x + 40 : x - 40 - width, 8), box.clientWidth - width - 8);
    // Below the row of controls in the top corner.
    const top = Math.min(Math.max(y - element.offsetHeight * 0.8, 64), box.clientHeight - element.offsetHeight - 8);
    element.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }, []);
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
    element.dataset.music = stats.music;
  }, []);

  const hover = interaction.hover;
  const person = hover?.kind === "person" && !interaction.dragging ? people[hover.index] : undefined;

  return (
    <div
      ref={stage}
      data-room-stage={show3D ? (ready ? "3d" : "loading") : "cover"}
      data-stage-tier={tier}
      data-stage-identity={identity}
      data-stage-figures={people.length}
      data-stage-playing={playing === null ? "none" : String(playing)}
      data-hover={targetName(hover)}
      className={cn("overflow-hidden", className)}
      style={{ cursor: !ready ? undefined : hover?.kind === "person" ? "pointer" : interaction.dragging ? "grabbing" : hover ? "grab" : undefined }}
    >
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
            {/* Keeps the room's name and details readable over the scene. */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-black/85 via-black/45 to-transparent md:inset-y-0 md:right-auto md:h-auto md:w-3/5 md:bg-gradient-to-r md:from-black/85 md:via-black/45" />
          </div>
        </SceneErrorBoundary>
      ) : null}

      {ready ? (
        <div ref={card} aria-hidden="true" className={cn("pointer-events-none absolute top-0 left-0 z-20 w-52 rounded-card border border-white/25 bg-black/80 px-3.5 py-2.5 text-left text-white transition-opacity duration-200", person ? "opacity-100" : "opacity-0")}>
          {hasProfile(person) ? (
            <>
              <p className="text-xs font-semibold text-white/70">
                {STAGE_ROLE_LABEL[person.relation ?? "member"]}
                {person.online ? " · here now" : ""}
              </p>
              <div className="mt-1 flex items-center gap-2">
                <Avatar name={person.name ?? person.username} hue={hueFromId(person.id)} src={person.avatarUrl} size="sm" />
                <p className="min-w-0 truncate font-semibold">{person.name}</p>
              </div>
              <p className="mt-1 text-xs text-white/70">@{person.username} · click to view profile</p>
            </>
          ) : null}
        </div>
      ) : null}

      <div className="absolute top-3 right-3 z-20 flex items-center gap-2">
        {ready && playing !== null ? (
          <p className="rounded-full border border-white/25 bg-black/60 px-3 py-1.5 text-xs font-semibold text-white">{playing ? "Music playing" : "Music paused"}</p>
        ) : null}
        {ready && !device.reducedMotion ? (
          <button type="button" onClick={() => setPaused((value) => !value)} aria-pressed={paused} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-white/25 bg-black/60 px-4 text-sm font-semibold text-white hover:bg-black/80">
            {paused ? <Play className="size-4" aria-hidden="true" /> : <Pause className="size-4" aria-hidden="true" />}
            {paused ? "Play motion" : "Pause motion"}
          </button>
        ) : null}
        {mayAskFor3D(device) && !asked && !failed ? (
          <button type="button" onClick={() => setAsked(true)} className="inline-flex min-h-11 items-center rounded-full border border-white/25 bg-black/60 px-4 text-sm font-semibold text-white">
            View room in 3D
          </button>
        ) : null}
      </div>
    </div>
  );
}
