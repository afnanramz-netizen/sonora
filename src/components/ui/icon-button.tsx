import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

type IconButtonSize = "sm" | "md" | "lg";
type IconButtonTone = "ghost" | "glass" | "primary" | "danger";

const sizes: Record<IconButtonSize, string> = {
  sm: "size-9",
  md: "size-11",
  lg: "size-14",
};

const tones: Record<IconButtonTone, string> = {
  ghost: "text-ink-muted hover:bg-ink/10 hover:text-ink",
  glass:
    "glass text-ink hover:border-accent/60 hover:bg-surface-raised/60",
  primary:
    "bg-[image:var(--btn-bg)] text-[color:var(--btn-ink)] shadow-[var(--btn-shadow)] hover:bg-[image:var(--btn-bg-hover)]",
  danger: "border border-danger/45 bg-danger/10 text-danger hover:bg-danger/20",
};

/**
 * A round icon-only button. `label` is required: it becomes the accessible
 * name, because an icon alone tells a screen reader nothing.
 */
export function IconButton({
  label,
  children,
  size = "md",
  tone = "ghost",
  className,
  type = "button",
  ...rest
}: {
  label: string;
  children: ReactNode;
  size?: IconButtonSize;
  tone?: IconButtonTone;
  className?: string;
} & Omit<ComponentProps<"button">, "aria-label" | "children" | "className">) {
  return (
    <button
      {...rest}
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full transition-[background-color,color,border-color,transform] duration-200 disabled:pointer-events-none disabled:opacity-50 active:scale-95",
        sizes[size],
        tones[tone],
        className,
      )}
    >
      {children}
    </button>
  );
}
