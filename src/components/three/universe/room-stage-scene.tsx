"use client";

import { useEffect } from "react";

import type { UniverseLayout } from "@/features/universe/layout";
import type { RoomScene } from "@/features/universe/types";

import { Atmosphere } from "./atmosphere";
import { LightingSystem } from "./lighting-system";
import { COLOR, IDENTITY_LIGHT } from "./materials";
import { ParticleField } from "./particle-field";
import { RoomNode } from "./rooms/room-node";
import { useScene } from "./scene-context";
import { ENVIRONMENTS } from "./social-universe";
import { SoundWaveRing } from "./sound-wave-rings";

/**
 * One room, filling the header of its own page: the same environment the universe shows for it, with the people
 * it is given standing round its centre. The wave rings and other music-like motion follow `music` in the scene
 * settings (the room's real playback state), so they lie flat and still while nothing is playing.
 */
export function RoomStageScene({ room, layout, onBuilt }: { room: RoomScene; layout: UniverseLayout; onBuilt: () => void }) {
  const { music } = useScene();
  const Environment = ENVIRONMENTS[room.identity];
  useEffect(() => {
    onBuilt();
  }, [onBuilt]);

  return (
    <>
      <fogExp2 attach="fog" args={[COLOR.deep, 0.014]} />
      <Atmosphere />
      <LightingSystem layout={layout} only={room.identity} />
      <RoomNode room={room.identity} position={layout.rooms[room.identity]} phase={0}>
        <Environment room={room} />
        {/* Sound made visible, only while the room's music is really playing. */}
        <group position={[0, room.identity === "lounge" ? 3.55 : 0.35, 0]}>
          <SoundWaveRing radius={room.identity === "lounge" ? 1.5 : 3.5} color={IDENTITY_LIGHT[room.identity]} amplitude={0.2} waves={40} speed={0.5} width={0.016} opacity={0.75} level={music} />
          <SoundWaveRing radius={room.identity === "lounge" ? 1.85 : 3.95} color={COLOR.silver} amplitude={0.12} waves={56} speed={-0.34} width={0.008} opacity={0.45} level={music} />
        </group>
      </RoomNode>
      <ParticleField count={220} inner={4} outer={11} thickness={6} color={COLOR.silver} size={0.04} speed={0.008} seed={31} opacity={0.4} />
    </>
  );
}
