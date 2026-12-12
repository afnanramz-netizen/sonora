import type { ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

/** Shown when a list has nothing to show (no search results, nothing saved). */
export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "glass flex flex-col items-center rounded-card px-6 py-12 text-center",
        className,
      )}
    >
      <span
        className="flex size-14 items-center justify-center rounded-full border border-border-strong bg-ink/5 text-accent-text"
        aria-hidden="true"
      >
        {icon}
      </span>
      <h3 className="mt-5 font-display text-2xl text-ink">{title}</h3>
      {description ? (
        <p className="mt-2 max-w-sm text-sm leading-6 text-ink-muted">{description}</p>
      ) : null}
      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}
