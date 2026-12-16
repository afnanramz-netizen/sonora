"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { circlePositions, damp } from "@/features/universe/layout";
import { activeRoom } from "@/features/universe/interaction/store";
import type { RoomIdentity, ScenePerson } from "@/features/universe/types";

import { IDENTITY_LIGHT } from "../materials";
import { useScene, useSceneTime } from "../scene-context";
import { figureGeometry, type Pose } from "./listener-avatar";

export interface AvatarOrbitProps {
  identity: RoomIdentity;
  people: readonly ScenePerson[];
  radius: number;
  height?: number;
  pose?: Pose;
  /** Seconds for one full turn round the room; 0 = the figures keep their places. */
  period?: number;
  /** Exact places (radians, 0 = towards the camera) instead of an even circle. */
  angles?: readonly number[];
  scale?: number;
  /** Figures to look at only: they cannot be pointed at (an illustration, not people). */
  decor?: boolean;
}

/**
 * The listeners of a room: figures on a circle facing its centre, each with an empty portrait ring, a pool of
 * light underfoot and a thin line to the centre. The first place (the host's) is a little larger. Point at one
 * and it leans toward you, brightens and shows its line. Only the people it is given are drawn: it never adds
 * a crowd of its own. The circle holds still while anyone in it is pointed at.
 */
export function AvatarOrbit({ identity, people, radius, height = 0, pose = "standing", period = 0, angles, scale = 1, decor = false }: AvatarOrbitProps) {
  const { materials, store, picks, reducedMotion } = useScene();
  const count = people.length;

  const body = useMemo(() => figureGeometry(pose), [pose]);
  const ring = useMemo(() => new THREE.TorusGeometry(0.082, 0.0055, 6, 32), []);
  const pool = useMemo(() => new THREE.PlaneGeometry(0.85, 0.85).rotateX(-Math.PI / 2), []);
  const column = useMemo(() => new THREE.CylinderGeometry(0.27, 0.27, 1.65, 8).translate(0, 0.82, 0), []);
  const poolMaterial = useMemo(
    () => new THREE.MeshBasicMaterial({ map: materials.textures.glow, color: IDENTITY_LIGHT[identity], transparent: true, opacity: 0.34, depthWrite: false, blending: THREE.AdditiveBlending }),
    [materials, identity],
  );
  const hidden = useMemo(() => new THREE.MeshBasicMaterial({ visible: false }), []);
  const lines = useMemo(() => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 6), 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(count * 6), 3));
    const material = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    return { geometry, material };
  }, [count]);
  useEffect(() => () => void (body.dispose(), ring.dispose(), pool.dispose(), column.dispose()), [body, ring, pool, column]);
  useEffect(() => () => void (poolMaterial.dispose(), hidden.dispose()), [poolMaterial, hidden]);
  useEffect(() => () => void (lines.geometry.dispose(), lines.material.dispose()), [lines]);

  const bodies = useRef<THREE.InstancedMesh>(null);
  const rings = useRef<THREE.InstancedMesh>(null);
  const pools = useRef<THREE.InstancedMesh>(null);
  const columns = useRef<THREE.InstancedMesh>(null);
  const trails = useRef<THREE.LineSegments>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const tint = useMemo(() => new THREE.Color(), []);
  const viewer = useMemo(() => new THREE.Vector3(), []);
  const lean = useRef<number[]>([]);
  const awake = useRef(0);
  const clock = useRef(0);
  const turned = useRef(0);

  const places = useMemo(
    () => (angles ? angles.slice(0, count).map((angle) => ({ angle })) : circlePositions(count, radius)),
    [angles, count, radius],
  );

  function place(delta: number, camera: THREE.Camera | null): boolean {
    const mesh = bodies.current;
    if (!mesh || !rings.current || !pools.current || !columns.current || !trails.current) return false;
    const state = store.get();
    const hovered = state.hover?.kind === "person" && state.hover.room === identity ? state.hover.index : -1;
    const roomAwake = activeRoom(state) === identity ? 1 : 0;
    const ease = (from: number, to: number, halfLife: number) => {
      const next = reducedMotion ? to : damp(from, to, delta, halfLife);
      return Math.abs(next - to) < 0.002 ? to : next;
    };
    let moving = false;
    const nextAwake = ease(awake.current, roomAwake, 0.13);
    if (nextAwake !== awake.current) moving = true;
    awake.current = nextAwake;

    // Where the camera is, seen from inside this (possibly turned) room.
    if (camera) viewer.copy(camera.position);
    else viewer.set(0, 4, 20);
    mesh.parent!.worldToLocal(viewer);

    const positions = lines.geometry.getAttribute("position") as THREE.BufferAttribute;
    const colors = lines.geometry.getAttribute("color") as THREE.BufferAttribute;
    const trail = new THREE.Color(IDENTITY_LIGHT[identity]);

    places.forEach(({ angle }, i) => {
      const before = lean.current[i] ?? 0;
      const now = ease(before, hovered === i ? 1 : 0, 0.09);
      if (now !== before) moving = true;
      lean.current[i] = now;

      const a = angle + turned.current;
      let x = Math.sin(a) * radius;
      let z = Math.cos(a) * radius;
      // Step toward the viewer.
      const toViewer = Math.hypot(viewer.x - x, viewer.z - z) || 1;
      x += ((viewer.x - x) / toViewer) * 0.42 * now;
      z += ((viewer.z - z) / toViewer) * 0.42 * now;

      const size = scale * (i === 0 ? 1.1 : 1) * (1 + nextAwake * 0.07 + now * 0.12);
      const breath = Math.sin(clock.current * 0.9 + i * 1.7) * 0.012;

      dummy.position.set(x, height + breath + now * 0.06, z);
      dummy.rotation.set(0, a + Math.PI, 0); // face the centre
      dummy.scale.setScalar(size);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      columns.current!.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, tint.setScalar(1 + nextAwake * 0.35 + now * 1.5));

      dummy.position.set(x, height + (pose === "standing" ? 1.53 : 1.33) * size + breath + now * 0.1, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(size * (1 + now * 0.6));
      dummy.updateMatrix();
      rings.current!.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, height + 0.012, z);
      dummy.scale.setScalar(size * (1 + now * 0.5));
      dummy.updateMatrix();
      pools.current!.setMatrixAt(i, dummy.matrix);

      positions.setXYZ(i * 2, x, height + 0.72 * size, z);
      positions.setXYZ(i * 2 + 1, 0, height + 0.95, 0);
      const glow = 0.07 + nextAwake * 0.22 + now * 1.2;
      colors.setXYZ(i * 2, trail.r * glow, trail.g * glow, trail.b * glow);
      colors.setXYZ(i * 2 + 1, trail.r * glow * 0.3, trail.g * glow * 0.3, trail.b * glow * 0.3);
    });

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    rings.current.instanceMatrix.needsUpdate = true;
    pools.current.instanceMatrix.needsUpdate = true;
    columns.current.instanceMatrix.needsUpdate = true;
    // Pointing tests use a cached bound; the figures move, so it must follow.
    columns.current.computeBoundingSphere();
    positions.needsUpdate = true;
    colors.needsUpdate = true;
    return moving;
  }

  useLayoutEffect(() => {
    place(0, null);
  });

  useSceneTime((time, delta) => {
    clock.current = time;
    const state = store.get();
    const held = state.hover?.kind === "person" && state.hover.room === identity;
    if (period && !held) turned.current += (delta / period) * Math.PI * 2;
  });
  useFrame(({ camera, invalidate }, delta) => {
    if (place(Math.min(delta, 0.05), camera)) invalidate();
  }, -1);

  useEffect(() => {
    const mesh = columns.current;
    if (!mesh || decor) return;
    const matrix = new THREE.Matrix4();
    return picks.add({
      object: mesh,
      target: (hit) => (hit.instanceId === undefined ? null : { kind: "person", room: identity, index: hit.instanceId }),
      anchor(target, out) {
        if (target.kind !== "person" || target.room !== identity) return false;
        mesh.getMatrixAt(target.index, matrix);
        out.set(0, 1.7, 0).applyMatrix4(matrix);
        mesh.localToWorld(out);
        return true;
      },
    });
  }, [picks, identity, count, decor]);

  const ringMaterial = identity === "pulse" ? materials.lineCyan : identity === "lounge" ? materials.lineWarm : materials.lineSilver;

  return (
    <group>
      <instancedMesh key={`bodies-${count}`} ref={bodies} args={[body, materials.presence[identity], count]} frustumCulled={false} />
      <instancedMesh key={`rings-${count}`} ref={rings} args={[ring, ringMaterial, count]} frustumCulled={false} />
      <instancedMesh key={`pools-${count}`} ref={pools} args={[pool, poolMaterial, count]} frustumCulled={false} />
      <instancedMesh key={`columns-${count}`} ref={columns} args={[column, hidden, count]} frustumCulled={false} />
      <lineSegments ref={trails} geometry={lines.geometry} material={lines.material} frustumCulled={false} />
    </group>
  );
}
