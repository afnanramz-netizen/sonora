"use client";

import { ArrowDownRight, ArrowRight, ArrowUpRight, Minus } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

import type { Change } from "../format";
import { describeChange } from "../format";
import { Sparkline } from "./charts";

/**
 * One headline number. It shows what the database gave and nothing else: a card whose number could not be read says so
 * (never a zero), a comparison appears only when there is an earlier period to compare with, and a trend line only when
 * there is history to draw.
 */
export function KpiCard({
  label,
  icon,
  value,
  caption,
  change,
  changePhrase,
  changeLead,
  noChange = "No earlier period to compare with yet",
  trend,
  trendLabel,
  unavailable,
  loading = false,
  compact = false,
}: {
  label: string;
  icon: ReactNode;
  /** Already formatted, or undefined when the number is not available. */
  value?: string;
  caption?: ReactNode;
  change?: Change;
  changePhrase?: string;
  /** What the comparison is about, when the big number is something else ("Sign-ups: 12% more than…"). */
  changeLead?: string;
  /** What to say when there is nothing to compare with. */
  noChange?: string;
  trend?: readonly number[] | null;
  trendLabel?: string;
  unavailable?: string;
  loading?: boolean;
  /** For cards with no history to compare or draw (a plain count): no comparison line, no space kept for a trend. */
  compact?: boolean;
}) {
  const comparison = change && changePhrase ? describeChange(change, changePhrase) : null;
  const said = comparison && changeLead ? `${changeLead}: ${comparison.charAt(0).toLowerCase()}${comparison.slice(1)}` : comparison;
  const Arrow = change?.kind === "up" || change?.kind === "from_zero" ? ArrowUpRight : change?.kind === "down" ? ArrowDownRight : Minus;
  const tone = change?.kind === "up" || change?.kind === "from_zero" ? "text-[var(--cr-ok)]" : change?.kind === "down" ? "text-[var(--cr-warn)]" : "text-[var(--cr-faint)]";
  return (
    <section data-lift className={cn("cr-card flex flex-col p-5", loading && "opacity-70")} aria-label={label} aria-busy={loading}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[0.8125rem] font-medium text-[var(--cr-muted)]">{label}</h2>
        <span className="grid size-8 place-items-center rounded-lg border border-[var(--cr-line)] bg-[rgb(255_255_255/0.04)] text-[var(--cr-accent-text)]" aria-hidden="true">
          {icon}
        </span>
      </div>
      {value === undefined ? (
        <p className="mt-3 text-lg font-semibold text-[var(--cr-faint)]">Unavailable</p>
      ) : (
        <p className="cr-num mt-2 text-[2rem] leading-none font-semibold tracking-tight">{value}</p>
      )}
      <div className={cn("text-xs leading-5", compact ? (value === undefined || said ? "mt-2" : "hidden") : "mt-2 min-h-5")}>
        {value === undefined ? (
          <p className="text-[var(--cr-faint)]">{unavailable ?? "This number cannot be read yet."}</p>
        ) : said ? (
          <p className={cn("flex items-center gap-1 font-medium", tone)}>
            <Arrow className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{said}</span>
          </p>
        ) : (
          <p className="flex items-center gap-1 text-[var(--cr-faint)]">
            <ArrowRight className="size-3.5 shrink-0 opacity-0" aria-hidden="true" />
            <span>{noChange}</span>
          </p>
        )}
      </div>
      <div className={cn("mt-auto", compact ? "pt-2" : "pt-3")}>
        {trend && trend.length > 1 ? (
          <Sparkline values={trend} label={trendLabel ?? `${label} trend`} />
        ) : compact ? null : (
          <div className="h-9" aria-hidden="true" />
        )}
        {caption ? <p className={cn("text-xs leading-5 text-[var(--cr-faint)]", !compact || (trend && trend.length > 1) ? "mt-2" : "")}>{caption}</p> : null}
      </div>
    </section>
  );
}
