"use client";

import { MeshReflectorMaterial } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import type { FinaleStore } from "@/features/universe/finale/finale-store";
import { finaleLook, type FinaleLook } from "@/features/universe/finale/timeline";
import { CONTROL_AT, CONTROL_LEAN, CONTROL_RADIUS, PLATFORM_RADIUS, RINGS, SCULPTURE_AT, SPHERE_RADIUS } from "@/features/universe/finale/views";
import { step } from "@/features/universe/interaction/rotation";
import { damp, type UniverseLayout } from "@/features/universe/layout";

import { Atmosphere } from "./atmosphere";
import { LightingSystem } from "./lighting-system";
import { COLOR } from "./materials";
import { bandRows, BANDS, ENERGY_FRAGMENT, ENERGY_VERTEX } from "./music-core";
import { ParticleField } from "./particle-field";
import { BEAM_FRAGMENT, BEAM_VERTEX, Ring } from "./rooms/room-architecture";
import { useScene, useSceneTime, useSmoothDamping } from "./scene-context";
import { SoundWaveRing } from "./sound-wave-rings";
import { seeded } from "./textures";

/**
 * The final scene (redesign Stage 8): the SONORA sound sculpture over a mirror platform, and the power control
 * that turns it into light and back.
 *
 * The sculpture is the universe's own music core, grown to its full form: the same banded sphere with the same
 * living light inside, now carried in four machined rings. One number drives everything that changes, the
 * transformation's `phase` (features/universe/finale/timeline.ts), so switching off, restoring and changing your
 * mind half-way can never leave the scene out of step with itself.
 */

type Look = { current: FinaleLook };

/* Small helpers that change a material or the renderer. Kept outside the components on purpose. */
function setOpacity(material: THREE.Material, value: number): void {
  material.opacity = value;
  material.visible = value > 0.004;
}
function setStrength(material: THREE.MeshBasicMaterial, color: THREE.Color, strength: number): void {
  material.color.copy(color).multiplyScalar(strength);
}
function setUniform(material: THREE.ShaderMaterial, name: string, value: number): void {
  material.uniforms[name]!.value = value;
}
function setLook(look: Look, value: FinaleLook): void {
  look.current = value;
}
function dimLamps(lamps: readonly { lamp: THREE.Light; full: number }[], share: number): void {
  for (const { lamp, full } of lamps) lamp.intensity = full * share;
}
function setExposure(gl: THREE.WebGLRenderer, scene: THREE.Scene, exposure: number, surroundings: number): void {
  gl.toneMappingExposure = exposure;
  scene.environmentIntensity = surroundings;
}

const CYAN = new THREE.Color(COLOR.cyan);
const SILVER = new THREE.Color(COLOR.silver);

/** The materials only this scene has: copies of the universe's metals that can dissolve into grains, and its lights. */
function useFinaleMaterials() {
  const { materials } = useScene();
  const own = useMemo(() => {
    // "Alpha hash" lets metal go grain by grain instead of turning see-through: no sorting, and it still mirrors.
    const dissolving = <T extends THREE.Material>(source: T): T => {
      const copy = source.clone() as T;
      copy.alphaHash = true;
      return copy;
    };
    const line = (color: THREE.Color, strength: number) => new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(strength), toneMapped: false, transparent: true });
    return {
      shell: dissolving(materials.silverCore),
      hoop: dissolving(materials.titanium),
      edge: dissolving(materials.chrome),
      /** The light that travels round the rings. */
      runner: line(CYAN, 1.7),
      /** Lines of light on and under the platform. */
      traceCyan: line(CYAN, 0.8),
      traceSilver: line(SILVER, 1.1),
      /** The power symbol itself. */
      glyph: line(CYAN, 1.5),
    };
  }, [materials]);
  useEffect(() => () => void Object.values(own).forEach((material) => material.dispose()), [own]);
  return own;
}
type FinaleMaterials = ReturnType<typeof useFinaleMaterials>;

/**
 * Moves the transformation on, once a frame, and shares what the scene should look like with everything in it.
 * A slow computer still gets the transformation at its real length: one frame may carry it up to a tenth of a
 * second forward (below ten frames a second it slows down instead of jumping).
 */
function Clock({ finale, look, onPhase }: { finale: FinaleStore; look: Look; onPhase: (phase: number) => void }) {
  const { reducedMotion } = useScene();
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => finale.subscribe(() => invalidate()), [finale, invalidate]);
  useFrame((state, delta) => {
    const before = finale.now.phase;
    const phase = finale.tick(Math.min(delta, 0.1), reducedMotion);
    setLook(look, finaleLook(phase));
    if (phase === before && !finale.get().moving) return;
    onPhase(phase);
    state.invalidate();
  }, -1.4);
  return null;
}

/** The deeper night: every lamp of the shared rig, the mirrored surroundings and the exposure sink together. */
function Night({ look }: { look: Look }) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const lamps = useRef<{ lamp: THREE.Light; full: number }[]>([]);
  const last = useRef(-1);
  useEffect(() => {
    const found: { lamp: THREE.Light; full: number }[] = [];
    scene.traverse((object) => {
      const lamp = object as THREE.Light;
      // The sculpture's own light and the power control's are driven by their owners.
      if (lamp.isLight && !lamp.userData.finaleOwn) found.push({ lamp, full: lamp.intensity });
    });
    lamps.current = found;
    last.current = -1;
    return () => {
      dimLamps(found, 1);
      setExposure(gl, scene, 1.08, 1);
    };
  }, [gl, scene]);
  useFrame(() => {
    const night = look.current.night;
    if (Math.abs(night - last.current) < 0.002) return;
    last.current = night;
    dimLamps(lamps.current, 1 - 0.86 * night);
    setExposure(gl, scene, 1.08 * (1 - 0.34 * night), 1 - 0.8 * night);
  });
  return null;
}

/** Fine marks round a ring, like the scale of an instrument. One draw call. */
function Ticks({ radius, count, material }: { radius: number; count: number; material: THREE.Material }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const target = mesh.current;
    if (!target) return;
    const placer = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      const long = i % 6 === 0;
      placer.position.set(Math.sin(angle) * (radius + 0.012), 0, Math.cos(angle) * (radius + 0.012));
      placer.rotation.set(0, angle, 0);
      placer.scale.set(1, long ? 1.9 : 1, 1);
      placer.updateMatrix();
      target.setMatrixAt(i, placer.matrix);
    }
    target.instanceMatrix.needsUpdate = true;
  }, [radius, count]);
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, count]} material={material} frustumCulled={false}>
      <boxGeometry args={[0.012, 0.042, 0.026]} />
    </instancedMesh>
  );
}

/**
 * The sound sculpture. A sphere cut into grooved bands with a living light inside, carried in four concentric
 * rings: each a machined band between two polished edges, some with a fine scale, each with a short light
 * running round its inside. The rings stand at their own angles and turn slowly; a sound wave circles the sphere.
 */
function SoundSculpture({ look, own }: { look: Look; own: FinaleMaterials }) {
  const { store, picks, reducedMotion, tier } = useScene();
  const float = useRef<THREE.Group>(null);
  const spin = useRef<THREE.Group>(null);
  const bands = useRef<THREE.Group>(null);
  const rings = useRef<THREE.Group>(null);
  const hit = useRef<THREE.Mesh>(null);
  const energy = useRef<THREE.ShaderMaterial>(null);
  const lamp = useRef<THREE.PointLight>(null);
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uBoost: { value: 0 }, uLevel: { value: 1 }, uSolid: { value: 1 } }), []);
  const pointed = useSmoothDamping(() => (store.get().hover?.kind === "core" ? 1 : 0), 0.16);
  // Each band and ring keeps its own angle, so slowing down is smooth and nothing jumps when it speeds up again.
  const turned = useRef({ bands: BANDS.map((_, i) => i * 1.9), rings: RINGS.map((_, i) => i * 1.3), runners: RINGS.map((_, i) => i * 2.1), surge: 0, leanX: 0, leanZ: 0 });
  const waveLevel = useRef(1);
  const waveFade = useRef(1);

  useEffect(() => {
    const mesh = hit.current;
    if (!mesh) return;
    return picks.add({ object: mesh, target: () => ({ kind: "core" }) });
  }, [picks]);

  useSceneTime((time, seconds, state) => {
    const now = look.current;
    const angles = turned.current;
    const moving = seconds * now.motion;
    const glow = now.light * (1 + pointed.current * 0.45 + angles.surge * 1.1);

    if (float.current) float.current.position.y = SCULPTURE_AT[1] + Math.sin(time * 0.42) * 0.07 * now.motion;
    if (spin.current) spin.current.rotation.y = store.rotations.core.angle;
    bands.current?.children.forEach((band, i) => {
      const speed = BANDS[i]!.turn;
      if (!speed) return;
      angles.bands[i]! += moving * speed;
      band.rotation.y = angles.bands[i]!;
    });

    // The rings lean a little after the pointer, and fold flat as the sculpture is switched off.
    const follow = reducedMotion ? 0 : 0.07 * (1 - now.align);
    angles.leanX = damp(angles.leanX, -state.pointer.y * follow, Math.max(seconds, 0.001), 0.3);
    angles.leanZ = damp(angles.leanZ, -state.pointer.x * follow, Math.max(seconds, 0.001), 0.3);
    const open = (1 - now.align) * (1 + pointed.current * 0.05);
    rings.current?.children.forEach((ring, i) => {
      const spec = RINGS[i]!;
      angles.rings[i]! += moving * spec.turn;
      angles.runners[i]! += moving * (0.5 + i * 0.13) * (i % 2 ? -1 : 1);
      ring.rotation.y = angles.rings[i]!;
      const tilt = ring.children[0]!;
      tilt.rotation.x = spec.tilt[0] * open + angles.leanX * (1 + i * 0.3);
      tilt.rotation.z = spec.tilt[1] * open + angles.leanZ * (1 + i * 0.3);
      const runner = tilt.children[tilt.children.length - 1]!;
      runner.rotation.z = angles.runners[i]!;
    });

    if (energy.current) {
      setUniform(energy.current, "uTime", time);
      setUniform(energy.current, "uBoost", Math.min(1, pointed.current * 0.55 + angles.surge));
      setUniform(energy.current, "uLevel", now.light);
      setUniform(energy.current, "uSolid", now.solid);
      energy.current.visible = now.solid > 0.004;
    }
    setOpacity(own.shell, now.solid);
    setOpacity(own.hoop, now.solid);
    setOpacity(own.edge, now.solid);
    setOpacity(own.runner, Math.min(1, glow) * now.solid);
    setStrength(own.runner, CYAN, 1.7 * (0.75 + 0.25 * glow));
    if (lamp.current) lamp.current.intensity = 15 * glow;
    waveLevel.current = now.motion * now.light;
    waveFade.current = now.light * now.solid;
    if (rings.current) rings.current.visible = now.solid > 0.004;
  });

  useFrame(({ invalidate }, delta) => {
    const seconds = Math.min(delta, 0.05);
    if (step(store.rotations.core, seconds)) invalidate();
    // A click or a second tap on the sculpture: its light surges and settles.
    const last = store.pulses.core;
    const fresh = last !== 0 && performance.now() - last < 250;
    const surge = damp(turned.current.surge, fresh ? 1 : 0, seconds, fresh ? 0.05 : 0.4);
    turned.current.surge = surge < 0.004 && !fresh ? 0 : surge;
    if (turned.current.surge) invalidate();
  }, -1.1);

  return (
    <group ref={float} position={[SCULPTURE_AT[0], SCULPTURE_AT[1], SCULPTURE_AT[2]]}>
      <mesh ref={hit}>
        <sphereGeometry args={[RINGS[2].radius, 20, 14]} />
        <meshBasicMaterial visible={false} />
      </mesh>
      <pointLight ref={lamp} color={COLOR.cyan} intensity={15} distance={9} decay={1.8} userData={{ finaleOwn: true }} />

      <group ref={spin}>
        <group rotation={[0.16, 0, -0.11]}>
          <mesh>
            <sphereGeometry args={[SPHERE_RADIUS * 0.9, 48, 32]} />
            <shaderMaterial ref={energy} vertexShader={ENERGY_VERTEX} fragmentShader={ENERGY_FRAGMENT} uniforms={uniforms} />
          </mesh>
          <group ref={bands}>
            {BANDS.map((band) => (
              <mesh key={band.from} material={own.shell}>
                <sphereGeometry args={[SPHERE_RADIUS, 96, bandRows(band), 0, Math.PI * 2 * band.sweep, band.from * Math.PI, (band.to - band.from) * Math.PI]} />
              </mesh>
            ))}
          </group>
        </group>

        <group ref={rings}>
          {RINGS.map((ring) => (
            <group key={ring.radius}>
              <group>
                <mesh material={own.hoop}>
                  <cylinderGeometry args={[ring.radius, ring.radius, ring.band, tier === "full" ? 192 : 128, 1, true]} />
                </mesh>
                <Ring radius={ring.radius} tube={0.013} material={own.edge} y={ring.band / 2} />
                <Ring radius={ring.radius} tube={0.013} material={own.edge} y={-ring.band / 2} />
                {ring.ticks ? <Ticks radius={ring.radius} count={ring.ticks} material={own.edge} /> : null}
                {/* The light: a short arc that runs round the inside of the band. */}
                <mesh material={own.runner} rotation={[-Math.PI / 2, 0, 0]}>
                  <torusGeometry args={[ring.radius - 0.03, 0.011, 6, 36, 0.62]} />
                </mesh>
              </group>
            </group>
          ))}
        </group>
      </group>

      <SoundWaveRing radius={SPHERE_RADIUS * 1.17} color={COLOR.cyan} amplitude={0.2} waves={34} speed={0.5} width={0.02} tilt={[0.16, 0, -0.11]} level={waveLevel} fade={waveFade} />
      <SoundWaveRing radius={SPHERE_RADIUS * 1.29} color={COLOR.silver} amplitude={0.1} waves={52} speed={-0.36} width={0.009} opacity={0.5} tilt={[0.16, 0, -0.11]} level={waveLevel} fade={waveFade} />
    </group>
  );
}

const DUST_VERTEX = /* glsl */ `
  attribute vec4 aSeed;
  uniform float uFlight;
  uniform float uDust;
  uniform float uTime;
  uniform float uScale;
  uniform float uSize;
  uniform vec3 uTarget;
  varying float vAlpha;
  varying float vWay;
  void main() {
    // Each grain leaves at its own moment (the outer rings first, the sphere last) and takes a little under half
    // of the whole flight to arrive.
    float way = clamp((uFlight - aSeed.x * 0.56) / 0.44, 0.0, 1.0);
    float eased = way * way * (3.0 - 2.0 * way);
    vec3 home = position;
    vec3 outward = normalize(home + vec3(0.0001, 0.0002, 0.0001));
    vec3 aside = normalize(cross(outward, vec3(0.0, 1.0, 0.0)) + vec3(0.0001));
    // It lifts off outward and a little up, swings round, then falls into the point: one smooth curve.
    vec3 bend = mix(home, uTarget, 0.42) + outward * (0.7 + aSeed.z * 1.5) + aside * sin(aSeed.y * 6.2832) * 1.2 + vec3(0.0, 0.5 + aSeed.y * 1.1, 0.0);
    vec3 point = mix(mix(home, bend, eased), mix(bend, uTarget, eased), eased);
    point += outward * sin(uTime * 2.3 + aSeed.y * 40.0) * 0.012 * (1.0 - eased);
    vec4 view = modelViewMatrix * vec4(point, 1.0);
    gl_Position = projectionMatrix * view;
    float arriving = smoothstep(0.82, 1.0, way);
    vAlpha = uDust * (1.0 - arriving);
    vWay = eased;
    gl_PointSize = uSize * aSeed.w * mix(1.0, 0.6, eased) * (1.0 - arriving * 0.6) * uScale / -view.z;
  }
`;

const DUST_FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;
  varying float vAlpha;
  varying float vWay;
  void main() {
    float alpha = texture2D(uMap, gl_PointCoord).a * vAlpha;
    if (alpha < 0.004) discard;
    vec3 silver = vec3(0.72, 0.78, 0.83);
    vec3 cyan = vec3(0.46, 0.85, 0.93);
    gl_FragColor = vec4(mix(silver, cyan, smoothstep(0.0, 0.45, vWay)) * (0.5 + vWay * 0.7), alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * The sculpture as thousands of fine grains. They appear lying on its surface as the metal goes, then travel to
 * the power control, on the graphics chip: the page does no work per grain. Run backwards they come out of the
 * control and settle into the sculpture again. One draw call.
 */
function Dust({ look, count }: { look: Look; count: number }) {
  const { materials, field } = useScene();
  const points = useRef<THREE.Points>(null);
  const cloud = useMemo(() => {
    const random = seeded(29);
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 4);
    const outer = RINGS[RINGS.length - 1]!.radius;
    for (let i = 0; i < count; i++) {
      let x: number;
      let y: number;
      let z: number;
      if (random() < 0.42) {
        // On the sphere.
        const up = random() * 2 - 1;
        const round = random() * Math.PI * 2;
        const flat = Math.sqrt(1 - up * up);
        [x, y, z] = [Math.cos(round) * flat * SPHERE_RADIUS, up * SPHERE_RADIUS, Math.sin(round) * flat * SPHERE_RADIUS];
      } else {
        // On a ring, as it lies once the rings have folded into one plane.
        const ring = RINGS[Math.floor(random() * RINGS.length)]!;
        const round = random() * Math.PI * 2;
        [x, y, z] = [Math.cos(round) * ring.radius, (random() - 0.5) * ring.band, Math.sin(round) * ring.radius];
      }
      positions.set([x, y, z], i * 3);
      // Order of leaving: mostly by distance from the middle, outside first, with some disorder.
      const order = 1 - Math.hypot(x, z) / outer;
      seeds.set([Math.min(Math.max(order * 0.7 + random() * 0.3, 0), 1), random(), random(), 0.65 + random() * 0.9], i * 4);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));
    const material = new THREE.ShaderMaterial({
      vertexShader: DUST_VERTEX,
      fragmentShader: DUST_FRAGMENT,
      uniforms: {
        uScale: field.uScale,
        uFlight: { value: 0 },
        uDust: { value: 0 },
        uTime: { value: 0 },
        uSize: { value: 0.066 },
        // Where the power control's dial is, seen from the sculpture's own middle.
        uTarget: { value: new THREE.Vector3(CONTROL_AT[0] - SCULPTURE_AT[0], CONTROL_AT[1] - SCULPTURE_AT[1], CONTROL_AT[2] - SCULPTURE_AT[2]) },
        uMap: { value: materials.textures.glow },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    return { geometry, material };
  }, [count, materials, field]);
  useEffect(() => () => void (cloud.geometry.dispose(), cloud.material.dispose()), [cloud]);

  useSceneTime((time) => {
    const now = look.current;
    if (!points.current) return;
    points.current.visible = now.dust > 0.002 && now.flight < 0.9995;
    setUniform(cloud.material, "uFlight", now.flight);
    setUniform(cloud.material, "uDust", now.dust);
    setUniform(cloud.material, "uTime", time);
  });

  // Drawn (with nothing to show) from the first frame, so its shader is ready long before it is needed.
  return <points ref={points} geometry={cloud.geometry} material={cloud.material} position={[SCULPTURE_AT[0], SCULPTURE_AT[1], SCULPTURE_AT[2]]} frustumCulled={false} />;
}

/** The platform: a round black mirror on stepped metal, with lines of light traced on it and tucked underneath. */
function Platform({ look, own }: { look: Look; own: FinaleMaterials }) {
  const { materials, tier } = useScene();
  const pool = useRef<THREE.MeshBasicMaterial>(null);
  const shade = useRef<THREE.MeshBasicMaterial>(null);
  const under = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(() => {
    const now = look.current;
    if (pool.current) setOpacity(pool.current, 0.24 * now.light * now.solid);
    if (shade.current) setOpacity(shade.current, 0.5 * now.solid);
    if (under.current) setOpacity(under.current, 0.3 * (1 - 0.7 * now.night));
    setOpacity(own.traceCyan, 0.25 + 0.75 * now.light);
    setOpacity(own.traceSilver, 1 - 0.72 * now.night);
  });
  return (
    <group>
      <mesh material={materials.titanium} position={[0, -0.13, 0]}>
        <cylinderGeometry args={[PLATFORM_RADIUS, PLATFORM_RADIUS - 0.12, 0.26, 128, 1, true]} />
      </mesh>
      <Ring radius={PLATFORM_RADIUS} tube={0.04} material={materials.chrome} y={0.005} />
      <mesh material={materials.matte} position={[0, -0.52, 0]}>
        <cylinderGeometry args={[PLATFORM_RADIUS - 0.3, PLATFORM_RADIUS - 1.7, 0.52, 128]} />
      </mesh>
      <mesh material={materials.titanium} position={[0, -1.14, 0]}>
        <cylinderGeometry args={[PLATFORM_RADIUS - 2.1, 0.6, 0.72, 96]} />
      </mesh>
      <Ring radius={PLATFORM_RADIUS - 0.28} tube={0.018} material={own.traceSilver} y={-0.28} />
      <Ring radius={PLATFORM_RADIUS - 2.08} tube={0.013} material={own.traceCyan} y={-0.8} />

      {/* The black mirror. On capable computers it really reflects the sculpture. */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, 0]}>
        <circleGeometry args={[PLATFORM_RADIUS - 0.04, 128]} />
        {tier === "full" ? (
          <MeshReflectorMaterial resolution={1024} blur={[180, 56]} mixBlur={0.8} mixStrength={36} mirror={0.94} roughness={0.32} metalness={0.72} color="#182330" depthScale={0.6} minDepthThreshold={0.3} maxDepthThreshold={1.2} />
        ) : (
          <meshStandardMaterial color="#05090f" metalness={0.4} roughness={0.36} />
        )}
      </mesh>
      {/* Traced on the mirror: the outline of each ring above, so the floor reads as part of the same instrument. */}
      <Ring radius={RINGS[3].radius} tube={0.006} material={own.traceSilver} y={0.012} />
      <Ring radius={RINGS[1].radius} tube={0.006} material={own.traceSilver} y={0.012} />
      <Ring radius={SPHERE_RADIUS} tube={0.008} material={own.traceCyan} y={0.012} />

      {/* What the sculpture does to the floor under it: it takes light away, and gives some of its own. */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.016, 0]}>
        <planeGeometry args={[4.6, 4.6]} />
        <meshBasicMaterial ref={shade} map={materials.textures.glow} color="#000000" transparent opacity={0.5} depthWrite={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
        <planeGeometry args={[7.6, 7.6]} />
        <meshBasicMaterial ref={pool} map={materials.textures.glow} color="#2f9fc4" transparent opacity={0.24} depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.6, 0]}>
        <planeGeometry args={[13, 13]} />
        <meshBasicMaterial ref={under} map={materials.textures.glow} color="#3b5f86" transparent opacity={0.3} depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
    </group>
  );
}

/**
 * The scene's visible light: a faint cone from above the sculpture, and a soft glow in the dark behind it that
 * lifts its outline off the night. Both go out with the sound.
 */
function Beam({ look }: { look: Look }) {
  const { materials } = useScene();
  const behind = useRef<THREE.MeshBasicMaterial>(null);
  const material = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({ uColor: { value: new THREE.Color(COLOR.silver) }, uStrength: { value: 0.04 } }), []);
  useFrame(() => {
    if (!material.current) return;
    const strength = 0.042 * (0.3 + 0.7 * look.current.light) * (1 - look.current.night);
    setUniform(material.current, "uStrength", strength);
    material.current.visible = strength > 0.0005;
    if (behind.current) setOpacity(behind.current, 0.34 * look.current.light * (1 - look.current.night));
  });
  return (
    <>
      <mesh position={[0, 4.6, 0]} renderOrder={3}>
        <cylinderGeometry args={[0.3, 3.3, 9.2, 48, 1, true]} />
        <shaderMaterial ref={material} vertexShader={BEAM_VERTEX} fragmentShader={BEAM_FRAGMENT} uniforms={uniforms} transparent depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, SCULPTURE_AT[1] + 0.3, -4.5]} renderOrder={-1}>
        <planeGeometry args={[19, 13]} />
        <meshBasicMaterial ref={behind} map={materials.textures.glow} color="#1c4f72" transparent opacity={0.34} depthWrite={false} blending={THREE.AdditiveBlending} fog={false} />
      </mesh>
    </>
  );
}

/**
 * The power control: a dial on a short post at the platform's front edge, leaning back to face the visitor. Its
 * symbol is lit while the sound universe is on, and becomes the scene's last point of light when it is off. The
 * page lays its real button exactly over the dial (`onControl` says where that is on screen).
 */
function PowerControl({ finale, look, own, onControl }: { finale: FinaleStore; look: Look; own: FinaleMaterials; onControl: (x: number, y: number, radius: number) => void }) {
  const { materials } = useScene();
  const head = useRef<THREE.Group>(null);
  const halo = useRef<THREE.MeshBasicMaterial>(null);
  const lamp = useRef<THREE.PointLight>(null);
  const sent = useRef({ x: -1, y: -1, radius: -1 });
  const work = useMemo(() => ({ centre: new THREE.Vector3(), edge: new THREE.Vector3() }), []);

  useFrame(({ camera, size, invalidate }) => {
    const now = look.current;
    // The control answers a press with a short flash, whichever way it is being turned.
    const since = finale.now.pressed ? (performance.now() - finale.now.pressed) / 1000 : 9;
    const flash = since < 1.2 ? Math.exp(-since * 4.5) : 0;
    if (flash > 0.01) invalidate();
    setStrength(own.glyph, CYAN, 1.5 + 0.9 * now.point + 1.4 * flash);
    if (halo.current) setOpacity(halo.current, Math.min(0.8, 0.12 + 0.34 * now.point + 0.4 * flash));
    if (lamp.current) lamp.current.intensity = 1.2 + 6 * now.point + 5 * flash;

    const group = head.current;
    if (!group) return;
    group.getWorldPosition(work.centre);
    work.edge.set(CONTROL_RADIUS, 0, 0).applyMatrix4(group.matrixWorld);
    work.centre.project(camera);
    work.edge.project(camera);
    const x = ((work.centre.x + 1) / 2) * size.width;
    const y = ((1 - work.centre.y) / 2) * size.height;
    const radius = Math.abs(((work.edge.x + 1) / 2) * size.width - x);
    const last = sent.current;
    if (Math.abs(x - last.x) < 0.4 && Math.abs(y - last.y) < 0.4 && Math.abs(radius - last.radius) < 0.4) return;
    sent.current = { x, y, radius };
    onControl(x, y, radius);
  });

  return (
    <group position={[CONTROL_AT[0], 0, CONTROL_AT[2]]}>
      <mesh material={materials.titanium} position={[0, CONTROL_AT[1] / 2 - 0.04, -0.07]}>
        <cylinderGeometry args={[0.07, 0.1, CONTROL_AT[1], 32]} />
      </mesh>
      <Ring radius={0.13} tube={0.012} material={materials.chrome} y={0.012} />
      <group ref={head} position={[0, CONTROL_AT[1], 0]} rotation={[CONTROL_LEAN, 0, 0]}>
        <mesh material={materials.titanium} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[CONTROL_RADIUS + 0.05, CONTROL_RADIUS + 0.07, 0.1, 64]} />
        </mesh>
        <mesh material={materials.gloss} position={[0, 0, 0.052]}>
          <circleGeometry args={[CONTROL_RADIUS, 64]} />
        </mesh>
        <mesh material={materials.chrome} position={[0, 0, 0.054]}>
          <torusGeometry args={[CONTROL_RADIUS + 0.012, 0.016, 10, 96]} />
        </mesh>
        {/* The symbol: an open ring and a bar through the opening. */}
        <mesh material={own.glyph} position={[0, -0.012, 0.06]} rotation={[0, 0, Math.PI / 2 + 0.6]}>
          <torusGeometry args={[0.135, 0.016, 8, 64, Math.PI * 2 - 1.2]} />
        </mesh>
        <mesh material={own.glyph} position={[0, 0.082, 0.06]}>
          <boxGeometry args={[0.032, 0.16, 0.012]} />
        </mesh>
        <mesh position={[0, 0, 0.07]}>
          <planeGeometry args={[1.7, 1.7]} />
          <meshBasicMaterial ref={halo} map={materials.textures.glow} color={COLOR.cyan} transparent opacity={0.12} depthWrite={false} blending={THREE.AdditiveBlending} />
        </mesh>
        <pointLight ref={lamp} position={[0, 0.1, 0.5]} color={COLOR.cyan} intensity={1.2} distance={6} decay={1.7} userData={{ finaleOwn: true }} />
      </group>
    </group>
  );
}

export function FinaleScene({
  finale,
  layout,
  grains,
  onControl,
  onPhase,
  onBuilt,
}: {
  finale: FinaleStore;
  layout: UniverseLayout;
  /** How many grains the sculpture dissolves into (fewer on a tablet or phone). */
  grains: number;
  onControl: (x: number, y: number, radius: number) => void;
  /** Called on every frame in which the transformation moved, with where it now is (0 = on, 1 = off). */
  onPhase: (phase: number) => void;
  onBuilt: () => void;
}) {
  const { tier } = useScene();
  const own = useFinaleMaterials();
  const look = useRef<FinaleLook>(finaleLook(finale.now.phase));
  const motes = useRef(1);
  useEffect(() => {
    onBuilt();
  }, [onBuilt]);
  useFrame(() => {
    motes.current = 0.2 + 0.8 * look.current.light;
  });

  return (
    <>
      <Clock finale={finale} look={look} onPhase={onPhase} />
      <Atmosphere />
      <LightingSystem layout={layout} only="midnight" />
      <Night look={look} />
      <Platform look={look} own={own} />
      <Beam look={look} />
      <SoundSculpture look={look} own={own} />
      <Dust look={look} count={grains} />
      <PowerControl finale={finale} look={look} own={own} onControl={onControl} />
      <group position={[SCULPTURE_AT[0], SCULPTURE_AT[1], SCULPTURE_AT[2]]}>
        <ParticleField count={tier === "full" ? 520 : 380} inner={1.7} outer={4.4} thickness={3.4} color={COLOR.cyan} size={0.05} speed={0.035} seed={17} opacity={0.62} level={motes} />
      </group>
    </>
  );
}
