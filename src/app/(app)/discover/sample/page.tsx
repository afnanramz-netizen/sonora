import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { DiscoverQuery } from "@/features/discover/components/discover-query";

export const metadata: Metadata = { title: "Discover: sample content" };

/**
 * The original Phase 2 Discover page, kept as it was. Everything on it is
 * invented demo content (labelled as such); real music search is on /discover.
 */
export default function DiscoverSamplePage() {
  return (
    <div className="space-y-6">
      <Link href="/discover" className="inline-flex items-center gap-2 text-sm font-semibold text-accent-text hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden="true" /> Back to music search
      </Link>
      <Suspense>
        <DiscoverQuery />
      </Suspense>
    </div>
  );
}
