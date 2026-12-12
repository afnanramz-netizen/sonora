"use client";

import type { CSSProperties } from "react";

import { cn } from "@/lib/utils/cn";

/**
 * A styled range input (progress and volume). It is a real <input type="range">,
 * so the keyboard (arrows, Home, End, PageUp/Down) and screen readers work
 * without extra code. `valueText` gives the spoken value, e.g. "1 minute 14".
 */
export function Slider({
  value,
  min = 0,
  max = 100,
  step = 1,
  onChange,
  label,
  valueText,
  className,
}: {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (value: number) => void;
  label: string;
  valueText?: string;
  className?: string;
}) {
  const range = max - min;
  const percent = range > 0 ? ((value - min) / range) * 100 : 0;

  return (
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      aria-label={label}
      aria-valuetext={valueText}
      onChange={(event) => onChange(Number(event.target.value))}
      className={cn("sn-range", className)}
      style={{ "--fill": `${Math.min(100, Math.max(0, percent))}%` } as CSSProperties}
    />
  );
}
