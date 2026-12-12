"use client";

import { TriangleAlert } from "lucide-react";
import { useEffect } from "react";

import { Container } from "@/components/layout/container";

/**
 * Shown when something unexpected breaks while a page renders. In this
 * version of Next.js the recovery function is called `retry`.
 * Production errors from the server carry only a generic message and a
 * `digest` that matches the server log, so nothing sensitive reaches the page.
 */
export default function RouteError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    // Replace with an error-reporting service when monitoring is added (Phase 12).
    console.error(error);
  }, [error]);

  const digest =
    error instanceof Error
      ? (error as Error & { digest?: string }).digest
      : undefined;

  return (
    <main>
      <Container className="flex min-h-dvh flex-col items-start justify-center py-16">
        <TriangleAlert className="size-8 text-warning" aria-hidden="true" />
        <h1 className="mt-6 text-3xl font-semibold tracking-tight">
          Something went wrong
        </h1>
        <p className="mt-3 max-w-md text-ink-muted">
          An unexpected error stopped this page from loading. You can try again.
        </p>
        {digest ? (
          <p className="mt-3 font-mono text-xs text-ink-faint">
            Reference: {digest}
          </p>
        ) : null}
        <button
          type="button"
          onClick={() => retry()}
          className="mt-8 rounded-control bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-strong"
        >
          Try again
        </button>
      </Container>
    </main>
  );
}
