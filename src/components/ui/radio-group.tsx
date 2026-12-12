"use client";

import { useId } from "react";

import { cn } from "@/lib/utils/cn";

export interface RadioOption<T extends string> {
  value: T;
  label: string;
  description?: string;
}

/**
 * A group of native radio inputs drawn as selectable rows. Using real radios
 * means arrow keys, grouping and screen-reader announcements work for free.
 */
export function RadioGroup<T extends string>({
  legend,
  options,
  value,
  onChange,
  className,
}: {
  legend: string;
  options: readonly RadioOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  const name = useId();

  return (
    <fieldset className={className}>
      <legend className="mb-3 text-sm font-semibold text-ink">{legend}</legend>
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <label key={option.value} className="group block cursor-pointer">
              <input
                type="radio"
                name={name}
                value={option.value}
                checked={selected}
                onChange={() => onChange(option.value)}
                className="peer sr-only"
              />
              <span
                className={cn(
                  "glass flex h-full items-start gap-3 rounded-control p-3.5 transition-[border-color,background-color] duration-200",
                  "peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent",
                  selected ? "border-accent bg-accent/10" : "group-hover:border-accent/50",
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 flex size-[18px] shrink-0 items-center justify-center rounded-full border-2",
                    selected ? "border-accent-text" : "border-border-strong",
                  )}
                  aria-hidden="true"
                >
                  {selected ? <span className="size-2 rounded-full bg-accent-text" /> : null}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-ink">{option.label}</span>
                  {option.description ? (
                    <span className="mt-0.5 block text-xs leading-5 text-ink-muted">{option.description}</span>
                  ) : null}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
