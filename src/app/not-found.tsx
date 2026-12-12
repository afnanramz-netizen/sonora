import { Compass } from "lucide-react";
import Link from "next/link";

import { Container } from "@/components/layout/container";

export default function NotFound() {
  return (
    <main>
      <Container className="flex min-h-dvh flex-col items-start justify-center py-16">
        <Compass className="size-8 text-accent" aria-hidden="true" />
        <p className="mt-6 font-mono text-sm text-ink-faint">404</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">
          Page not found
        </h1>
        <p className="mt-3 max-w-md text-ink-muted">
          That page does not exist, or it has moved.
        </p>
        <Link
          href="/"
          className="mt-8 rounded-control border border-border-strong px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-surface-raised"
        >
          Back to the start
        </Link>
      </Container>
    </main>
  );
}
