import type { ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

/** Shown when a list has nothing to show (no search results, nothing saved). */
export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
  headingLevel = 2,
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
  /** The heading level of the title. 2 under a page title; use 3 when it sits under a section heading. */
  headingLevel?: 2 | 3;
}) {
  const Heading = headingLevel === 3 ? "h3" : "h2";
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
      <Heading className="mt-5 font-display text-2xl text-ink">{title}</Heading>
      {description ? (
        <p className="mt-2 max-w-sm text-sm leading-6 text-ink-muted">{description}</p>
      ) : null}
      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}
