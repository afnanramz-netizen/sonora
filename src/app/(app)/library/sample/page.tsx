import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { LibraryView } from "@/features/library/components/library-view";

export const metadata: Metadata = { title: "Library: sample content" };

/**
 * The original Phase 2 Library page, kept as it was. Everything on it is
 * invented demo content; your real library is on /library.
 */
export default function LibrarySamplePage() {
  return (
    <div className="space-y-6">
      <Link href="/library" className="inline-flex items-center gap-2 text-sm font-semibold text-accent-text hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden="true" /> Back to your library
      </Link>
      <LibraryView />
    </div>
  );
}
