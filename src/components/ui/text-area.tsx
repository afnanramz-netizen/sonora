import { useId, type ComponentProps } from "react";

import { cn } from "@/lib/utils/cn";

/** A labelled multi-line field in the glass style, with an optional character counter. */
export function TextArea({
  label,
  error,
  hint,
  counter,
  className,
  id,
  ...rest
}: {
  label: string;
  error?: string;
  hint?: string;
  /** Shows "used / limit" under the field. */
  counter?: { used: number; limit: number };
  className?: string;
  id?: string;
} & Omit<ComponentProps<"textarea">, "className" | "id">) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const messageId = `${fieldId}-message`;
  const hasMessage = Boolean(error ?? hint);

  return (
    <div className={className}>
      <label htmlFor={fieldId} className="mb-2 block text-sm font-semibold text-ink">
        {label}
      </label>
      <textarea
        {...rest}
        id={fieldId}
        aria-invalid={error ? true : undefined}
        aria-describedby={hasMessage ? messageId : undefined}
        className={cn(
          "glass field-edge block min-h-24 w-full resize-y rounded-control px-4 py-3 text-[15px] leading-6 text-ink outline-none transition-[border-color,box-shadow] duration-200 placeholder:text-ink-faint",
          "focus:border-accent focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_25%,transparent)]",
          error && "border-danger/70",
        )}
      />
      <div className="mt-2 flex items-start justify-between gap-3">
        {hasMessage ? (
          <p id={messageId} role={error ? "alert" : undefined} className={cn("text-sm", error ? "text-danger" : "text-ink-muted")}>
            {error ?? hint}
          </p>
        ) : (
          <span />
        )}
        {counter ? (
          <span className={cn("shrink-0 text-xs tabular-nums", counter.used > counter.limit ? "text-danger" : "text-ink-faint")}>
            {counter.used} / {counter.limit}
          </span>
        ) : null}
      </div>
    </div>
  );
}
