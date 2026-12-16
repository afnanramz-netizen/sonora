"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import * as THREE from "three";

import { activeRoom } from "@/features/universe/interaction/store";
import type { JourneyStore } from "@/features/universe/journey/journey-store";
import { framingAt, framings, journeyView, type Framing } from "@/features/universe/journey/views";
import { cameraPose, damp, TALL_LAYOUT, type UniverseLayout, type Vec3 } from "@/features/universe/layout";

import { useScene } from "./scene-context";

export const YAW_LIMIT = (3 * Math.PI) / 180;
export const PITCH_LIMIT = (1.3 * Math.PI) / 180;

/** How far the view leans toward a room that is opened, or merely pointed at. */
const LEAN_SELECTED = 0.48;
const LEAN_POINTED = 0.05;

/** Journey: the camera follows the page this closely (seconds to close half the gap). A tap on a phone flies slower. */
const FOLLOW_SCROLL = 0.14;
const FOLLOW_TAP = 0.42;
/** Further than this many stations in one go (a link, a dragged scroll bar): fade, cut and fade in, never a wild flight. */
const CUT_BEYOND = 1.6;
const FADE_OUT = 0.2;
const FADE_IN = 0.42;

/** Changes the camera's lens (its field of view, in degrees) when the view asks for another one. */
function setLens(camera: THREE.PerspectiveCamera, fov: number) {
  if (Math.abs(camera.fov - fov) <= 0.01) return;
  camera.fov = fov;
  camera.updateProjectionMatrix();
}

/**
 * One camera for every scene of the universe.
 *
 * Standing still (a room's page, a destination's page, the home page at rest): a gentle move in, then a steady
 * view. The mouse tilts it by a few degrees; pointing at a room leans a touch toward it and opening one leans
 * further. `arrive` lets it swing in from one side, for arriving from a neighbouring place.
 *
 * On a journey (the home page): the same camera, the same mouse tilt and the same lean, but its base view is read
 * from how far the page has been scrolled, eased between the journey's stations. It only ever follows: it never
 * touches the page's scrolling. A leap of several stations is a short fade and a cut, not a flight. With less
 * motion asked for it does not travel at all: it stands at the station whose words are showing. With "Pause
 * motion" on it does not fly either: each station is a short fade to the next view.
 */
export function CameraController({
  layout,
  freeTop,
  freeBottom,
  shiftX = 0,
  parallax,
  journey,
  views: given,
  still = false,
  arrive = 0,
}: {
  layout: UniverseLayout;
  /** Share of the picture's height covered at the top and bottom by page text. */
  freeTop: number;
  freeBottom: number;
  /** Moves the scene sideways in the picture, as a share of its width (positive = to the right). */
  shiftX?: number;
  parallax: boolean;
  journey?: JourneyStore;
  /** The views a journey passes through, when they are not the home page's seven stations (the final scene's arrival). */
  views?: readonly Framing[];
  /** Journey, with "Pause motion" on: the camera does not fly; it changes station with a short fade. */
  still?: boolean;
  /** Radians to one side that the camera starts from before settling in front. */
  arrive?: number;
}) {
  const { store, reducedMotion } = useScene();
  const camera = useThree((state) => state.camera) as THREE.PerspectiveCamera;
  const width = useThree((state) => state.size.width);
  const height = useThree((state) => state.size.height);
  const invalidate = useThree((state) => state.invalidate);

  const tall = layout === TALL_LAYOUT;
  // Words lie over the picture only on the scroll journey; a phone has them as a list under it.
  const overlaid = useSyncExternalStore(journey?.subscribe ?? noSubscribe, () => journey?.get().mode === "scroll", () => true);
  const views = useMemo(() => (journey ? (given ?? framings(layout, tall, overlaid)) : null), [journey, given, layout, tall, overlaid]);
  const veil = useRef<THREE.Mesh>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const state = useRef({
    yaw: 0,
    pitch: 0,
    approach: reducedMotion ? 1 : 1.16,
    arrive: reducedMotion ? 0 : arrive,
    amount: 0,
    at: [...layout.target] as [number, number, number],
    /** Journey: where the camera is (null until the first frame, so a page opened part-way starts there). */
    shown: null as number | null,
    /** Journey: a fade in progress. `dark` is how black the picture is; `cutting` while it is fading out to cut. */
    dark: 0,
    cutting: false,
    offsetX: Number.NaN,
    offsetY: Number.NaN,
  });

  useEffect(() => {
    if (!parallax) return;
    const move = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      pointer.current.x = (event.clientX / window.innerWidth) * 2 - 1;
      pointer.current.y = (event.clientY / window.innerHeight) * 2 - 1;
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => window.removeEventListener("pointermove", move);
  }, [parallax]);

  // A still picture (less motion asked for) is redrawn when the station changes.
  useEffect(() => journey?.subscribe(() => invalidate()), [journey, invalidate]);

  function offset(x: number, y: number) {
    const current = state.current;
    if (Math.abs(x - current.offsetX) < 0.25 && Math.abs(y - current.offsetY) < 0.25) return;
    current.offsetX = x;
    current.offsetY = y;
    camera.setViewOffset(width, height, x, y, width, height);
    camera.updateProjectionMatrix();
  }

  function frame() {
    const current = state.current;
    if (journey && views) {
      const t = current.shown ?? journey.now.t;
      // In a window shorter than the hero, the top of the picture is out of view above the screen.
      const hidden = overlaid ? Math.max(0, height - window.innerHeight) : 0;
      const view = journeyView(framingAt(views, t), width / height, { top: freeTop, bottom: freeBottom, height, hidden }, { approach: current.approach, yaw: current.yaw, pitch: current.pitch });
      // Leaning toward a room belongs to the entrance and the rooms; further on it fades out.
      const lean = current.amount * (1 - Math.min(Math.max((t - 1.15) / 0.5, 0), 1));
      const reach = 1 - 0.36 * lean;
      const at = (i: 0 | 1 | 2) => view.target[i] + (current.at[i] - view.target[i]) * lean;
      const target: Vec3 = [at(0), at(1), at(2)];
      camera.position.set(target[0] + (view.position[0] - view.target[0]) * reach, target[1] + (view.position[1] - view.target[1]) * reach, target[2] + (view.position[2] - view.target[2]) * reach);
      camera.lookAt(...target);
      setLens(camera, view.fov);
      // Keep the scene clear of the page's words: down from a headline, aside from a station's text.
      offset(-view.shift * width, (-(view.coveredTop - view.coveredBottom) / 2) * height);
    } else {
      const pose = cameraPose({
        layout,
        aspect: width / height,
        covered: Math.min(freeTop + freeBottom, 0.7),
        approach: current.approach,
        yaw: current.yaw + current.arrive,
        pitch: current.pitch,
        focus: { at: current.at as Vec3, amount: current.amount },
      });
      camera.position.set(...pose.position);
      camera.lookAt(...pose.target);
      // Shift the picture down (or up) so the universe sits between the headline and the room names.
      offset(-shiftX * width, (-(freeTop - freeBottom) / 2) * height);
    }
    camera.updateMatrixWorld();
    const cover = veil.current;
    if (cover) {
      cover.visible = current.dark > 0.004;
      (cover.material as THREE.MeshBasicMaterial).opacity = current.dark;
      if (cover.visible) {
        cover.position.copy(camera.position);
        cover.quaternion.copy(camera.quaternion);
        cover.translateZ(-0.8);
      }
    }
  }

  useLayoutEffect(() => {
    // The picture may have changed size: set the view offset afresh.
    state.current.offsetX = Number.NaN;
    frame();
    invalidate();
    return () => camera.clearViewOffset();
  });

  /** Journey: move the camera's place on the path toward where the page is. */
  function travel(step: number, along: JourneyStore) {
    const current = state.current;
    const goal = reducedMotion || still ? along.get().active : along.now.t;
    if (current.shown === null || reducedMotion) {
      current.shown = goal;
      current.dark = 0;
      current.cutting = false;
    } else if (current.cutting) {
      // Fading to black; once black, cut to just short of the goal and let the fade-in cover the last stretch.
      current.dark = Math.min(1, current.dark + step / FADE_OUT);
      if (current.dark >= 1) {
        current.shown = still ? goal : goal + Math.sign(current.shown - goal) * 0.3;
        current.cutting = false;
      }
    } else {
      if (Math.abs(goal - current.shown) > (still ? 0.001 : CUT_BEYOND)) current.cutting = true;
      else current.shown = damp(current.shown, goal, step, along.get().mode === "select" ? FOLLOW_TAP : FOLLOW_SCROLL);
      if (current.dark > 0) current.dark = Math.max(0, current.dark - step / FADE_IN);
    }
    setShown(along, current.shown);
  }

  useFrame((_, delta) => {
    const step = Math.min(delta, 0.05);
    const current = state.current;
    const interaction = store.get();
    const room = reducedMotion ? null : (interaction.selected ?? activeRoom(interaction));
    const opened = interaction.selected === room;
    const wanted = !room ? 0 : opened ? LEAN_SELECTED * (tall ? 0.65 : 1) : LEAN_POINTED;
    if (room && !interaction.dragging) {
      const [x, y, z] = layout.rooms[room];
      // The middle room is aimed off-centre when opened, so its panel sits beside it rather than on it.
      const aside = opened && room === "lounge" ? (tall ? 3.6 : 4) : 0;
      const to = [x + aside, y + (room === "lounge" ? 2.3 : 0.9), z];
      for (let i = 0; i < 3; i++) current.at[i] = current.amount < 0.01 ? to[i]! : damp(current.at[i]!, to[i]!, step, 0.22);
    }
    current.amount = reducedMotion ? 0 : damp(current.amount, wanted, step, 0.24);
    current.approach = reducedMotion ? 1 : damp(current.approach, 1, step, 0.45);
    current.arrive = reducedMotion || Math.abs(current.arrive) < 0.0005 ? 0 : damp(current.arrive, 0, step, 0.5);
    current.yaw = parallax ? damp(current.yaw, pointer.current.x * YAW_LIMIT, step, 0.25) : 0;
    current.pitch = parallax ? damp(current.pitch, -pointer.current.y * PITCH_LIMIT, step, 0.25) : 0;
    if (journey) travel(step, journey);
    frame();
  }, -2);

  // The black that covers a cut. It rides just in front of the lens and is invisible except during a leap.
  return journey ? (
    <mesh ref={veil} visible={false} renderOrder={999} frustumCulled={false}>
      <planeGeometry args={[6, 6]} />
      <meshBasicMaterial color="#05080d" transparent opacity={0} depthTest={false} depthWrite={false} fog={false} toneMapped={false} />
    </mesh>
  ) : null;
}

const noSubscribe = () => () => {};

/** Tells the rest of the scene (what to draw, what to hide) where the camera now is on the journey. */
function setShown(journey: JourneyStore, shown: number): void {
  journey.now.shown = shown;
}
