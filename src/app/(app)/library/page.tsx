import type { Metadata } from "next";
import { Suspense } from "react";

import { PageSkeleton } from "@/components/ui/skeleton";
import { LibraryHome } from "@/features/library/components/library-home";
import { parseLibraryTab } from "@/features/library/tabs";

export const metadata: Metadata = { title: "Library" };

type LibraryPageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default function LibraryPage({ searchParams }: LibraryPageProps) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <LibraryLoader searchParams={searchParams} />
    </Suspense>
  );
}

/** `/library?tab=playlists` opens that tab (used by the links back from a playlist). */
async function LibraryLoader({ searchParams }: LibraryPageProps) {
  const query = await searchParams;
  const raw = Array.isArray(query.tab) ? query.tab[0] : query.tab;
  return <LibraryHome initialTab={parseLibraryTab(raw)} />;
}
