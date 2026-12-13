import { AudioLines } from "lucide-react";

import { Container } from "@/components/layout/container";
import { FadeIn } from "@/components/shared/fade-in";
import { PendingList, ReadyList } from "@/components/shared/status-list";
import { Badge } from "@/components/ui/badge";
import { pendingEntries, readyEntries } from "@/config/foundation-status";
import { siteConfig } from "@/config/site";

export const metadata = { title: "Build status" };

/**
 * Build status page (the Phase 1 foundation page, kept at /status when the
 * real landing page took over `/` in Phase 2). It lists what is genuinely
 * built and what is not, and is the honest answer to "what works today?".
 */
export default function FoundationStatusPage() {
  return (
    <div>
      <Container className="py-16 sm:py-24">
        <FadeIn>
          <header>
            <p className="flex items-center gap-2 text-sm font-semibold tracking-[0.3em] text-accent">
              <AudioLines className="size-5" aria-hidden="true" />
              {siteConfig.name}
            </p>
            <h1 className="font-display mt-6 max-w-2xl text-5xl leading-tight text-balance text-ink sm:text-6xl">
              {siteConfig.tagline}
            </h1>
            <div className="mt-6">
              <Badge tone="accent">Build status · Phase 3 accounts and profiles</Badge>
            </div>
            <p className="mt-6 max-w-2xl text-base leading-7 text-ink-muted">
              The SONORA interface is built and accounts are real: you can sign
              up, confirm your email and keep a profile. Rooms, friends and
              music are still demo content, and there is no live voice, screen
              sharing or playback yet. This page lists what is real and what is
              still to come.
            </p>
          </header>
        </FadeIn>

        <section aria-labelledby="ready-heading" className="mt-16">
          <h2 id="ready-heading" className="text-lg font-semibold">
            Ready so far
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
    </div>
  );
}
