import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";

import { cn } from "@/lib/utils/cn";

import { formatNumber } from "../../overview/format";
import { userFiltersQuery, type UserFilters } from "../filters";

/** Page links built from the filters, so the address of a page is its whole state. The page size is chosen in the filter bar. */
export function UserPagination({ filters, total, basePath }: { filters: UserFilters; total: number; basePath: string }) {
  const pages = Math.max(1, Math.ceil(total / filters.size));
  const page = Math.min(filters.page, pages);
  const from = total === 0 ? 0 : (page - 1) * filters.size + 1;
  const to = Math.min(total, page * filters.size);
  const href = (p: number) => {
    const query = userFiltersQuery(filters, { page: p });
    return query ? `${basePath}?${query}` : basePath;
  };
  const step = "cr-btn";
  return (
    <nav aria-label="Pages of members" className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--cr-muted)]">
      <p className="cr-num" role="status">
        {total === 0 ? "No members" : `${formatNumber(from)}–${formatNumber(to)} of ${formatNumber(total)}`}
      </p>
      <div className="flex items-center gap-2">
        <span className="cr-num">
          Page {page} of {pages}
        </span>
        {page > 1 ? (
          <Link href={href(page - 1)} rel="prev" className={step} data-tone="secondary" data-size="sm" aria-label="Previous page">
            <ChevronLeft className="size-4" aria-hidden="true" />
          </Link>
        ) : (
          <span className={cn(step, "pointer-events-none opacity-40")} data-tone="secondary" data-size="sm" aria-hidden="true">
            <ChevronLeft className="size-4" />
          </span>
        )}
        {page < pages ? (
          <Link href={href(page + 1)} rel="next" className={step} data-tone="secondary" data-size="sm" aria-label="Next page">
            <ChevronRight className="size-4" aria-hidden="true" />
          </Link>
        ) : (
          <span className={cn(step, "pointer-events-none opacity-40")} data-tone="secondary" data-size="sm" aria-hidden="true">
            <ChevronRight className="size-4" />
          </span>
        )}
      </div>
    </nav>
  );
}
