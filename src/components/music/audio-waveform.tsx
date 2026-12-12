"use client";

import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils/cn";

/**
 * Animated audio waveform drawn on a canvas. It is decorative and DEMO only:
 * the motion is generated from sine waves, not from any real audio signal.
 * It animates only while `playing`, pauses off screen and when the tab is
 * hidden, and holds still for visitors who prefer reduced motion.
 */
export function AudioWaveform({
  playing,
  bars = 56,
  seed = 1,
  className,
}: {
  playing: boolean;
  bars?: number;
  seed?: number;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const playingRef = useRef(playing);

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let visible = true;
    let time = seed * 10;
    let last = performance.now();
    let width = 0;
    let height = 0;

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.max(1, Math.floor(width * ratio));
      canvas.height = Math.max(1, Math.floor(height * ratio));
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };

    const draw = (animatedAmount: number) => {
      const style = getComputedStyle(canvas);
      const colorA = style.getPropertyValue("--wave-a").trim() || "#c4f2ff";
      const colorB = style.getPropertyValue("--wave-b").trim() || "#3f8fb8";

      context.clearRect(0, 0, width, height);
      const gradient = context.createLinearGradient(0, 0, 0, height);
      gradient.addColorStop(0, colorA);
      gradient.addColorStop(0.5, colorB);
      gradient.addColorStop(1, colorA);
      context.fillStyle = gradient;

      const gap = 3;
      const barWidth = Math.max(2, (width - gap * (bars - 1)) / bars);
      const middle = height / 2;

      for (let i = 0; i < bars; i += 1) {
        const position = i / (bars - 1);
        // A bell-shaped envelope keeps the loudest bars in the middle.
        const envelope = Math.sin(Math.PI * position) ** 0.75;
        const wobble =
          (Math.sin(i * 0.55 + time * 3.1) +
            0.8 * Math.sin(i * 0.23 - time * 2.2 + seed) +
            0.4 * Math.sin(i * 1.1 + time * 5.3)) /
            2.2 *
            0.5 +
          0.5;
        const resting = 0.14 + 0.1 * Math.sin(i * 0.9 + seed);
        const amount = resting + (0.12 + 0.88 * wobble - resting) * animatedAmount;
        const barHeight = Math.max(3, amount * envelope * height * 0.92);
        const x = i * (barWidth + gap);
        context.globalAlpha = 0.45 + 0.55 * envelope;
        context.beginPath();
        context.roundRect(x, middle - barHeight / 2, barWidth, barHeight, barWidth / 2);
        context.fill();
      }
      context.globalAlpha = 1;
    };

    let animatedAmount = playingRef.current ? 1 : 0;

    const loop = (now: number) => {
      const delta = Math.min(0.05, (now - last) / 1000);
      last = now;
      const target = playingRef.current && !reduceMotion ? 1 : 0;
      animatedAmount += (target - animatedAmount) * Math.min(1, delta * 5);
      if (playingRef.current && !reduceMotion) time += delta;
      draw(animatedAmount);
      frame = visible && !document.hidden ? requestAnimationFrame(loop) : 0;
    };

    resize();
    draw(animatedAmount);
    if (!reduceMotion) frame = requestAnimationFrame(loop);

    const resizeObserver = new ResizeObserver(() => {
      resize();
      draw(animatedAmount);
    });
    resizeObserver.observe(canvas);

    const visibilityObserver = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? true;
      if (visible && !frame && !reduceMotion) {
        last = performance.now();
        frame = requestAnimationFrame(loop);
      }
    });
    visibilityObserver.observe(canvas);

    const onVisibility = () => {
      if (!document.hidden && !frame && visible && !reduceMotion) {
        last = performance.now();
        frame = requestAnimationFrame(loop);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      visibilityObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [bars, seed]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={cn("block h-16 w-full", className)}
    />
  );
}
