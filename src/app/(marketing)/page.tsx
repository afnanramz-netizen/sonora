import { AudioLines } from "lucide-react";

import { Container } from "@/components/layout/container";
import { FadeIn } from "@/components/shared/fade-in";
import { PendingList, ReadyList } from "@/components/shared/status-list";
import { Badge } from "@/components/ui/badge";
import { pendingEntries, readyEntries } from "@/config/foundation-status";
import { siteConfig } from "@/config/site";

/**
 * Phase 1 status page. It only confirms the foundation exists. The real
 * landing page replaces it in Phase 2; it has no buttons because there is
 * nothing to sign in to or start yet.
 */
export default function FoundationStatusPage() {
  return (
    <main>
      <Container className="py-16 sm:py-24">
        <FadeIn>
          <header>
            <p className="flex items-center gap-2 text-sm font-semibold tracking-[0.3em] text-accent">
              <AudioLines className="size-5" aria-hidden="true" />
              {siteConfig.name}
            </p>
            <h1 className="mt-6 max-w-2xl text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
              {siteConfig.tagline}
            </h1>
            <div className="mt-6">
              <Badge tone="accent">Phase 1 · Foundation initialized</Badge>
            </div>
            <p className="mt-6 max-w-2xl text-base leading-7 text-ink-muted">
              This page only confirms that the technical foundation of SONORA is
              in place. It is not the product: there are no accounts, rooms,
              voice or music yet, and nothing on this page is interactive.
            </p>
          </header>
        </FadeIn>

        <section aria-labelledby="ready-heading" className="mt-16">
          <h2 id="ready-heading" className="text-lg font-semibold">
            Ready in this phase
          </h2>
          <div className="mt-4">
            <ReadyList entries={readyEntries} />
          </div>
        </section>

        <section aria-labelledby="pending-heading" className="mt-16">
          <h2 id="pending-heading" className="text-lg font-semibold">
            Not built yet
          </h2>
          <div className="mt-4">
            <PendingList entries={pendingEntries} />
          </div>
        </section>
      </Container>
    </main>
  );
}
