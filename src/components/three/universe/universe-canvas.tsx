"use client";

import { PerformanceMonitor } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

import type { FinaleStore } from "@/features/universe/finale/finale-store";
import { FINALE_LAYOUT, finaleFramings } from "@/features/universe/finale/views";
import { CAMERA_FOV, damp, DESTINATION_LAYOUT, layoutFor, STAGE_LAYOUT, TALL_BELOW_ASPECT } from "@/features/universe/layout";
import type { InteractionStore } from "@/features/universe/interaction/store";
import type { JourneyStore } from "@/features/universe/journey/journey-store";
import type { RoomScene } from "@/features/universe/types";

import { Bloom } from "./bloom";
import { CameraController } from "./camera-controller";
import { InteractionManager, type InteractionManagerProps } from "./interaction-manager";
import { JourneyWorld } from "./journey-world";
import { BEYOND_MIRROR_LAYER, OutOfMirror } from "./out-of-mirror";
import { createMaterials } from "./materials";
import { createPickRegistry, createPointerField } from "./pointer";
import { SceneContext, setMusicLevel, useScene, type SceneSettings } from "./scene-context";
import { DestinationScene, type DestinationSpec } from "./destination-scene";
import { FinaleScene } from "./finale-scene";
import { RoomStageScene } from "./room-stage-scene";
import { SocialUniverse } from "./social-universe";

export interface SceneStats {
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  frames: number;
  /** How far each room and the core are turned, in radians. */
  turns: string;
  /** How hard particles are being pushed away from the pointer (0 to 0.7). */
  push: string;
  /** How strongly the music-like motion is moving (0 to 1). */
  music: string;
  /** Where the camera is on the journey (0 to 6), or "" when this scene has no journey. */
  journey: string;
}

export interface UniverseCanvasProps extends InteractionManagerProps {
  rooms: readonly RoomScene[];
  tier: SceneSettings["tier"];
  store: InteractionStore;
  /** "Pause motion": the ambient movement stops; pointing, turning and opening still work. */
  paused: boolean;
  reducedMotion: boolean;
  /**
   * Draw one room filling the picture (the header of its own page) instead of the whole universe. `playing` is the
   * room's real shared playback: true, false, or null when there is no shared state to show (Spotify rooms).
   */
  single?: { playing: boolean | null; destination?: DestinationSpec };
  /** The home page only: the scroll-driven journey this camera follows, and the far places it passes. */
  journey?: JourneyStore;
  /**
   * Draw the final scene (the footer's sound sculpture) instead. Its store carries the power control's
   * transformation and the camera's arrival; `onControl` says where the control's dial is on screen.
   */
  finale?: { store: FinaleStore; grains: number; below: number; onControl: (x: number, y: number, radius: number) => void; onPhase: (phase: number) => void };
  /** Radians to one side that the camera swings in from when the scene first appears (arriving from a neighbour). */
  arrive?: number;
  /** false while the scene is off screen: nothing is drawn. */
  active: boolean;
  parallax: boolean;
  freeTop: number;
  freeBottom: number;
  onReady: () => void;
  onSlow: () => void;
  onLost: () => void;
  onStats: (stats: SceneStats) => void;
}

/** The scene's own camera also sees what is kept out of the mirror floor's reflection (out-of-mirror.tsx). */
function seeBeyondMirror(camera: THREE.Camera): void {
  camera.layers.enable(BEYOND_MIRROR_LAYER);
}

/**
 * Has the graphics chip prepare every shader before the first picture is drawn. Done the ordinary way, the
 * first frame freezes the page while they are built; asked like this, the browser builds them on the side.
 * (With the glow pass the scene is drawn into an off-screen buffer, which needs its own variants.)
 */
function Prepare({ offscreen, onDone }: { offscreen: boolean; onDone: () => void }) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  useEffect(() => {
    let cancelled = false;
    const target = offscreen ? new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }) : null;
    gl.setRenderTarget(target);
    const pending = gl.compileAsync(scene, camera);
    gl.setRenderTarget(null);
    void pending
      .catch(() => {})
      .then(() => {
        target?.dispose();
        if (!cancelled) onDone();
      });
    return () => {
      cancelled = true;
    };
  }, [gl, scene, camera, offscreen, onDone]);
  return null;
}

type SceneProps = Pick<UniverseCanvasProps, "rooms" | "tier" | "store" | "paused" | "reducedMotion" | "single" | "journey" | "finale" | "arrive" | "parallax" | "freeTop" | "freeBottom" | "onPick" | "onAnchor" | "onReady" | "onStats"> & {
  onPrepared: () => void;
};

/** Makes the shared materials for this scene and frees them when it goes. */
function Scene({ rooms, tier, store, paused, reducedMotion, single, journey, finale, arrive, parallax, freeTop, freeBottom, onPick, onAnchor, onPrepared, onReady, onStats }: SceneProps) {
  const [built, setBuilt] = useState(false);
  const onBuilt = useCallback(() => setBuilt(true), []);
  const aspect = useThree((state) => state.size.width / state.size.height);
  const layout = finale ? FINALE_LAYOUT : single?.destination ? DESTINATION_LAYOUT : single ? STAGE_LAYOUT : layoutFor(aspect);
  // The final scene's arrival is a journey of two views, followed by the same camera as the home page's.
  const upright = aspect < TALL_BELOW_ASPECT;
  const below = finale?.below;
  const arrival = useMemo(() => (below === undefined ? undefined : finaleFramings(upright, below)), [below, upright]);
  const travel = finale ? finale.store.camera : single ? undefined : journey;
  const music = useRef(single ? 0 : 1);
  const materials = useMemo(() => createMaterials(), []);
  useEffect(() => () => materials.dispose(), [materials]);
  const picks = useMemo(() => createPickRegistry(), []);
  const field = useMemo(() => createPointerField(), []);
  const animate = !paused && !reducedMotion;
  const settings = useMemo<SceneSettings>(() => ({ materials, tier, animate, reducedMotion, store, picks, field, music }), [materials, tier, animate, reducedMotion, store, picks, field]);

  return (
    <SceneContext.Provider value={settings}>
      {/* In a room's wide header the room stands to the right, clear of its name on the left. */}
      <CameraController layout={layout} freeTop={freeTop} freeBottom={freeBottom} shiftX={single ? (aspect > 1.9 ? 0.23 : aspect > 1.3 && !single.destination ? 0.14 : 0) : 0} parallax={parallax} journey={travel} views={arrival} still={paused && !finale} arrive={arrive} />
      <InteractionManager onPick={onPick} onAnchor={onAnchor} />
      <Meter onReady={onReady} onStats={onStats} store={store} journey={travel} />
      {single ? <MusicLevel level={music} playing={single.playing === true} instantly={reducedMotion} /> : null}
      {finale ? (
        <FinaleScene finale={finale.store} layout={layout} grains={finale.grains} onControl={finale.onControl} onPhase={finale.onPhase} onBuilt={onBuilt} />
      ) : single?.destination ? (
        <DestinationScene spec={single.destination} people={rooms[0]?.people ?? []} layout={layout} onBuilt={onBuilt} />
      ) : single ? (
        <RoomStageScene room={rooms[0]!} layout={layout} onBuilt={onBuilt} />
      ) : (
        <SocialUniverse rooms={rooms} layout={layout} onBuilt={onBuilt} />
      )}
      {journey && !single && !finale ? (
        <OutOfMirror>
          <JourneyWorld journey={journey} layout={layout} />
        </OutOfMirror>
      ) : null}
      {built ? <Prepare offscreen={tier === "full"} onDone={onPrepared} /> : null}
    </SceneContext.Provider>
  );
}

/** Eases the music level toward the room's real playback state, and asks for frames while it changes. */
function MusicLevel({ level, playing, instantly }: { level: { current: number }; playing: boolean; instantly: boolean }) {
  useFrame(({ invalidate }, delta) => {
    const goal = playing ? 1 : 0;
    if (level.current === goal) return;
    const next = instantly ? goal : damp(level.current, goal, Math.min(delta, 0.05), 0.35);
    setMusicLevel(level, Math.abs(next - goal) < 0.004 ? goal : next);
    invalidate();
  }, -1.3);
  return null;
}

/** Counts what each frame costs (all passes together), for the speed checks and the leak check. */
function Meter({ onReady, onStats, store, journey }: Pick<UniverseCanvasProps, "onReady" | "onStats" | "store" | "journey">) {
  const { field, music } = useScene();
  const frames = useRef(0);
  useFrame(({ gl, frameloop }) => {
    gl.info.autoReset = false;
    frames.current += 1;
    if (frames.current === 3) onReady();
    // A still picture (less motion) is drawn only now and then: report each of its frames, so the report is never stale.
    if (frames.current === 6 || frames.current % 10 === 0 || frameloop === "demand") {
      const turns = (["midnight", "pulse", "lounge", "core"] as const).map((key) => store.rotations[key].angle.toFixed(2)).join(",");
      onStats({ calls: gl.info.render.calls, triangles: gl.info.render.triangles, geometries: gl.info.memory.geometries, textures: gl.info.memory.textures, frames: frames.current, turns, push: field.uPush.value.toFixed(2), music: music.current.toFixed(2), journey: journey ? journey.now.shown.toFixed(2) : "" });
    }
    gl.info.reset();
  }, -1);
  return null;
}

/** With motion off the picture is drawn on demand; this asks for the few frames needed to settle. */
function SettleStill({ still, prepared }: { still: boolean; prepared: boolean }) {
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    if (!still || !prepared) return;
    let left = 12;
    let id = requestAnimationFrame(function next() {
      invalidate();
      if (--left > 0) id = requestAnimationFrame(next);
    });
    return () => cancelAnimationFrame(id);
  }, [still, prepared, invalidate]);
  return null;
}

export default function UniverseCanvas({ rooms, tier, store, paused, reducedMotion, single, journey, finale, arrive, active, parallax, freeTop, freeBottom, onPick, onAnchor, onReady, onSlow, onLost, onStats }: UniverseCanvasProps) {
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const [prepared, setPrepared] = useState(false);
  const onPrepared = useCallback(() => setPrepared(true), []);

  useEffect(() => {
    if (!canvas) return;
    const lost = (event: Event) => {
      event.preventDefault();
      onLost();
    };
    canvas.addEventListener("webglcontextlost", lost);
    return () => canvas.removeEventListener("webglcontextlost", lost);
  }, [canvas, onLost]);

  return (
    <Canvas
      frameloop={!prepared || !active ? "never" : reducedMotion ? "demand" : "always"}
      dpr={tier === "full" ? [1, 1.6] : [1, 1.25]}
      camera={{ fov: CAMERA_FOV, near: 0.5, far: 200, position: [0, 8, 26] }}
      gl={{ antialias: tier !== "full", alpha: false, powerPreference: "high-performance" }}
      onCreated={({ gl, camera }) => {
        seeBeyondMirror(camera);
        gl.toneMappingExposure = 1.08;
        // Reading a shader's error log makes the page wait for it; only worth it while developing.
        gl.debug.checkShaderErrors = process.env.NODE_ENV !== "production";
        gl.setClearColor("#05080d");
        setCanvas(gl.domElement);
      }}
      // Sideways drags turn a room; vertical ones stay the page's, so scrolling never gets stuck.
      style={{ touchAction: "pan-y" }}
    >
      <Scene rooms={rooms} tier={tier} store={store} paused={paused} reducedMotion={reducedMotion} single={single} journey={journey} finale={finale} arrive={arrive} parallax={parallax} freeTop={freeTop} freeBottom={freeBottom} onPick={onPick} onAnchor={onAnchor} onPrepared={onPrepared} onReady={onReady} onStats={onStats} />
      {tier === "full" ? <Bloom /> : null}
      <SettleStill still={reducedMotion} prepared={prepared} />
      {tier === "full" && !reducedMotion && !paused && active ? <PerformanceMonitor ms={300} iterations={8} bounds={() => [32, 50]} onDecline={onSlow} /> : null}
    </Canvas>
  );
}
