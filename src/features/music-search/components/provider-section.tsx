"use client";

import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { SOURCE_LABEL, TYPE_LABEL, type SearchSource, type SearchType } from "@/lib/music/search/types";

import type { Section } from "../search-state";

import { ProviderNotice } from "./provider-notice";
import { ResultRow, ResultRowSkeleton } from "./result-row";

/**
 * One source's results. In the "All" view it shows a short preview with a link
 * to the full list; in a single-source view it shows everything loaded so far
 * with "Load more".
 */
export function ProviderSection({
  source,
  type,
  query,
  section,
  previewCount,
  connectHref,
  onSeeAll,
  onLoadMore,
  onRetry,
  onOpen,
}: {
  source: SearchSource;
  type: SearchType;
  query: string;
  section: Section;
  /** Show only this many results (the "All" view). Omit to show every one loaded. */
  previewCount?: number;
  connectHref: string;
  onSeeAll?: () => void;
  onLoadMore?: () => void;
  onRetry: () => void;
  onOpen: () => void;
}) {
  const label = SOURCE_LABEL[source];
  const headingId = `results-${source}`;
  const page = section.page;
  const items = previewCount ? section.items.slice(0, previewCount) : section.items;
  const hiddenCount = section.items.length - items.length;
  const loading = section.phase !== "ready";

  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <h2 id={headingId} className="text-lg font-bold tracking-tight text-ink">
        {label}
      </h2>

      {loading ? (
        <ul aria-busy="true" aria-label={`Loading ${label} results`} className="space-y-2.5">
          <ResultRowSkeleton />
          <ResultRowSkeleton />
          <ResultRowSkeleton />
        </ul>
      ) : section.failure && section.items.length === 0 ? (
        <ProviderNotice status="failed" message={section.failure} onRetry={onRetry} />
      ) : page && page.status !== "ok" ? (
        <ProviderNotice
          status={page.status}
          message={page.message ?? "No results."}
          connectHref={connectHref}
          onRetry={page.status === "rate_limited" || page.status === "unavailable" ? onRetry : undefined}
        />
      ) : items.length === 0 ? (
        <p role="status" className="glass rounded-card p-4 text-sm text-ink-muted">
          {label} has no {TYPE_LABEL[type].toLowerCase()} matching &ldquo;{query}&rdquo;.
        </p>
      ) : (
        <>
          <ul className="space-y-2.5">
            {items.map((result) => (
              <ResultRow key={`${result.kind}:${result.providerId}`} result={result} onOpen={onOpen} />
            ))}
          </ul>

          {previewCount && (hiddenCount > 0 || section.nextCursor) && onSeeAll ? (
            <Button variant="ghost" size="sm" onClick={onSeeAll}>
              See all {label} results
            </Button>
          ) : null}

          {!previewCount && section.failure ? (
            <ProviderNotice status="failed" message={section.failure} onRetry={onRetry} />
          ) : null}

          {!previewCount && section.nextCursor && onLoadMore ? (
            <Button variant="secondary" size="md" onClick={onLoadMore} disabled={section.loadingMore}>
              {section.loadingMore ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Loading
                </>
              ) : (
                "Load more"
              )}
            </Button>
          ) : null}
        </>
      )}
    </section>
  );
}
