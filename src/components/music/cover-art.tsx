import { useId, type ReactNode } from "react";

import {
  mulberry32,
  randomBetween,
  randomInt,
  ridgePath,
  tone,
  wavePath,
} from "@/lib/art/cover";
import { cn } from "@/lib/utils/cn";
import type { CoverSpec } from "@/types/content";

/**
 * Generated cover artwork. Eight small scenes (mountains, orb, city, waves,
 * rings, stars, dunes, aurora) drawn from a seed and two hues, so every demo
 * track, playlist and room has its own picture without any image files and
 * without borrowing anyone's real album art. Same spec, same picture.
 */
export function CoverArt({
  spec,
  label,
  className,
}: {
  spec: CoverSpec;
  /** Describes the picture when it stands alone. Omit for decoration. */
  label?: string;
  className?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const { hue, hue2, seed, scene } = spec;
  const random = mulberry32(seed);
  const gid = (name: string) => `${uid}-${name}`;
  const ref = (name: string) => `url(#${gid(name)})`;

  const stars = (count: number, maxY = 120): ReactNode =>
    Array.from({ length: count }).map((_, index) => (
      <circle
        key={`s${index}`}
        cx={randomBetween(random, 4, 196).toFixed(1)}
        cy={randomBetween(random, 4, maxY).toFixed(1)}
        r={randomBetween(random, 0.35, 1.25).toFixed(2)}
        fill="#ffffff"
        opacity={randomBetween(random, 0.35, 0.95).toFixed(2)}
      />
    ));

  let body: ReactNode;

  switch (scene) {
    case "mountains": {
      const sunX = randomBetween(random, 60, 140);
      const sunY = randomBetween(random, 62, 88);
      body = (
        <>
          <defs>
            <linearGradient id={gid("sky")} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={tone(hue, 0.17, 0.07)} />
              <stop offset="0.65" stopColor={tone(hue, 0.4, 0.14)} />
              <stop offset="1" stopColor={tone(hue2, 0.62, 0.16)} />
            </linearGradient>
            <radialGradient id={gid("sun")}>
              <stop offset="0" stopColor={tone(hue2, 0.97, 0.05)} />
              <stop offset="0.4" stopColor={tone(hue2, 0.86, 0.13, 0.85)} />
              <stop offset="1" stopColor={tone(hue2, 0.7, 0.15, 0)} />
            </radialGradient>
          </defs>
          <rect width="200" height="200" fill={ref("sky")} />
          {stars(34, 90)}
          <circle cx={sunX} cy={sunY} r="46" fill={ref("sun")} />
          <path d={ridgePath(random, 130, 52, 5)} fill={tone(hue, 0.42, 0.1)} />
          <path d={ridgePath(random, 150, 46, 4)} fill={tone(hue, 0.3, 0.08)} />
          <path d={ridgePath(random, 172, 36, 5)} fill={tone(hue, 0.19, 0.05)} />
        </>
      );
      break;
    }

    case "orb": {
      const cx = randomBetween(random, 88, 112);
      const cy = randomBetween(random, 90, 108);
      const radius = randomBetween(random, 40, 52);
      body = (
        <>
          <defs>
            <radialGradient id={gid("bg")} cx="0.5" cy="0.45" r="0.8">
              <stop offset="0" stopColor={tone(hue, 0.36, 0.15)} />
              <stop offset="1" stopColor={tone(hue, 0.1, 0.04)} />
            </radialGradient>
            <radialGradient id={gid("planet")} cx="0.32" cy="0.28" r="0.85">
              <stop offset="0" stopColor={tone(hue2, 0.96, 0.06)} />
              <stop offset="0.35" stopColor={tone(hue2, 0.74, 0.16)} />
              <stop offset="1" stopColor={tone(hue, 0.22, 0.1)} />
            </radialGradient>
          </defs>
          <rect width="200" height="200" fill={ref("bg")} />
          {stars(46, 190)}
          <ellipse cx={cx} cy={cy} rx={radius * 1.75} ry={radius * 0.42} fill="none" stroke={tone(hue2, 0.88, 0.1, 0.55)} strokeWidth="1.6" transform={`rotate(-18 ${cx} ${cy})`} />
          <circle cx={cx} cy={cy} r={radius} fill={ref("planet")} />
          <ellipse cx={cx} cy={cy} rx={radius * 1.75} ry={radius * 0.42} fill="none" stroke={tone(hue2, 0.92, 0.09, 0.85)} strokeWidth="2" strokeDasharray={`${radius * 2.6} 400`} strokeDashoffset={-radius * 3.6} transform={`rotate(-18 ${cx} ${cy})`} />
          <circle cx={randomBetween(random, 30, 55)} cy={randomBetween(random, 150, 175)} r="6" fill={tone(hue2, 0.8, 0.1, 0.9)} />
        </>
      );
      break;
    }

    case "city": {
      const buildings = Array.from({ length: 13 }).map((_, index) => {
        const width = randomBetween(random, 11, 22);
        const height = randomBetween(random, 34, 92);
        return { key: index, width, height, x: index * 15.5 - 4 };
      });
      body = (
        <>
          <defs>
            <linearGradient id={gid("sky")} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={tone(hue, 0.16, 0.07)} />
              <stop offset="0.7" stopColor={tone(hue, 0.42, 0.18)} />
              <stop offset="1" stopColor={tone(hue2, 0.7, 0.2)} />
            </linearGradient>
            <radialGradient id={gid("glow")} cx="0.5" cy="1" r="0.7">
              <stop offset="0" stopColor={tone(hue2, 0.85, 0.18, 0.75)} />
              <stop offset="1" stopColor={tone(hue2, 0.6, 0.18, 0)} />
            </radialGradient>
          </defs>
          <rect width="200" height="200" fill={ref("sky")} />
          {stars(24, 80)}
          <ellipse cx="100" cy="150" rx="120" ry="70" fill={ref("glow")} />
          {buildings.map((b) => (
            <g key={b.key}>
              <rect x={b.x} y={200 - b.height} width={b.width} height={b.height} fill={tone(hue, 0.13, 0.04)} />
              {Array.from({ length: Math.floor(b.height / 9) }).map((_, row) => (
                <rect
                  key={row}
                  x={b.x + 2.5 + randomInt(random, 0, 3) * 4.5}
                  y={200 - b.height + 4 + row * 9}
                  width="2.2"
                  height="3"
                  fill={tone(hue2, 0.88, 0.13, randomBetween(random, 0.2, 0.95))}
                />
              ))}
            </g>
          ))}
        </>
      );
      break;
    }

    case "waves": {
      body = (
        <>
          <defs>
            <linearGradient id={gid("sky")} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={tone(hue, 0.2, 0.08)} />
              <stop offset="1" stopColor={tone(hue2, 0.5, 0.15)} />
            </linearGradient>
          </defs>
          <rect width="200" height="200" fill={ref("sky")} />
          <circle cx={randomBetween(random, 110, 150)} cy="62" r="20" fill={tone(hue2, 0.92, 0.07, 0.9)} />
          {[0, 1, 2, 3, 4].map((layer) => (
            <path
              key={layer}
              d={wavePath(random, 100 + layer * 20, 13 - layer, 4)}
              fill={tone(hue, 0.52 - layer * 0.09, 0.13 - layer * 0.012, 0.92)}
            />
          ))}
        </>
      );
      break;
    }

    case "rings": {
      body = (
        <>
          <defs>
            <radialGradient id={gid("bg")} cx="0.5" cy="0.5" r="0.75">
              <stop offset="0" stopColor={tone(hue2, 0.5, 0.17)} />
              <stop offset="0.5" stopColor={tone(hue, 0.22, 0.09)} />
              <stop offset="1" stopColor={tone(hue, 0.09, 0.03)} />
            </radialGradient>
            <radialGradient id={gid("core")}>
              <stop offset="0" stopColor="#ffffff" />
              <stop offset="1" stopColor={tone(hue2, 0.85, 0.12, 0)} />
            </radialGradient>
          </defs>
          <rect width="200" height="200" fill={ref("bg")} />
          {[16, 32, 50, 70, 92, 118].map((r, index) => (
            <circle
              key={r}
              cx="100"
              cy="100"
              r={r + randomBetween(random, -2, 2)}
              fill="none"
              stroke={tone(hue2, 0.9 - index * 0.06, 0.09, 0.8 - index * 0.1)}
              strokeWidth={randomBetween(random, 0.8, 2.4).toFixed(2)}
              strokeDasharray={index % 2 ? `${randomInt(random, 30, 90)} 14` : undefined}
            />
          ))}
          <circle cx="100" cy="100" r="22" fill={ref("core")} />
        </>
      );
      break;
    }

    case "stars": {
      body = (
        <>
          <defs>
            <radialGradient id={gid("n1")} cx="0.3" cy="0.35" r="0.6">
              <stop offset="0" stopColor={tone(hue, 0.55, 0.19, 0.8)} />
              <stop offset="1" stopColor={tone(hue, 0.3, 0.1, 0)} />
            </radialGradient>
            <radialGradient id={gid("n2")} cx="0.72" cy="0.65" r="0.55">
              <stop offset="0" stopColor={tone(hue2, 0.62, 0.18, 0.7)} />
              <stop offset="1" stopColor={tone(hue2, 0.3, 0.1, 0)} />
            </radialGradient>
          </defs>
          <rect width="200" height="200" fill={tone(hue, 0.1, 0.035)} />
          <rect width="200" height="200" fill={ref("n1")} />
          <rect width="200" height="200" fill={ref("n2")} />
          {stars(70, 196)}
          <path d="M40 40 L128 98" stroke="#ffffff" strokeOpacity="0.75" strokeWidth="1" strokeLinecap="round" />
          <circle cx="40" cy="40" r="2" fill="#ffffff" />
        </>
      );
      break;
    }

    case "dunes": {
      body = (
        <>
          <defs>
            <linearGradient id={gid("sky")} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={tone(hue, 0.22, 0.12)} />
              <stop offset="0.55" stopColor={tone(hue, 0.5, 0.19)} />
              <stop offset="1" stopColor={tone(hue2, 0.78, 0.17)} />
            </linearGradient>
          </defs>
          <rect width="200" height="200" fill={ref("sky")} />
          <circle cx={randomBetween(random, 70, 130)} cy="92" r="30" fill={tone(hue2, 0.94, 0.1, 0.92)} />
          {[0, 1, 2].map((layer) => (
            <path
              key={layer}
              d={wavePath(random, 118 + layer * 24, 16, 3)}
              fill={tone(hue, 0.36 - layer * 0.11, 0.12 - layer * 0.025)}
            />
          ))}
        </>
      );
      break;
    }

    case "aurora":
    default: {
      const bands = [0, 1, 2].map((band) => {
        const y = 52 + band * 22;
        const lift = randomBetween(random, 18, 38);
        return (
          <path
            key={band}
            d={`M-10 ${y + 50} C 40 ${y - lift}, 90 ${y + lift}, 130 ${y - 6} S 190 ${y + 10}, 215 ${y - lift}
                L 215 ${y + 18} C 180 ${y + 40}, 140 ${y + 10}, 100 ${y + 38} S 30 ${y + 20}, -10 ${y + 80} Z`}
            fill={ref(`band${band}`)}
            opacity={0.85 - band * 0.15}
          />
        );
      });
      body = (
        <>
          <defs>
            <linearGradient id={gid("sky")} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={tone(hue, 0.1, 0.04)} />
              <stop offset="1" stopColor={tone(hue, 0.26, 0.09)} />
            </linearGradient>
            {[0, 1, 2].map((band) => (
              <linearGradient key={band} id={gid(`band${band}`)} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor={tone(band % 2 ? hue : hue2, 0.8, 0.17, 0.05)} />
                <stop offset="0.5" stopColor={tone(band % 2 ? hue : hue2, 0.78, 0.17, 0.8)} />
                <stop offset="1" stopColor={tone(band % 2 ? hue2 : hue, 0.6, 0.15, 0.1)} />
              </linearGradient>
            ))}
          </defs>
          <rect width="200" height="200" fill={ref("sky")} />
          {stars(40, 100)}
          {bands}
          <path d={ridgePath(random, 176, 30, 6)} fill={tone(hue, 0.1, 0.03)} />
        </>
      );
    }
  }

  return (
    <svg
      viewBox="0 0 200 200"
      preserveAspectRatio="xMidYMid slice"
      className={cn("block size-full", className)}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      {body}
      <defs>
        <linearGradient id={gid("gloss")} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.2" />
          <stop offset="0.45" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="1" stopColor="#000000" stopOpacity="0.28" />
        </linearGradient>
      </defs>
      <rect width="200" height="200" fill={ref("gloss")} />
    </svg>
  );
}
