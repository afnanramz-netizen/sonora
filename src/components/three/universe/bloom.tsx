"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

/**
 * A restrained glow on the light lines only (high threshold), for capable computers. It uses the passes that
 * come with three.js, so no extra package. While it is mounted it draws the frame instead of React Three Fiber.
 */
export function Bloom() {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  const width = useThree((state) => state.size.width);
  const height = useThree((state) => state.size.height);
  const dpr = useThree((state) => state.viewport.dpr);

  const chain = useMemo(() => {
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    const composer = new EffectComposer(gl, target);
    const render = new RenderPass(scene, camera);
    const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.42, 0.38, 0.92);
    const output = new OutputPass();
    composer.addPass(render);
    composer.addPass(bloom);
    composer.addPass(output);
    return { composer, render, bloom, output };
  }, [gl, scene, camera]);

  useEffect(() => {
    chain.composer.setPixelRatio(dpr);
    chain.composer.setSize(width, height);
  }, [chain, width, height, dpr]);

  useEffect(
    () => () => {
      chain.bloom.dispose();
      chain.output.dispose();
      chain.composer.dispose();
    },
    [chain],
  );

  useFrame(() => chain.composer.render(), 1);
  return null;
}
