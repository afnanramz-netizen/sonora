"use client";

import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";

import { Button, buttonClasses } from "@/components/ui/button";
import { reportError } from "@/lib/observability/report";

/**
 * Shown when a page INSIDE the signed-in area breaks while it renders. Unlike the app-wide error
 * page, this one keeps the sidebar, the top bar, the music player and any room or voice call that
 * is running in the shell: only the page itself is replaced.
 */
export default function AppRouteError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    reportError(error, "route.app");
  }, [error]);

  const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;

  return (
    <div role="alert" className="glass mx-auto mt-10 flex max-w-xl flex-col items-center rounded-card px-6 py-10 text-center">
      <span className="flex size-14 items-center justify-center rounded-full text-warning" aria-hidden="true">
        <TriangleAlert className="size-7" />
      </span>
      <h1 className="font-display mt-4 text-3xl leading-tight text-ink">This page hit a problem</h1>
      <p className="mt-3 max-w-md text-base leading-7 text-ink-muted">
        Something unexpected stopped it from loading. The rest of SONORA, including your music and any room you are in, carries on.
      </p>
      {digest ? <p className="mt-3 font-mono text-xs text-ink-faint">Reference: {digest}</p> : null}
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Button onClick={() => retry()}>Try again</Button>
        <Link href="/dashboard" className={buttonClasses({ variant: "secondary" })}>
          Back to Home
        </Link>
      </div>
    </div>
  );
}
