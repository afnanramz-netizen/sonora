"use client";

import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";

import type { UniverseLayout } from "@/features/universe/layout";
import type { RoomIdentity, RoomScene } from "@/features/universe/types";

import { AlbumGallery } from "./artwork/album-gallery";
import { Atmosphere } from "./atmosphere";
import { ConnectionTrail } from "./connection-trails";
import { LightingSystem } from "./lighting-system";
import { COLOR, IDENTITY_LIGHT } from "./materials";
import { MusicCore } from "./music-core";
import { ParticleField } from "./particle-field";
import { AcousticLounge } from "./rooms/acoustic-lounge";
import { ElectronicPulse } from "./rooms/electronic-pulse";
import { MidnightSessions } from "./rooms/midnight-sessions";
import { RoomNode } from "./rooms/room-node";
import { useScene } from "./scene-context";
import { OutOfMirror } from "./out-of-mirror";

export const ENVIRONMENTS = { midnight: MidnightSessions, pulse: ElectronicPulse, lounge: AcousticLounge } as const;

/** A path of light from the music core to a room, arriving above its centre. */
function corePath(layout: UniverseLayout, identity: RoomIdentity): THREE.Curve<THREE.Vector3> {
  const core = new THREE.Vector3(...layout.core);
  const room = new THREE.Vector3(...layout.rooms[identity]);
  const start = core.clone().add(room.clone().sub(core).setY(0).normalize().multiplyScalar(2.15));
  const end = room.clone().add(new THREE.Vector3(0, identity === "lounge" ? 3.2 : 0.9, 0));
  if (identity !== "lounge") end.add(core.clone().sub(room).setY(0).normalize().multiplyScalar(2.3));
  const bend = start.clone().lerp(end, 0.5).add(new THREE.Vector3(identity === "lounge" ? 2.6 : 0, identity === "lounge" ? -0.2 : 1.25, identity === "lounge" ? 0.6 : 0.3));
  return new THREE.QuadraticBezierCurve3(start, bend, end);
}

/**
 * The whole scene: sky, light, the music core in the middle, the three example rooms around it, the covers
 * between them and the light that joins them. It draws what it is given and nothing else.
 *
 * It is built in small steps (the sky and core, then one room at a time), so that setting it up never holds
 * the page for long. `onBuilt` says when everything is in place.
 */
export function SocialUniverse({ rooms, layout, onBuilt }: { rooms: readonly RoomScene[]; layout: UniverseLayout; onBuilt: () => void }) {
  const { tier } = useScene();
  const [step, setStep] = useState(0);
  const steps = rooms.length + 1;
  useEffect(() => {
    if (step >= steps) {
      onBuilt();
      return;
    }
    const id = window.setTimeout(() => setStep((value) => value + 1), 0);
    return () => window.clearTimeout(id);
  }, [step, steps, onBuilt]);
  const identities = rooms.map((room) => room.identity).join(",");
  const paths = useMemo(() => (identities.split(",") as RoomIdentity[]).map((identity) => ({ identity, curve: corePath(layout, identity) })), [identities, layout]);

  return (
    <>
      <fogExp2 attach="fog" args={[COLOR.deep, 0.011]} />
      <Atmosphere />
      <LightingSystem layout={layout} />

      <group position={[...layout.core]}>
        <MusicCore />
      </group>

      {rooms.slice(0, step).map((room, i) => {
        const Environment = ENVIRONMENTS[room.identity];
        const node = (
          <RoomNode key={room.identity} room={room.identity} position={layout.rooms[room.identity]} phase={i * 2.1}>
            <Environment room={room} />
          </RoomNode>
        );
        // Only the Midnight room has a mirror floor, and it mirrors itself and the core above it. The two other
        // rooms are too far to the side to show in it, so they are not drawn a second time for it.
        return room.identity === "midnight" ? node : <OutOfMirror key={room.identity}>{node}</OutOfMirror>;
      })}

      {paths.map(({ identity, curve }, i) => (
        <ConnectionTrail key={identity} room={identity} curve={curve} color={IDENTITY_LIGHT[identity]} thickness={0.015} speed={0.16} offset={i * 0.29} particles={tier === "full" ? 34 : 24} />
      ))}

      {step >= steps ? <AlbumGallery layout={layout} /> : null}
      <ParticleField count={380} inner={6} outer={17} thickness={8} color={COLOR.silver} size={0.045} speed={0.006} seed={23} opacity={0.45} />
    </>
  );
}
