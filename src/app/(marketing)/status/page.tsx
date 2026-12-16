import { AudioLines } from "lucide-react";
import type { Metadata } from "next";

import { Container } from "@/components/layout/container";
import { FadeIn } from "@/components/shared/fade-in";
import { PendingList, ReadyList } from "@/components/shared/status-list";
import { Badge } from "@/components/ui/badge";
import { pendingEntries, readyEntries } from "@/config/foundation-status";
import { siteConfig } from "@/config/site";
import { publicPage } from "@/lib/seo/metadata";

export const metadata: Metadata = publicPage({ title: "Build status", path: "/status", description: "What works in SONORA today, what is limited, and what does not exist yet." });

/**
 * The public status page: what works today and what does not, in plain words.
 * Its content lives in src/config/foundation-status.ts and says nothing about
 * how the site is configured.
 */
export default function FoundationStatusPage() {
  return (
    <div>
      <Container className="py-16 sm:py-24">
        <FadeIn>
          <header>
            <p className="flex items-center gap-2 text-sm font-semibold tracking-[0.3em] text-accent-text">
              <AudioLines className="size-5" aria-hidden="true" />
              {siteConfig.name}
            </p>
            <h1 className="font-display mt-6 max-w-2xl text-5xl leading-tight text-balance text-ink sm:text-6xl">
              {siteConfig.tagline}
            </h1>
            <div className="mt-6">
              <Badge tone="accent">Status</Badge>
            </div>
            <p className="mt-6 max-w-2xl text-base leading-7 text-ink-muted">
              This is what works in SONORA today and what does not yet. Nothing
              here is a promise of speed or capacity: SONORA has not been load
              tested.
            </p>
          </header>
        </FadeIn>

        <section aria-labelledby="ready-heading" className="mt-16">
          <h2 id="ready-heading" className="text-lg font-semibold">
            Working today
          </h2>
          <div className="mt-4">
            <ReadyList entries={readyEntries} />
          </div>
        </section>

        <section aria-labelledby="pending-heading" className="mt-16">
          <h2 id="pending-heading" className="text-lg font-semibold">
            Not available, or limited
          </h2>
          <div className="mt-4">
            <PendingList entries={pendingEntries} />
          </div>
        </section>
      </Container>
    </div>
  );
}
