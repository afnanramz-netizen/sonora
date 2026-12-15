"use client";

import { useEffect } from "react";

import { reportError } from "@/lib/observability/report";

import "./globals.css";

/**
 * Last-resort fallback for errors in the root layout itself. It replaces the
 * whole document, so it has to provide its own <html> and <body>.
 */
export default function GlobalError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    reportError(error, "route.global");
  }, [error]);

  return (
    <html lang="en">
      <body className="flex min-h-dvh flex-col items-start justify-center bg-canvas px-8 font-sans text-ink antialiased">
        <h1 className="text-3xl font-semibold tracking-tight">
          SONORA hit a problem
        </h1>
        <p className="mt-3 max-w-md text-ink-muted">
          Something went wrong while loading the page. You can try again.
        </p>
        <button
          type="button"
          onClick={() => retry()}
          className="mt-8 rounded-control bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-strong"
        >
          Try again
        </button>
      </body>
    </html>
  );
}
