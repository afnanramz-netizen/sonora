"use client";

import { RANGES, RANGE_LABEL, type Range } from "../types";

/** The time range, in one row above everything it scopes. It is a set of toggle buttons (one pressed), so a keyboard and a screen reader get it too. */
export function RangeTabs({ value, onChange, busy }: { value: Range; onChange: (range: Range) => void; busy: boolean }) {
  return (
    <div role="group" aria-label="Time range for the cards and charts" className="cr-seg" aria-busy={busy}>
      {RANGES.map((range) => (
        <button key={range} type="button" aria-pressed={value === range} onClick={() => onChange(range)}>
          {RANGE_LABEL[range]}
        </button>
      ))}
    </div>
  );
}
