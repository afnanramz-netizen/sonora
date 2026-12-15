import { ArrowRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

/** A section title with an optional "See all" link on the right. */
export function SectionHeading({
  title,
  id,
  href,
  linkLabel = "See all",
  action,
  className,
}: {
  title: string;
  /** Put the same id on the section's aria-labelledby. */
  id?: string;
  href?: string;
  linkLabel?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-end justify-between gap-4", className)}>
      <h2 id={id} className="text-lg font-bold tracking-tight text-ink sm:text-xl">
        {title}
      </h2>
      {action}
      {href ? (
        <Link
          href={href}
          className="group inline-flex min-h-6 shrink-0 items-center gap-1 text-sm font-semibold text-accent-text transition-colors hover:text-ink"
        >
          {linkLabel}
          <ArrowRight
            className="size-4 transition-transform group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </Link>
      ) : null}
    </div>
  );
}
