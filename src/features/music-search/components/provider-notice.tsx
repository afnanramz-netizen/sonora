"use client";

import { Info, RefreshCw } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import type { ProviderStatus } from "@/lib/music/search/types";

/**
 * Says, in plain words, why a source has no results (not connected, allowance
 * used up, coming soon...) and offers the one thing that can fix it.
 */
export function ProviderNotice({
  status,
  message,
  connectHref,
  onRetry,
}: {
  status: Exclude<ProviderStatus, "ok"> | "failed";
  message: string;
  /** Where "Connect Spotify" goes. Only used for Spotify. */
  connectHref?: string;
  onRetry?: () => void;
}) {
  const needsConnect = status === "not_connected" || status === "reconnect";
  const canRetry = status === "rate_limited" || status === "unavailable" || status === "failed";

  return (
    <div role="status" className="glass flex flex-col gap-3 rounded-card p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3">
        <Info className="mt-0.5 size-5 shrink-0 text-accent-text" aria-hidden="true" />
        <div className="space-y-1.5">
          {status === "coming_soon" ? <Badge tone="demo">Coming soon</Badge> : null}
          <p className="text-sm leading-6 text-ink-muted">{message}</p>
        </div>
      </div>
      {needsConnect && connectHref ? (
        <a href={connectHref} className={buttonClasses({ size: "sm" })}>
          {status === "reconnect" ? "Connect Spotify again" : "Connect Spotify"}
        </a>
      ) : null}
      {canRetry && onRetry ? (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          <RefreshCw className="size-4" aria-hidden="true" /> Try again
        </Button>
      ) : null}
    </div>
  );
}
