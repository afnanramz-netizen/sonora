"use client";

import { MeshReflectorMaterial } from "@react-three/drei";
import { useRef } from "react";
import * as THREE from "three";

import type { RoomScene } from "@/features/universe/types";

import { AvatarOrbit } from "../avatars/avatar-orbit";
import { COLOR } from "../materials";
import { useScene, useSceneTime } from "../scene-context";
import { FloorGlow, LightBeam, Ring } from "./room-architecture";

/** A curved sheet of brushed titanium with a fine lit edge along its top. The back of the room is 180°. */
function Blade({ radius, height, from, length }: { radius: number; height: number; from: number; length: number }) {
  const { materials } = useScene();
  return (
    <group>
      <mesh material={materials.titanium} position={[0, height / 2, 0]}>
        <cylinderGeometry args={[radius, radius, height, 48, 1, true, from, length]} />
      </mesh>
      {/* A torus starts on +x; turned flat, this lines its arc up with the sheet below. */}
      <Ring radius={radius} tube={0.014} material={materials.lineSilver} y={height} arc={length} turn={from - Math.PI / 2} />
      {/* Fine seams, like the joints of machined panels. */}
      {[0.3, 0.62].map((share) => (
        <Ring key={share} radius={radius - 0.012} tube={0.007} material={materials.chrome} y={height * share} arc={length} turn={from - Math.PI / 2} />
      ))}
    </group>
  );
}

/**
 * ROOM 01, Midnight Sessions: a single round black mirror floating on stepped titanium, three curved sheets
 * behind it, one tall thin ring and a mirror sphere at the centre. Calm, silver, slow.
 */
export function MidnightSessions({ room }: { room: RoomScene }) {
  const { materials, tier } = useScene();
  const sphere = useRef<THREE.Mesh>(null);
  const orbit = useRef<THREE.Mesh>(null);

  useSceneTime((time) => {
    if (sphere.current) sphere.current.position.y = 1.28 + Math.sin((time / 14) * Math.PI * 2) * 0.09;
    if (orbit.current) orbit.current.rotation.z = (time / 14) * Math.PI * 2;
  });

  return (
    <group>
      {/* The floating base: rim, two steps down, and a line of light tucked underneath. */}
      <mesh material={materials.titanium} position={[0, -0.11, 0]}>
        <cylinderGeometry args={[3, 2.9, 0.22, 96, 1, true]} />
      </mesh>
      <Ring radius={3} tube={0.035} material={materials.chrome} y={0.005} />
      <mesh material={materials.matte} position={[0, -0.46, 0]}>
        <cylinderGeometry args={[2.75, 1.7, 0.48, 96]} />
      </mesh>
      <mesh material={materials.titanium} position={[0, -1.02, 0]}>
        <cylinderGeometry args={[1.45, 0.45, 0.64, 64]} />
      </mesh>
      <Ring radius={2.76} tube={0.018} material={materials.lineSilver} y={-0.26} />
      <Ring radius={1.42} tube={0.012} material={materials.lineCyanSoft} y={-0.72} />

      {/* The black mirror floor. On capable computers it really reflects the room. */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, 0]}>
        <circleGeometry args={[2.96, 96]} />
        {tier === "full" ? (
          <MeshReflectorMaterial resolution={512} blur={[220, 60]} mixBlur={0.9} mixStrength={22} mirror={0.92} roughness={0.42} metalness={0.7} color="#1a2533" depthScale={0.6} minDepthThreshold={0.3} maxDepthThreshold={1.2} />
        ) : (
          <meshStandardMaterial color="#05090f" metalness={0.35} roughness={0.4} />
        )}
      </mesh>
      <Ring radius={2.35} tube={0.006} material={materials.lineSilver} y={0.012} />
      <Ring radius={0.95} tube={0.008} material={materials.lineCyanSoft} y={0.012} />

      {/* Curved structures behind, open towards you. */}
      <Blade radius={2.82} height={2.25} from={Math.PI - 0.95} length={0.52} />
      <Blade radius={2.86} height={2.9} from={Math.PI - 0.27} length={0.54} />
      <Blade radius={2.82} height={1.6} from={Math.PI + 0.43} length={0.52} />

      {/* One tall thin ring standing behind the sculpture. */}
      <mesh material={materials.chrome} position={[0, 1.55, -0.75]} rotation={[0, 0.18, 0]}>
        <torusGeometry args={[1.72, 0.022, 12, 160]} />
      </mesh>

      {/* The central sculpture: a mirror sphere with one orbit line. */}
      <mesh material={materials.matte} position={[0, 0.09, 0]}>
        <cylinderGeometry args={[0.46, 0.56, 0.18, 64]} />
      </mesh>
      <Ring radius={0.47} tube={0.011} material={materials.lineSilver} y={0.19} />
      <mesh ref={sphere} material={materials.chrome} position={[0, 1.28, 0]}>
        <sphereGeometry args={[0.52, 64, 48]} />
      </mesh>
      <group position={[0, 1.28, 0]} rotation={[-Math.PI / 2 + 0.3, 0.16, 0]}>
        <mesh ref={orbit} material={materials.lineSilver}>
          <torusGeometry args={[0.86, 0.008, 8, 128, Math.PI * 1.75]} />
        </mesh>
      </group>

      {room.people.length > 0 ? <AvatarOrbit identity="midnight" people={room.people} radius={1.95} period={150} scale={1.1} /> : null}
      <FloorGlow size={5.4} color="#6d8aa8" opacity={0.2} y={0.02} />
      <FloorGlow size={9} color="#3b5f86" opacity={0.3} y={-1.45} />
      <LightBeam color={COLOR.silver} height={4.6} top={0.2} bottom={2.3} strength={0.032} />
    </group>
  );
}
