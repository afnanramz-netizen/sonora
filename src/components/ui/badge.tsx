import type { ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

export type BadgeTone =
  | "ready"
  | "pending"
  | "accent"
  | "live"
  | "demo"
  | "neutral";

const toneClasses: Record<BadgeTone, string> = {
  ready: "border-success/35 bg-success/10 text-success",
  pending: "border-border-strong bg-surface-raised text-ink-muted",
  accent: "border-accent/35 bg-accent/10 text-accent-text",
  live: "border-danger/40 bg-danger/10 text-danger",
  demo: "border-dashed border-accent/50 bg-accent/8 text-accent-text",
  neutral: "border-border bg-ink/5 text-ink-muted",
};

/** Used when a badge sits on artwork, which is dark in both themes, so it keeps light colours. */
const mediaLiveClasses = "border-[#ff9aa6]/60 bg-black/55 text-[#ffc7cd] backdrop-blur";

export function Badge({
  tone,
  children,
  className,
  onMedia = false,
}: {
  tone: BadgeTone;
  children: ReactNode;
  className?: string;
  /** Set when the badge is drawn over cover artwork rather than a themed panel. */
  onMedia?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold",
        onMedia && tone === "live" ? mediaLiveClasses : toneClasses[tone],
        className,
      )}
    >
      {tone === "live" ? (
        <span
          className={cn("size-1.5 animate-pulse rounded-full", onMedia ? "bg-[#ff8f9c]" : "bg-danger")}
          aria-hidden="true"
        />
      ) : null}
      {children}
    </span>
  );
}
