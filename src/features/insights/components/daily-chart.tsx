"use client";

import { motion, useReducedMotion } from "motion/react";

import { bucketDays, formatDay, formatDuration } from "@/lib/insights/ranges";
import type { DaySeconds } from "@/lib/insights/types";

const WIDTH = 640;
const HEIGHT = 190;
const TOP = 14;
const BOTTOM = 28;
const MAX_BARS = 40;

/**
 * Listening per day (or per few days when the range is long), drawn as plain SVG:
 * no chart library, no hidden data. Every bar says what it is in words (for people
 * who cannot see colour or use a screen reader) and the same numbers are in a table
 * for assistive technology.
 */
export function DailyChart({ days, today }: { days: readonly DaySeconds[]; today: string }) {
  const reduceMotion = useReducedMotion();
  const bars = bucketDays(days, MAX_BARS);
  const max = Math.max(60, ...bars.map((bar) => bar.seconds));
  const plotHeight = HEIGHT - TOP - BOTTOM;
  const slot = WIDTH / Math.max(1, bars.length);
  const barWidth = Math.max(3, Math.min(34, slot * 0.64));
  const label = (bar: { from: string; to: string }) => (bar.from === bar.to ? formatDay(bar.from) : `${formatDay(bar.from)} to ${formatDay(bar.to)}`);

  if (bars.length === 0) return null;

  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={`Listening time for each ${days.length === bars.length ? "day" : "few days"}. The longest bar is ${formatDuration(max)}.`} className="h-auto w-full">
        <line x1="0" x2={WIDTH} y1={HEIGHT - BOTTOM} y2={HEIGHT - BOTTOM} stroke="var(--line)" strokeWidth="1" />
        <line x1="0" x2={WIDTH} y1={TOP} y2={TOP} stroke="var(--line)" strokeWidth="1" strokeDasharray="3 5" opacity="0.6" />
        <text x="0" y={TOP - 3} fontSize="10" fill="var(--ink-faint)">
          {formatDuration(max)}
        </text>
        {bars.map((bar, index) => {
          const height = bar.seconds === 0 ? 0 : Math.max(3, (bar.seconds / max) * plotHeight);
          const x = index * slot + (slot - barWidth) / 2;
          const isToday = bar.to === today;
          return (
            <g key={bar.from}>
              <title>{`${label(bar)}: ${bar.seconds === 0 ? "nothing listened" : formatDuration(bar.seconds)}`}</title>
              <rect x={index * slot} y={TOP} width={slot} height={plotHeight} fill="transparent" />
              <motion.rect
                x={x}
                y={HEIGHT - BOTTOM - height}
                width={barWidth}
                height={height}
                rx={Math.min(5, barWidth / 2)}
                fill={isToday ? "var(--accent-hi)" : "var(--accent)"}
                opacity={bar.seconds === 0 ? 0 : 0.9}
                style={{ transformBox: "fill-box", transformOrigin: "50% 100%" }}
                initial={reduceMotion ? false : { scaleY: 0 }}
                animate={{ scaleY: 1 }}
                transition={{ duration: 0.5, delay: Math.min(0.5, index * 0.012), ease: "easeOut" }}
              />
            </g>
          );
        })}
        <text x="0" y={HEIGHT - 8} fontSize="10" fill="var(--ink-faint)">
          {formatDay(bars[0]!.from)}
        </text>
        {bars.length > 1 ? (
          <text x={WIDTH} y={HEIGHT - 8} fontSize="10" fill="var(--ink-faint)" textAnchor="end">
            {formatDay(bars[bars.length - 1]!.to)}
          </text>
        ) : null}
      </svg>
      <table className="sr-only">
        <caption>Listening time</caption>
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Time</th>
          </tr>
        </thead>
        <tbody>
          {bars.map((bar) => (
            <tr key={bar.from}>
              <th scope="row">{label(bar)}</th>
              <td>{bar.seconds === 0 ? "Nothing" : formatDuration(bar.seconds)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
