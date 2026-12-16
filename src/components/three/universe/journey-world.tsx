"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import * as THREE from "three";

import type { JourneyStore } from "@/features/universe/journey/journey-store";
import type { PlaceId } from "@/features/universe/journey/stations";
import { placeInSight, placesFor, walkwayOut } from "@/features/universe/journey/views";
import { TALL_LAYOUT, type UniverseLayout, type Vec3 } from "@/features/universe/layout";
import type { ScenePerson } from "@/features/universe/types";

import { Connections, Gallery, Shelves } from "./destination-scene";
import { useScene } from "./scene-context";

/** Six unnamed figures for the Friends illustration: placeholders, never people. */
const FIGURES: readonly ScenePerson[] = Array.from({ length: 6 }, (_, i) => ({ id: `journey-figure-${i}`, name: null, username: null, avatarUrl: null }));
const SECTIONS = ["liked", "recent", "playlists", "albums", "artists"] as const;

/**
 * One of the three far places, standing in the home universe. It is drawn only while the camera is near enough to
 * see it, and it is one thing to point at: clicking it opens the real page.
 */
function Place({ id, journey, position, heading, children }: { id: PlaceId; journey: JourneyStore; position: Vec3; heading: number; children: ReactNode }) {
  const { picks } = useScene();
  const group = useRef<THREE.Group>(null);
  const hit = useRef<THREE.Mesh>(null);
  useEffect(() => {
    const mesh = hit.current;
    if (!mesh) return;
    return picks.add({
      object: mesh,
      target: () => ({ kind: "place", id }),
      anchor(target, out) {
        if (target.kind !== "place" || target.id !== id) return false;
        mesh.localToWorld(out.set(0, 1.9, 0));
        return true;
      },
    });
  }, [picks, id]);
  useFrame(() => {
    const element = group.current;
    if (element) element.visible = placeInSight(id, journey.now.shown);
  }, -1.6);
  return (
    <group ref={group} position={[...position]} rotation={[0, heading, 0]} visible={false}>
      {children}
      <mesh ref={hit} position={[0, 1.7, 0]}>
        <cylinderGeometry args={[3.4, 3.4, 3.8, 20]} />
        <meshBasicMaterial visible={false} />
      </mesh>
    </group>
  );
}

/**
 * A lit walkway from the rooms out to a place: a dark deck between two lines of light, passing through a ring half
 * way. It is not there at the entrance, which looks as it always has. As the camera leaves the entrance the deck
 * extends from the rooms outward and the ring opens; coming back, it draws in again. It follows the camera's place
 * on the journey, not a clock, so it never moves by itself.
 */
function Walkway({ from, to, journey }: { from: Vec3; to: Vec3; journey: JourneyStore }) {
  const { materials } = useScene();
  const group = useRef<THREE.Group>(null);
  const deck = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Group>(null);
  const length = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  useEffect(() => {
    group.current?.lookAt(...to);
  }, [to]);
  useFrame(() => {
    const out = walkwayOut(journey.now.shown);
    if (group.current) group.current.visible = out > 0.001;
    deck.current?.scale.set(1, 1, Math.max(out, 0.001));
    ring.current?.scale.setScalar(Math.max(Math.min((out - 0.5) / 0.4, 1), 0.001));
    if (ring.current) ring.current.visible = out > 0.5;
  }, -1.6);
  return (
    <group ref={group} position={[...from]} visible={false}>
      <group ref={deck}>
        <mesh material={materials.matte} position={[0, -0.04, length / 2]}>
          <boxGeometry args={[1, 0.05, length]} />
        </mesh>
        {[-0.5, 0.5].map((x) => (
          <mesh key={x} material={materials.lineCyanSoft} position={[x, 0, length / 2]}>
            <boxGeometry args={[0.03, 0.03, length]} />
          </mesh>
        ))}
      </group>
      {/* The ring stands across the deck, which runs through its lower part. */}
      <group ref={ring} position={[0, 1.5, length / 2]} visible={false}>
        <mesh material={materials.chrome}>
          <torusGeometry args={[2.3, 0.075, 10, 96]} />
        </mesh>
        <mesh material={materials.lineCyan}>
          <torusGeometry args={[2.12, 0.012, 6, 96]} />
        </mesh>
        <mesh material={materials.titanium} rotation={[0, 0, Math.PI / 8]}>
          <torusGeometry args={[2.62, 0.03, 6, 8]} />
        </mesh>
      </group>
    </group>
  );
}

/** A point part of the way from `a` to `b`, stopping `gap` short of each end. */
function between(a: Vec3, b: Vec3, gap: number): { from: Vec3; to: Vec3 } {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1;
  const along = (distance: number): Vec3 => [a[0] + ((b[0] - a[0]) * distance) / length, a[1] + ((b[1] - a[1]) * distance) / length, a[2] + ((b[2] - a[2]) * distance) / length];
  return { from: along(gap), to: along(length - gap) };
}

/**
 * Everything the journey adds to the home universe: the three far places (Discover, Friends, Library) and the lit
 * walkways out to them, each passing through a ring.
 *
 * None of it exists until the visitor first moves off the entrance, so the home page starts exactly as fast as
 * before; then it is built a piece at a time. Each piece is hidden again whenever the camera is too far along the
 * journey to see it. It brings no lights of its own (a new light would make every material rebuild its shader)
 * and reuses the scene's shared materials.
 */
export function JourneyWorld({ journey, layout }: { journey: JourneyStore; layout: UniverseLayout }) {
  const started = useSyncExternalStore(
    journey.subscribe,
    () => journey.get().started,
    () => false,
  );
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!started || step >= 4) return;
    const id = window.setTimeout(() => setStep((value) => value + 1), 40);
    return () => window.clearTimeout(id);
  }, [started, step]);

  const tall = layout === TALL_LAYOUT;
  const places = useMemo(() => placesFor(tall), [tall]);
  const walkways = useMemo(() => {
    const floor = (room: Vec3): Vec3 => [room[0], room[1] - 0.05, room[2]];
    const under = (place: Vec3): Vec3 => [place[0], place[1] - 0.05, place[2]];
    return [
      between(floor(layout.rooms.pulse), under(places.discover.position), 3.7),
      between(floor(layout.rooms.midnight), under(places.library.position), 3.7),
      between([0, places.friends.position[1] - 0.05, layout.core[2] - 4], under(places.friends.position), 3.5),
    ];
  }, [layout, places]);

  if (step === 0) return null;
  return (
    <>
      {walkways.map((walkway, i) => (
        <Walkway key={i} from={walkway.from} to={walkway.to} journey={journey} />
      ))}
      {step >= 2 ? (
        <Place id="discover" journey={journey} position={places.discover.position} heading={places.discover.heading}>
          <Gallery decor />
        </Place>
      ) : null}
      {step >= 3 ? (
        <Place id="friends" journey={journey} position={places.friends.position} heading={places.friends.heading}>
          <Connections people={FIGURES} decor />
        </Place>
      ) : null}
      {step >= 4 ? (
        <Place id="library" journey={journey} position={places.library.position} heading={places.library.heading}>
          <Shelves spots={SECTIONS} active={null} decor />
        </Place>
      ) : null}
    </>
  );
}
