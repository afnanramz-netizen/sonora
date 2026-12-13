import type { Metadata } from "next";
import { Suspense } from "react";

import { DiscoverQuery } from "@/features/music-search/components/discover-query";

export const metadata: Metadata = { title: "Discover" };

export default function DiscoverPage() {
  // The search starts from ?q= / ?type= / ?source=, which are read in the browser,
  // so that part is wrapped in Suspense (a Next.js requirement for useSearchParams).
  return (
    <Suspense>
      <DiscoverQuery />
    </Suspense>
  );
}
