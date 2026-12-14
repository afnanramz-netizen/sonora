"use client";

import { AudioLines } from "lucide-react";
import { useEffect, useRef, useSyncExternalStore } from "react";

import { Avatar } from "@/components/ui/avatar";
import { hueFromId } from "@/lib/profiles/profile";
import { smoothLevel } from "@/lib/voice/speaking";

import type { LevelMonitor } from "../engine/levels";

interface StageColors {
  readonly accent: string;
  readonly hi: string;
  readonly chrome: string;
}

const STAGE_HEIGHT = 132;
const FRAME_MS = 33; // about 30 frames a second is plenty for a glow and costs little
const SAMPLES = 256;

/** The theme's own colours (Arctic Night or Arctic Pearl), read from the page's variables. */
function readColors(): StageColors {
  const style = getComputedStyle(document.documentElement);
  const pick = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  return { accent: pick("--accent", "#477f9b"), hi: pick("--accent-hi", "#8cc6dc"), chrome: pick("--ink", "#e6f3f8") };
}

/**
 * The stage: glowing chrome rings, ripples and the real waveform of whoever is
 * speaking. Everything it draws comes from the analyser of the active speaker's
 * actual audio (src/features/voice/engine/levels.ts): quiet room, quiet stage.
 * One canvas, redrawn about 30 times a second only while it is on screen and the
 * page is visible; with "reduce motion" it draws still frames when someone starts
 * or stops speaking instead.
 */
export function VoiceStage({
  levels,
  nameOf,
  avatarOf,
  youId,
}: {
  levels: LevelMonitor;
  nameOf: (userId: string) => string;
  avatarOf: (userId: string) => string | null;
  youId: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const speaking = useSyncExternalStore(levels.subscribe, levels.getSpeakingSnapshot, levels.getSpeakingSnapshot);
  const active = speaking.active;

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const ctx = context;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const samples = new Uint8Array(new ArrayBuffer(SAMPLES));
    const ripples: number[] = [];

    let colors = readColors();
    let width = 0;
    let raf = 0;
    let last = 0;
    let level = 0;
    let wasSpeaking = false;

    const resize = () => {
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      width = canvas.clientWidth;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(STAGE_HEIGHT * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };

    const draw = (now: number) => {
      const speakerId = levels.getSpeakingSnapshot().active;
      const reading = speakerId ? levels.read(speakerId) : { level: 0, speaking: false };
      level = reduceMotion ? reading.level : smoothLevel(level, reading.level, 0.45, 0.1);
      if (reading.speaking && !wasSpeaking) ripples.push(now);
      wasSpeaking = reading.speaking;

      const w = width;
      const h = STAGE_HEIGHT;
      const cx = w / 2;
      const cy = h / 2;
      const base = 22;
      const reach = h / 2 - 3; // rings never run off the stage
      ctx.clearRect(0, 0, w, h);

      // Soft light behind everything: brighter the louder it is.
      const glow = ctx.createRadialGradient(cx, cy, base * 0.4, cx, cy, base * 3.6);
      glow.addColorStop(0, colors.hi);
      glow.addColorStop(1, "transparent");
      ctx.globalAlpha = 0.08 + level * 0.34;
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);

      // The real waveform of the person who is speaking (a calm line when nobody is).
      const hasWave = speakerId ? levels.getWaveform(speakerId, samples) : false;
      const line = ctx.createLinearGradient(0, 0, w, 0);
      line.addColorStop(0, "transparent");
      line.addColorStop(0.25, colors.accent);
      line.addColorStop(0.5, colors.chrome);
      line.addColorStop(0.75, colors.accent);
      line.addColorStop(1, "transparent");
      ctx.globalAlpha = 0.35 + level * 0.55;
      ctx.strokeStyle = line;
      ctx.lineWidth = 1.4 + level * 1.6;
      ctx.lineJoin = "round";
      ctx.beginPath();
      for (let i = 0; i < SAMPLES; i += 1) {
        const x = (i / (SAMPLES - 1)) * w;
        const sample = hasWave ? (samples[i]! - 128) / 128 : Math.sin(i / 11 + now / 900) * 0.025;
        const y = cy + sample * h * 0.42 * (hasWave ? 1.7 : 1);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Chrome rings that swell with the level, each catching light at a different angle.
      for (let ring = 0; ring < 3; ring += 1) {
        const breathe = reduceMotion ? 0 : Math.sin(now / 1400 + ring) * 1.2;
        const radius = Math.min(reach, base + 8 + ring * 9 + level * (10 + ring * 4) + breathe);
        const angle = reduceMotion ? ring : now / 2600 + ring * 1.7;
        const dx = Math.cos(angle) * radius;
        const dy = Math.sin(angle) * radius;
        const sheen = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
        sheen.addColorStop(0, colors.accent);
        sheen.addColorStop(0.45, colors.hi);
        sheen.addColorStop(0.5, colors.chrome);
        sheen.addColorStop(0.55, colors.hi);
        sheen.addColorStop(1, colors.accent);
        ctx.globalAlpha = (0.78 - ring * 0.2) * (0.4 + 0.6 * Math.min(1, level * 2.2));
        ctx.strokeStyle = sheen;
        ctx.lineWidth = Math.max(0.8, 1.6 + level * 2.8 - ring * 0.5);
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.stroke();
      }

      // A ripple spreads out each time someone starts speaking.
      for (let i = ripples.length - 1; i >= 0; i -= 1) {
        const age = (now - ripples[i]!) / 1000;
        if (age > 1.1) {
          ripples.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = (1 - age / 1.1) * 0.5;
        ctx.strokeStyle = colors.hi;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, cy, Math.min(reach, base + 8 + age * 60), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (document.hidden || now - last < FRAME_MS) return;
      last = now;
      draw(now);
    };

    resize();
    const resizeObserver = new ResizeObserver(() => {
      resize();
      if (reduceMotion) draw(performance.now());
    });
    resizeObserver.observe(canvas);
    const themeObserver = new MutationObserver(() => {
      colors = readColors();
      if (reduceMotion) draw(performance.now());
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });

    let stopStills: (() => void) | null = null;
    if (reduceMotion) {
      // Still pictures only: redraw when someone starts or stops speaking.
      draw(performance.now());
      stopStills = levels.subscribe(() => draw(performance.now()));
    } else {
      raf = requestAnimationFrame(frame);
    }

    return () => {
      cancelAnimationFrame(raf);
      stopStills?.();
      resizeObserver.disconnect();
      themeObserver.disconnect();
    };
  }, [levels]);

  return (
    <div className="relative overflow-hidden rounded-control border border-border bg-ink/[0.03]" style={{ height: STAGE_HEIGHT }}>
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-hidden="true" />
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-center">
        {active ? (
          <>
            <span className="sn-voice-glow" data-voice-user={active}>
              <Avatar name={nameOf(active)} hue={hueFromId(active)} src={avatarOf(active)} size="lg" speaking />
            </span>
            <span className="rounded-full bg-black/35 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur">{active === youId ? "You" : nameOf(active)}</span>
          </>
        ) : (
          <>
            <AudioLines className="size-6 text-ink-faint" aria-hidden="true" />
            <span className="absolute inset-x-0 bottom-1.5 text-[11px] font-medium text-ink-faint">Quiet. Waiting for someone to speak.</span>
          </>
        )}
      </div>
    </div>
  );
}
