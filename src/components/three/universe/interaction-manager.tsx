"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";

import { damp } from "@/features/universe/layout";
import { createRotation, move, press, release, type Press, type Rotation } from "@/features/universe/interaction/rotation";
import { choose, targetName, type Hit, type Target } from "@/features/universe/interaction/targets";

import { updateField, type Pickable } from "./pointer";
import { useScene } from "./scene-context";

export interface InteractionManagerProps {
  /** A click or tap that was not a drag; null = on empty space. */
  onPick: (target: Target | null, pointerType: string) => void;
  /** Screen position (CSS pixels inside the canvas) for the label of what is pointed at. */
  onAnchor: (name: string, x: number, y: number) => void;
}

/**
 * One place for pointing, clicking, dragging and tapping on the canvas. It decides what is under the pointer
 * (features/universe/interaction/targets.ts), turns sideways drags into rotation, leaves vertical ones to the
 * page's scrolling, and keeps the shared pointer ray up to date for the particles.
 */
function inSight(object: THREE.Object3D): boolean {
  for (let current: THREE.Object3D | null = object; current; current = current.parent) if (!current.visible) return false;
  return true;
}

export function InteractionManager({ onPick, onAnchor }: InteractionManagerProps) {
  const { store, picks, field, reducedMotion } = useScene();
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const invalidate = useThree((state) => state.invalidate);

  const pointer = useRef({ x: 0, y: 0, over: false, mouse: true });
  const raycaster = useRef(new THREE.Raycaster());
  const hold = useRef<{ press: Press; rotation: Rotation; target: Target | null; id: number; dragging: boolean } | null>(null);
  const handlers = useRef({ onPick });
  useEffect(() => {
    handlers.current.onPick = onPick;
  });

  /** What is under the pointer right now. */
  function find(): Target | null {
    const element = gl.domElement;
    const ndc = new THREE.Vector2((pointer.current.x / element.clientWidth) * 2 - 1, -(pointer.current.y / element.clientHeight) * 2 + 1);
    raycaster.current.setFromCamera(ndc, camera);
    // Things kept out of the mirror floor's reflection live on another layer; the pointer finds them all the same.
    raycaster.current.layers.enableAll();
    const hits: Hit[] = [];
    const found: THREE.Intersection[] = [];
    for (const pickable of picks.all) {
      // Something whose place is hidden (a far place of the journey, out of sight) cannot be pointed at.
      if (!inSight(pickable.object)) continue;
      found.length = 0;
      raycaster.current.intersectObject(pickable.object, false, found);
      const first = found[0];
      if (!first) continue;
      const target = pickable.target(first);
      if (target) hits.push({ target, distance: first.distance });
    }
    return choose(hits);
  }

  useEffect(() => store.subscribe(() => invalidate()), [store, invalidate]);

  useEffect(() => {
    const element = gl.domElement;
    const at = (event: PointerEvent) => {
      const box = element.getBoundingClientRect();
      pointer.current = { x: event.clientX - box.left, y: event.clientY - box.top, over: true, mouse: event.pointerType === "mouse" };
    };

    const down = (event: PointerEvent) => {
      if (event.button !== 0) return;
      at(event);
      const target = find();
      const room = target?.kind === "room" || target?.kind === "person" ? target.room : null;
      const rotation = room ? store.rotations[room] : target?.kind === "core" ? store.rotations.core : createRotation(0);
      hold.current = { press: press(rotation, event.clientX, event.clientY, event.timeStamp), rotation, target, id: event.pointerId, dragging: false };
      invalidate();
    };

    const moved = (event: PointerEvent) => {
      at(event);
      const current = hold.current;
      if (current && current.id === event.pointerId) {
        const kind = move(current.rotation, current.press, event.clientX, event.clientY, event.timeStamp);
        const turnable = current.rotation.limit > 0;
        if (kind === "drag" && turnable && !current.dragging) {
          current.dragging = true;
          element.setPointerCapture(event.pointerId);
          store.dragging(true);
          if (current.target) store.hover(current.target.kind === "person" ? { kind: "room", room: current.target.room } : current.target);
        }
      }
      invalidate();
    };

    const finish = (event: PointerEvent, cancelled: boolean) => {
      const current = hold.current;
      if (!current || current.id !== event.pointerId) return;
      hold.current = null;
      const result = release(current.rotation, current.press, event.timeStamp, !cancelled && !reducedMotion);
      if (current.dragging) store.dragging(false);
      if (event.pointerType !== "mouse") {
        // A lifted finger points at nothing; a tap may then leave a preview behind.
        pointer.current.over = false;
        if (cancelled || result !== "click") store.hover(null);
      }
      if (!cancelled && result === "click") handlers.current.onPick(current.target, event.pointerType);
      invalidate();
    };
    const up = (event: PointerEvent) => finish(event, false);
    const cancel = (event: PointerEvent) => finish(event, true);

    const leave = (event: PointerEvent) => {
      if (hold.current?.dragging) return;
      pointer.current.over = false;
      // A lifted finger also "leaves", but what its tap showed must stay until the next tap (see `finish`).
      if (event.pointerType !== "mouse") return;
      store.hover(null);
      invalidate();
    };

    element.addEventListener("pointerdown", down);
    element.addEventListener("pointermove", moved);
    element.addEventListener("pointerup", up);
    element.addEventListener("pointercancel", cancel);
    element.addEventListener("pointerleave", leave);
    return () => {
      element.removeEventListener("pointerdown", down);
      element.removeEventListener("pointermove", moved);
      element.removeEventListener("pointerup", up);
      element.removeEventListener("pointercancel", cancel);
      element.removeEventListener("pointerleave", leave);
      store.dragging(false);
      store.hover(null);
    };
    // find() reads refs and stable values only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl, store, invalidate, reducedMotion]);

  const anchor = useRef(new THREE.Vector3());
  useFrame(({ gl: renderer }, delta) => {
    const over = pointer.current.over && pointer.current.mouse;
    // What is under the mouse can change while it rests, because the rooms move.
    if (over && !hold.current?.dragging) store.hover(find());

    const push = damp(field.uPush.value, over && !reducedMotion ? 0.7 : 0, Math.min(delta, 0.05), 0.15);
    updateField(field, { scale: renderer.domElement.height / 2, push: push < 0.001 ? 0 : push, ray: over ? raycaster.current.ray : null });

    const state = store.get();
    const target = state.hover;
    if (!target) return;
    for (const pickable of picks.all as ReadonlySet<Pickable>) {
      if (!pickable.anchor?.(target, anchor.current)) continue;
      anchor.current.project(camera);
      onAnchor(targetName(target), ((anchor.current.x + 1) / 2) * renderer.domElement.clientWidth, ((1 - anchor.current.y) / 2) * renderer.domElement.clientHeight);
      break;
    }
  }, -1.5);

  return null;
}
