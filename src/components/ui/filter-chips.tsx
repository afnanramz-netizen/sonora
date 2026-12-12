"use client";

import { cn } from "@/lib/utils/cn";

/**
 * A row of filter pills (single choice). Each pill is a toggle button, and
 * the group is labelled for screen readers. The row scrolls sideways on small
 * screens instead of wrapping into a wall of buttons.
 */
export function FilterChips({
  options,
  value,
  onChange,
  label,
  className,
}: {
  options: readonly string[];
  value: string;
  onChange: (value: string) => void;
  label: string;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        "-mx-1 flex gap-2 overflow-x-auto px-1 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        className,
      )}
    >
      {options.map((option) => {
        const active = option === value;
        return (
          <button
            key={option}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option)}
            className={cn(
              "h-10 shrink-0 rounded-full border px-5 text-sm font-semibold transition-[background-color,border-color,color,box-shadow] duration-200",
              active
                ? "border-transparent bg-[image:var(--btn-bg)] text-[color:var(--btn-ink)] shadow-[var(--btn-shadow)]"
                : "glass text-ink-muted hover:border-accent/50 hover:text-ink",
            )}
          >
            {option}
          </button>
        );
      })}
    </div>
  );
}
