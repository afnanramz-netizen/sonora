import type { ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

export type BadgeTone = "ready" | "pending" | "accent";

const toneClasses: Record<BadgeTone, string> = {
  ready: "border-success/30 bg-success/10 text-success",
  pending: "border-border-strong bg-surface-raised text-ink-muted",
  accent: "border-accent/30 bg-accent/10 text-accent",
};

export function Badge({
  tone,
  children,
  className,
}: {
  tone: BadgeTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium",
        toneClasses[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
