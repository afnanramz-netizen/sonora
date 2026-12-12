"use client";

import { useId, type ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

/**
 * An on/off switch with a visible label and optional description. Built on a
 * real button with role="switch", so it works with a keyboard (Space/Enter)
 * and is announced as "on" or "off" by screen readers.
 */
export function Switch({
  checked,
  onCheckedChange,
  label,
  description,
  disabled,
  className,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  className?: string;
}) {
  const labelId = useId();
  const descriptionId = useId();

  return (
    <div className={cn("flex items-center justify-between gap-4", className)}>
      <div className="min-w-0">
        <p id={labelId} className="text-sm font-semibold text-ink">
          {label}
        </p>
        {description ? (
          <p id={descriptionId} className="mt-0.5 text-sm leading-5 text-ink-muted">
            {description}
          </p>
        ) : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        aria-describedby={description ? descriptionId : undefined}
        disabled={disabled}
        onClick={() => onCheckedChange(!checked)}
        className={cn(
          "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors duration-200 disabled:opacity-50",
          checked
            ? "border-accent/60 bg-[image:var(--btn-bg)]"
            : "border-border-strong bg-ink/10",
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            "inline-block size-5 rounded-full bg-white shadow-[0_2px_6px_rgb(0_0_0/0.35)] transition-transform duration-200",
            checked ? "translate-x-[1.5rem]" : "translate-x-[0.2rem]",
          )}
        />
      </button>
    </div>
  );
}
