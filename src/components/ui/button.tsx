import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "sheen bg-[image:var(--btn-bg)] text-[color:var(--btn-ink)] shadow-[var(--btn-shadow)] hover:bg-[image:var(--btn-bg-hover)] hover:-translate-y-px",
  secondary:
    "glass text-ink hover:border-accent/60 hover:bg-surface-raised/60 hover:-translate-y-px",
  ghost: "text-ink-muted hover:bg-ink/8 hover:text-ink",
  danger:
    "border border-danger/45 bg-danger/10 text-danger hover:bg-danger/20 hover:-translate-y-px",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "h-10 gap-1.5 px-4 text-[13px]",
  md: "h-11 gap-2 px-6 text-sm",
  lg: "h-[3.25rem] gap-2.5 px-8 text-[15px]",
};

interface StyleOptions {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
}

/** Class names of a button, for places that need the look without the component. */
export function buttonClasses({
  variant = "primary",
  size = "md",
  fullWidth,
  className,
}: StyleOptions = {}): string {
  return cn(
    "inline-flex shrink-0 items-center justify-center rounded-full font-semibold whitespace-nowrap",
    "transition-[transform,background-color,border-color,color,box-shadow] duration-200",
    "disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
    variantClasses[variant],
    sizeClasses[size],
    fullWidth && "w-full",
    className,
  );
}

type ButtonOnlyProps = StyleOptions & {
  children: ReactNode;
  href?: undefined;
} & Omit<ComponentProps<"button">, "className" | "children">;

type LinkOnlyProps = StyleOptions & {
  children: ReactNode;
  href: string;
} & Omit<ComponentProps<typeof Link>, "className" | "children" | "href">;

/**
 * The one button of the product. Give it an `href` and it renders a link with
 * the same look, so navigation is always a real link (keyboard, middle-click,
 * screen readers) and actions are always real buttons.
 */
export function Button(props: ButtonOnlyProps | LinkOnlyProps) {
  if (props.href !== undefined) {
    const { variant, size, fullWidth, className, children, ...rest } = props;
    return (
      <Link {...rest} className={buttonClasses({ variant, size, fullWidth, className })}>
        {children}
      </Link>
    );
  }

  const { variant, size, fullWidth, className, children, type = "button", ...rest } = props;
  return (
    <button
      {...rest}
      type={type}
      className={buttonClasses({ variant, size, fullWidth, className })}
    >
      {children}
    </button>
  );
}
