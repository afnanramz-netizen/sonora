"use client";

import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";

import { Logo } from "@/components/brand/logo";
import { Button, buttonClasses } from "@/components/ui/button";
import { reportError } from "@/lib/observability/report";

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
    // One redacted report to the server log (and to a monitoring service, if one is attached on purpose).
    reportError(error, "route.root");
  }, [error]);

  const digest =
    error instanceof Error
      ? (error as Error & { digest?: string }).digest
      : undefined;

  return (
    <main id="main" className="clip-x flex min-h-dvh flex-col items-center justify-center px-6 py-16 text-center">
      <Logo />
      <span
        className="glass mt-12 flex size-16 items-center justify-center rounded-full text-warning"
        aria-hidden="true"
      >
        <TriangleAlert className="size-7" />
      </span>
      <h1 className="font-display mt-6 text-5xl leading-tight text-ink sm:text-6xl">Something went wrong</h1>
      <p className="mt-4 max-w-md text-base leading-7 text-ink-muted">
        An unexpected error stopped this page from loading. You can try again.
      </p>
      {digest ? <p className="mt-3 font-mono text-xs text-ink-faint">Reference: {digest}</p> : null}
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Button size="lg" onClick={() => retry()}>
          Try again
        </Button>
        <Link href="/" className={buttonClasses({ variant: "secondary", size: "lg" })}>
          Back to the start
        </Link>
      </div>
    </main>
  );
}
