"use client";

import { useEffect, useState } from "react";

import type { ProviderSearchPage } from "@/lib/music/search/types";

import { ProviderNotice } from "./provider-notice";
import { ResultRow, ResultRowSkeleton } from "./result-row";

type Loaded =
  | { state: "loading" }
  | { state: "done"; page: ProviderSearchPage; regionCode: string | null }
  | { state: "failed" };

/**
 * YouTube's own "most popular" chart for the Music category, loaded from
 * SONORA's server (official Data API). This is real data for one country, not
 * a SONORA ranking, and the heading says so.
 */
export function PopularMusic({ onOpen }: { onOpen: () => void }) {
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/v1/music/youtube/popular", { signal: controller.signal, cache: "no-store" })
      .then((response) => response.json())
      .then((body: { ok: boolean; data?: { page: ProviderSearchPage; regionCode: string | null } }) => {
        if (body.ok && body.data) setLoaded({ state: "done", page: body.data.page, regionCode: body.data.regionCode });
        else setLoaded({ state: "failed" });
      })
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === "AbortError")) setLoaded({ state: "failed" });
      });
    return () => controller.abort();
  }, [attempt]);

  const retry = () => {
    setLoaded({ state: "loading" });
    setAttempt((value) => value + 1);
  };

  const region = loaded.state === "done" && loaded.regionCode ? ` (${loaded.regionCode})` : "";
  return (
    <section aria-labelledby="popular-heading" className="space-y-3">
      <div>
        <h2 id="popular-heading" className="text-lg font-bold tracking-tight text-ink sm:text-xl">
          Most popular music on YouTube{region}
        </h2>
        <p className="mt-1 text-sm text-ink-muted">
          YouTube&apos;s own chart for the Music category, read through its official API. It is YouTube&apos;s ranking, not SONORA&apos;s.
        </p>
      </div>

      {loaded.state === "loading" ? (
        <ul aria-busy="true" aria-label="Loading YouTube chart" className="space-y-2.5">
          <ResultRowSkeleton />
          <ResultRowSkeleton />
          <ResultRowSkeleton />
        </ul>
      ) : loaded.state === "failed" ? (
        <ProviderNotice status="failed" message="SONORA could not load YouTube's chart. Check your connection and try again." onRetry={retry} />
      ) : loaded.page.status !== "ok" ? (
        <ProviderNotice
          status={loaded.page.status}
          message={loaded.page.message ?? "The chart is not available right now."}
          onRetry={loaded.page.status === "unavailable" ? retry : undefined}
        />
      ) : loaded.page.items.length === 0 ? (
        <p role="status" className="glass rounded-card p-4 text-sm text-ink-muted">
          YouTube returned no chart for this country right now.
        </p>
      ) : (
        <ul className="space-y-2.5">
          {loaded.page.items.map((result) => (
            <ResultRow key={result.providerId} result={result} onOpen={onOpen} />
          ))}
        </ul>
      )}
    </section>
  );
}
