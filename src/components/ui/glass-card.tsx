import type { ComponentProps, ElementType, ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

type GlassCardProps<T extends ElementType> = {
  as?: T;
  children: ReactNode;
  /** Adds the standard inner spacing. */
  padded?: boolean;
  /** Lifts and shines on hover. Use for cards that lead somewhere. */
  interactive?: boolean;
  /** A denser, more opaque panel for content-heavy areas. */
  strong?: boolean;
  className?: string;
} & Omit<ComponentProps<T>, "as" | "children" | "className">;

/** The frosted-glass panel that most of the interface is built from. */
export function GlassCard<T extends ElementType = "div">({
  as,
  children,
  padded = false,
  interactive = false,
  strong = false,
  className,
  ...rest
}: GlassCardProps<T>) {
  const Component: ElementType = as ?? "div";
  return (
    <Component
      {...rest}
      className={cn(
        strong ? "glass-strong" : "glass",
        "rounded-card",
        padded && "p-5 sm:p-6",
        interactive &&
          "sheen transition-[transform,border-color,box-shadow] duration-300 hover:-translate-y-1 hover:border-accent/50",
        className,
      )}
    >
      {children}
    </Component>
  );
}
