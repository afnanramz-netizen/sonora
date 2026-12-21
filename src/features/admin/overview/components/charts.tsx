"use client";

import { Table2, LineChart as LineChartIcon } from "lucide-react";
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";

import { cn } from "@/lib/utils/cn";

import { formatCompact, formatNumber, hourRange, pointLabel, pointTitle } from "../format";

/*
 * The Overview's charts, drawn as SVG with no chart library. Each one has: a tooltip that follows the pointer (and the
 * arrow keys), a legend that doubles as a switch, a table view of exactly the same numbers, and a clear empty state. While
 * new numbers load the chart keeps its shape and dims. Colours are the validated set in admin.css (--cr-s1..3).
 */

export interface ChartSeries {
  readonly key: string;
  readonly label: string;
  readonly color: string;
  /** One value per point; null where nothing is recorded (the line breaks there rather than drawing a zero). */
  readonly values: readonly (number | null)[];
  readonly area?: boolean;
  readonly dashed?: boolean;
}

/** A width that follows the element's size. The first draw uses `fallback` so the server and browser agree. */
function useWidth(fallback: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWidth(Math.max(240, Math.round(el.getBoundingClientRect().width)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** A round top-of-scale and tick values: whole numbers for small counts, 1-2-5 steps otherwise. */
export function niceScale(max: number): { top: number; ticks: number[] } {
  if (!(max > 0)) return { top: 4, ticks: [0, 1, 2, 3, 4] };
  if (max <= 4) {
    const top = Math.ceil(max);
    return { top, ticks: Array.from({ length: top + 1 }, (_, i) => i) };
  }
  const raw = max / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= raw)!;
  const top = Math.ceil(max / step) * step;
  return { top, ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step) };
}

const MARGIN = { top: 12, right: 14, bottom: 26, left: 40 };

function labelIndexes(count: number, room: number): number[] {
  const fit = Math.max(2, Math.min(count, Math.floor(room / 64)));
  if (count <= fit) return Array.from({ length: count }, (_, i) => i);
  return Array.from({ length: fit }, (_, k) => Math.round((k * (count - 1)) / (fit - 1)));
}

export const TimeSeriesChart = memo(function TimeSeriesChart({
  label,
  points,
  bucket,
  series,
  busy = false,
  emptyText,
  height = 240,
  note,
}: {
  label: string;
  points: readonly string[];
  bucket: "hour" | "day";
  series: readonly ChartSeries[];
  busy?: boolean;
  emptyText: string;
  height?: number;
  note?: string;
}) {
  const [ref, width] = useWidth(640);
  const gradient = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [active, setActive] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);

  const shown = useMemo(() => series.filter((s) => !hidden.has(s.key)), [series, hidden]);
  const hasData = series.some((s) => s.values.some((v) => (v ?? 0) > 0));
  const max = useMemo(() => Math.max(0, ...shown.flatMap((s) => s.values.map((v) => v ?? 0))), [shown]);
  const scale = useMemo(() => niceScale(max), [max]);

  const inner = { w: width - MARGIN.left - MARGIN.right, h: height - MARGIN.top - MARGIN.bottom };
  const n = points.length;
  const x = (i: number) => MARGIN.left + (n <= 1 ? inner.w / 2 : (i * inner.w) / (n - 1));
  const y = (v: number) => MARGIN.top + inner.h - (v / scale.top) * inner.h;

  const move = useCallback(
    (event: ReactPointerEvent<SVGRectElement>) => {
      const box = event.currentTarget.getBoundingClientRect();
      const px = event.clientX - box.left;
      setActive(n <= 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round((px / box.width) * (n - 1)))));
    },
    [n],
  );
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (n === 0) return;
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key as "ArrowLeft" | "ArrowRight"];
    if (step) setActive((current) => Math.max(0, Math.min(n - 1, (current ?? (step > 0 ? -1 : n)) + step)));
    else if (event.key === "Home") setActive(0);
    else if (event.key === "End") setActive(n - 1);
    else if (event.key === "Escape") setActive(null);
    else return;
    event.preventDefault();
  };

  const toggle = (key: string) =>
    setHidden((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else if (next.size < series.length - 1) next.add(key); // one series always stays
      return next;
    });

  const readout = active === null ? "" : `${pointTitle(points[active]!, bucket)}: ${series.map((s) => `${s.label} ${s.values[active] === null ? "not recorded" : formatNumber(s.values[active]!)}`).join(", ")}`;
  const tipLeft = active === null ? 0 : Math.min(Math.max(x(active) + 12, 4), width - 200);

  return (
    <div className="cr-chart" data-busy={busy ? "true" : "false"} aria-busy={busy}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1" aria-label="Series (press to show or hide)">
          {series.map((s) => (
            <li key={s.key}>
              <button type="button" aria-pressed={!hidden.has(s.key)} onClick={() => toggle(s.key)} className="flex min-h-8 items-center gap-2 rounded-md px-1 text-xs text-[var(--cr-muted)] hover:text-[var(--cr-text)] aria-[pressed=false]:opacity-45">
                <span aria-hidden="true" className="inline-block h-0.5 w-4 rounded-full" style={s.dashed ? { backgroundImage: `repeating-linear-gradient(90deg, ${s.color} 0 4px, transparent 4px 7px)` } : { backgroundColor: s.color }} />
                {s.label}
              </button>
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => setAsTable((value) => !value)} aria-pressed={asTable} className="flex min-h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-[var(--cr-muted)] hover:bg-[rgb(255_255_255/0.06)] hover:text-[var(--cr-text)]">
          {asTable ? <LineChartIcon className="size-3.5" aria-hidden="true" /> : <Table2 className="size-3.5" aria-hidden="true" />}
          {asTable ? "Chart" : "Table"}
        </button>
      </div>

      {asTable ? (
        <div className="max-h-[17rem] overflow-auto rounded-lg border border-[var(--cr-line)]">
          <table className="w-full border-collapse text-xs">
            <caption className="sr-only">{label}, as a table</caption>
            <thead className="sticky top-0 bg-[var(--cr-surface)]">
              <tr>
                <th scope="col" className="cr-label px-3 py-2 text-left">{bucket === "hour" ? "Hour (UTC)" : "Day (UTC)"}</th>
                {series.map((s) => (
                  <th key={s.key} scope="col" className="cr-label px-3 py-2 text-right">{s.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {points.map((t, i) => (
                <tr key={t} className="border-t border-[var(--cr-line)]">
                  <th scope="row" className="px-3 py-1.5 text-left font-medium text-[var(--cr-muted)]">{pointTitle(t, bucket)}</th>
                  {series.map((s) => (
                    <td key={s.key} className="cr-num px-3 py-1.5 text-right">{s.values[i] === null ? "—" : formatNumber(s.values[i]!)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : !hasData ? (
        <div className="grid place-items-center rounded-lg border border-dashed border-[var(--cr-line)] px-4 text-center text-sm text-[var(--cr-muted)]" style={{ height }}>
          {emptyText}
        </div>
      ) : (
        // The wrapper is the one tab stop: the arrow keys move along the points, as the pointer does.
        <div ref={ref} className="relative" tabIndex={0} role="group" aria-label={`${label}. Use the left and right arrow keys to read each point.`} onKeyDown={keys} onBlur={() => setActive(null)} onPointerLeave={() => setActive(null)}>
          <svg width={width} height={height} className="block overflow-visible" aria-hidden="true">
            <defs>
              {series.map((s) => (
                <linearGradient key={s.key} id={`${gradient}${s.key}`} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" style={{ stopColor: s.color, stopOpacity: 0.22 }} />
                  <stop offset="100%" style={{ stopColor: s.color, stopOpacity: 0 }} />
                </linearGradient>
              ))}
            </defs>
            {scale.ticks.map((tick) => (
              <g key={tick}>
                <line x1={MARGIN.left} x2={width - MARGIN.right} y1={y(tick)} y2={y(tick)} style={{ stroke: "var(--cr-grid)" }} strokeWidth={1} />
                <text x={MARGIN.left - 8} y={y(tick)} textAnchor="end" dominantBaseline="middle" fontSize={11} style={{ fill: "var(--cr-faint)" }}>
                  {formatCompact(tick)}
                </text>
              </g>
            ))}
            {labelIndexes(n, inner.w).map((i) => (
              <text key={i} x={x(i)} y={height - 7} textAnchor={i === 0 && n > 1 ? "start" : i === n - 1 && n > 1 ? "end" : "middle"} fontSize={11} style={{ fill: "var(--cr-faint)" }}>
                {pointLabel(points[i]!, bucket)}
              </text>
            ))}
            {shown.map((s) => {
              const runs: string[] = [];
              let current = "";
              s.values.forEach((v, i) => {
                if (v === null) {
                  if (current) runs.push(current);
                  current = "";
                } else current += `${current ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
              });
              if (current) runs.push(current);
              return (
                <g key={s.key}>
                  {s.area
                    ? runs.map((run, k) => {
                        const nums = run.split(/[ML]/).filter(Boolean).map((pair) => pair.split(" ").map(Number));
                        const first = nums[0]!;
                        const last = nums[nums.length - 1]!;
                        return <path key={k} d={`${run}L${last[0]} ${y(0)}L${first[0]} ${y(0)}Z`} fill={`url(#${gradient}${s.key})`} />;
                      })
                    : null}
                  {runs.map((run, k) => (
                    <path key={k} d={run} fill="none" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={s.dashed ? "5 4" : undefined} style={{ stroke: s.color }} />
                  ))}
                  {n === 1 || s.values.filter((v) => v !== null).length === 1
                    ? s.values.map((v, i) => (v === null ? null : <circle key={i} cx={x(i)} cy={y(v)} r={3.5} style={{ fill: s.color }} />))
                    : null}
                </g>
              );
            })}
            {active !== null ? (
              <g>
                <line x1={x(active)} x2={x(active)} y1={MARGIN.top} y2={MARGIN.top + inner.h} style={{ stroke: "var(--cr-line-strong)" }} strokeWidth={1} />
                {shown.map((s) => {
                  const v = s.values[active];
                  return v === null || v === undefined ? null : <circle key={s.key} cx={x(active)} cy={y(v)} r={4.5} strokeWidth={2} style={{ fill: s.color, stroke: "var(--cr-surface)" }} />;
                })}
              </g>
            ) : null}
            {/* The pointer's target is the whole plot, far bigger than any line or dot. */}
            <rect x={MARGIN.left} y={MARGIN.top} width={inner.w} height={inner.h} fill="transparent" onPointerMove={move} onPointerDown={move} />
          </svg>
          {active !== null ? (
            <div className="cr-chart-tip" style={{ left: tipLeft, top: 6 }} role="presentation">
              <p className="mb-1.5 font-semibold text-[var(--cr-text)]">{pointTitle(points[active]!, bucket)}</p>
              <ul className="space-y-1">
                {series.map((s) => (
                  <li key={s.key} className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-2 text-[var(--cr-muted)]">
                      <span aria-hidden="true" className="inline-block h-0.5 w-3 rounded-full" style={{ background: s.color }} />
                      {s.label}
                    </span>
                    <span className="cr-num font-semibold text-[var(--cr-text)]">{s.values[active] === null ? "—" : formatNumber(s.values[active]!)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <p className="sr-only" aria-live="polite">{readout}</p>
        </div>
      )}
      {note ? <p className="mt-2 text-xs leading-5 text-[var(--cr-faint)]">{note}</p> : null}
    </div>
  );
});

/** The day, hour by hour: when people listen. One bar per hour of the day (UTC); the busiest is marked. */
export const HourBars = memo(function HourBars({ hours, busy = false, emptyText }: { hours: readonly { hour: number; sessions: number }[]; busy?: boolean; emptyText: string }) {
  const [ref, width] = useWidth(520);
  const [active, setActive] = useState<number | null>(null);
  const total = hours.reduce((sum, h) => sum + h.sessions, 0);
  const peak = hours.reduce((best, h) => (h.sessions > best.sessions ? h : best), hours[0] ?? { hour: 0, sessions: 0 });
  const scale = niceScale(peak.sessions);
  const height = 120;
  const base = height - 20;
  const slot = (width - 8) / 24;
  const barW = Math.max(4, slot - 3);
  const readout = active === null ? "" : `${hourRange(active)}: ${formatNumber(hours[active]!.sessions)} listening sessions`;

  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key as "ArrowLeft" | "ArrowRight"];
    if (step) setActive((current) => Math.max(0, Math.min(23, (current ?? (step > 0 ? -1 : 24)) + step)));
    else if (event.key === "Home") setActive(0);
    else if (event.key === "End") setActive(23);
    else if (event.key === "Escape") setActive(null);
    else return;
    event.preventDefault();
  };

  if (total === 0) {
    return <div className="grid h-28 place-items-center rounded-lg border border-dashed border-[var(--cr-line)] px-4 text-center text-sm text-[var(--cr-muted)]">{emptyText}</div>;
  }
  return (
    <div className="cr-chart" data-busy={busy ? "true" : "false"} aria-busy={busy}>
      <p className="mb-2 text-xs text-[var(--cr-muted)]">
        Busiest hour: <span className="font-semibold text-[var(--cr-text)]">{hourRange(peak.hour)}</span> <span className="cr-num">({formatNumber(peak.sessions)} sessions)</span>
      </p>
      <div ref={ref} className="relative" tabIndex={0} role="group" aria-label="Listening sessions by hour of the day. Use the left and right arrow keys to read each hour." onKeyDown={keys} onBlur={() => setActive(null)} onPointerLeave={() => setActive(null)}>
        <svg width={width} height={height} className="block overflow-visible" aria-hidden="true">
          <line x1={4} x2={width - 4} y1={base} y2={base} style={{ stroke: "var(--cr-line-strong)" }} />
          {hours.map((h, i) => {
            const barH = Math.max(h.sessions > 0 ? 3 : 0, (h.sessions / scale.top) * (base - 6));
            const left = 4 + i * slot + (slot - barW) / 2;
            return (
              <g key={h.hour}>
                <rect className="cr-bar" x={left} y={base - barH} width={barW} height={barH} rx={3} style={{ fill: "var(--cr-s1)", opacity: active === i || h.hour === peak.hour ? 1 : 0.55 }} />
                {h.hour % 6 === 0 ? (
                  <text x={left + barW / 2} y={height - 5} textAnchor="middle" fontSize={11} style={{ fill: "var(--cr-faint)" }}>
                    {String(h.hour).padStart(2, "0")}
                  </text>
                ) : null}
                {/* A column wider than the bar is the hit target. */}
                <rect x={4 + i * slot} y={0} width={slot} height={height - 16} fill="transparent" onPointerEnter={() => setActive(i)} onPointerDown={() => setActive(i)} />
              </g>
            );
          })}
        </svg>
        {active !== null ? (
          <div className="cr-chart-tip" style={{ left: Math.min(Math.max(4 + active * slot - 70, 0), width - 200), top: -4 }} role="presentation">
            <p className="font-semibold text-[var(--cr-text)]">{hourRange(active)}</p>
            <p className="mt-0.5 text-[var(--cr-muted)]">
              <span className="cr-num font-semibold text-[var(--cr-text)]">{formatNumber(hours[active]!.sessions)}</span> listening sessions
            </p>
          </div>
        ) : null}
        <p className="sr-only" aria-live="polite">{readout}</p>
      </div>
    </div>
  );
});

/** A line of 8 to 30 points, small enough for a card. It has no axes; its words say what it is and its first and last values. */
export const Sparkline = memo(function Sparkline({ values, label, color = "var(--cr-s1)" }: { values: readonly number[]; label: string; color?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const w = 120;
  const h = 36;
  const max = Math.max(1, ...values);
  const step = values.length > 1 ? w / (values.length - 1) : w;
  const pts = values.map((v, i) => [values.length > 1 ? i * step : w / 2, h - 3 - (v / max) * (h - 8)] as const);
  const d = pts.map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(1)} ${py.toFixed(1)}`).join("");
  const last = pts[pts.length - 1];
  const flat = values.every((v) => v === 0);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-9 w-full overflow-visible" role="img" aria-label={`${label}: ${values.length ? `from ${formatNumber(values[0]!)} to ${formatNumber(values[values.length - 1]!)}` : "no data"}`}>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" style={{ stopColor: color, stopOpacity: 0.25 }} />
          <stop offset="100%" style={{ stopColor: color, stopOpacity: 0 }} />
        </linearGradient>
      </defs>
      {values.length > 1 && !flat ? <path d={`${d}L${w} ${h}L0 ${h}Z`} fill={`url(#${id})`} /> : null}
      <path d={d} fill="none" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" style={{ stroke: flat ? "var(--cr-line-strong)" : color }} />
      {last && !flat ? <circle cx={last[0]} cy={last[1]} r={2.4} vectorEffect="non-scaling-stroke" style={{ fill: color }} /> : null}
    </svg>
  );
});

export interface Segment {
  readonly key: string;
  readonly label: string;
  readonly value: number;
  readonly color: string;
}

/** Parts of a whole as one bar with 2px gaps, and a key that names each part with its number. */
export const SegmentedBar = memo(function SegmentedBar({ segments, label, emptyText }: { segments: readonly Segment[]; label: string; emptyText: string }) {
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  if (total === 0) return <p className="rounded-lg border border-dashed border-[var(--cr-line)] px-3 py-4 text-center text-sm text-[var(--cr-muted)]">{emptyText}</p>;
  return (
    <div>
      <div className="flex h-3 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={`${label}: ${segments.map((s) => `${s.label} ${s.value}`).join(", ")}`}>
        {segments
          .filter((s) => s.value > 0)
          .map((s) => (
            <div key={s.key} title={`${s.label}: ${formatNumber(s.value)}`} className="h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${(s.value / total) * 100}%`, background: s.color }} />
          ))}
      </div>
      <ul className="mt-3 space-y-1.5">
        {segments.map((s) => (
          <li key={s.key} className="flex items-center justify-between gap-2 text-xs">
            <span className="flex min-w-0 items-center gap-2 text-[var(--cr-muted)]">
              <span aria-hidden="true" className="size-2 shrink-0 rounded-sm" style={{ background: s.color }} />
              <span className="truncate">{s.label}</span>
            </span>
            <span className="cr-num font-semibold">{formatNumber(s.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
});

/** Rows of a label, a bar and its number and share. Every row is named, so nothing relies on colour. */
export const HorizontalBars = memo(function HorizontalBars({ rows, label, emptyText, className }: { rows: readonly { key: string; label: string; hint?: string; value: number }[]; label: string; emptyText: string; className?: string }) {
  const total = rows.reduce((sum, r) => sum + r.value, 0);
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (total === 0) return <p className="rounded-lg border border-dashed border-[var(--cr-line)] px-3 py-4 text-center text-sm text-[var(--cr-muted)]">{emptyText}</p>;
  return (
    <ul className={cn("space-y-2.5", className)} aria-label={label}>
      {rows.map((r) => (
        <li key={r.key} title={r.hint}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-xs">
            <span className="text-[var(--cr-muted)]">{r.label}</span>
            <span className="cr-num font-semibold">
              {formatNumber(r.value)} <span className="font-normal text-[var(--cr-faint)]">· {Math.round((r.value / total) * 100)}%</span>
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-[rgb(255_255_255/0.06)]">
            <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${(r.value / max) * 100}%`, background: "var(--cr-s1)" }} />
          </div>
        </li>
      ))}
    </ul>
  );
});
