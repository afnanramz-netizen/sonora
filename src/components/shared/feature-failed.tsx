"use client";

import { TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

/** The small, calm card shown in place of a feature that broke (see FeatureErrorBoundary). */
export function FeatureFailed({
  title,
  hint,
  onRetry,
  retryLabel = "Try again",
  className,
}: {
  title: string;
  hint?: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}) {
  return (
    <div role="alert" className={cn("glass flex flex-wrap items-center gap-3 rounded-card px-4 py-3 text-sm", className)}>
      <TriangleAlert className="size-4 shrink-0 text-warning" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-ink">{title}</p>
        {hint ? <p className="text-ink-muted">{hint}</p> : null}
      </div>
      {onRetry ? (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          {retryLabel}
        </Button>
      ) : null}
    </div>
  );
}
