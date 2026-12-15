import { useId, type ComponentProps, type ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

/**
 * A labelled text input in the glass style. The label is always visible (not
 * just a placeholder), errors are tied to the input with aria-describedby and
 * announced, and the input is at least 44px tall for touch.
 */
export function TextField({
  label,
  error,
  hint,
  icon,
  trailing,
  className,
  id,
  ...rest
}: {
  label: string;
  error?: string;
  hint?: string;
  /** Decorative icon at the start of the field. */
  icon?: ReactNode;
  /** Control at the end of the field, e.g. a show-password button. */
  trailing?: ReactNode;
  className?: string;
  id?: string;
} & Omit<ComponentProps<"input">, "className" | "id">) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const messageId = `${inputId}-message`;
  const hasMessage = Boolean(error ?? hint);

  return (
    <div className={className}>
      <label htmlFor={inputId} className="mb-2 block text-sm font-semibold text-ink">
        {label}
      </label>
      <div
        className={cn(
          "glass field-edge flex h-12 items-center gap-3 rounded-control px-4 transition-[border-color,box-shadow] duration-200",
          "focus-within:border-accent focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_25%,transparent)]",
          error && "border-danger/70",
        )}
      >
        {icon ? (
          <span className="shrink-0 text-ink-faint" aria-hidden="true">
            {icon}
          </span>
        ) : null}
        <input
          {...rest}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={hasMessage ? messageId : undefined}
          className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-faint"
        />
        {trailing ? <span className="shrink-0">{trailing}</span> : null}
      </div>
      {hasMessage ? (
        <p
          id={messageId}
          role={error ? "alert" : undefined}
          className={cn("mt-2 text-sm", error ? "text-danger" : "text-ink-muted")}
        >
          {error ?? hint}
        </p>
      ) : null}
    </div>
  );
}
