import type { ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

/**
 * Title block at the top of every signed-in page: a serif headline, a short
 * line of context and, on the right, the page's main actions.
 */
export function PageHeader({
  title,
  description,
  actions,
  className,
  id = "page-title",
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between",
        className,
      )}
    >
      <div className="min-w-0">
        <h1 id={id} className="font-display text-[clamp(2.25rem,4.2vw,3.5rem)] leading-[1.05] text-ink">
          {title}
        </h1>
        {description ? (
          <p className="mt-3 max-w-xl text-base leading-7 text-ink-muted">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-3">{actions}</div> : null}
    </div>
  );
}
