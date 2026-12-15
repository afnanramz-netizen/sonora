import { Check, Clock } from "lucide-react";
import Link from "next/link";

import { Container } from "@/components/layout/container";
import { Reveal } from "@/components/shared/reveal";
import { pendingEntries, readyEntries } from "@/config/foundation-status";

/**
 * "What to expect today": the same list as the Build status page (src/config/foundation-status.ts), so the landing page can
 * never say more than the status page does. It replaces the old "featured rooms", which were made-up rooms.
 */
export function EarlyAccess() {
  return (
    <section id="today" aria-labelledby="today-heading" className="mt-20 scroll-mt-24 sm:mt-28">
      <Container size="wide">
        <Reveal className="mx-auto max-w-2xl text-center">
          <h2 id="today-heading" className="font-display text-4xl text-ink sm:text-5xl">
            What to expect today
          </h2>
          <p className="mt-4 text-lg leading-8 text-ink-muted">
            SONORA is in early access. Here is what works, and what does not yet, without the marketing.
          </p>
        </Reveal>

        <div className="mt-12 grid gap-5 lg:grid-cols-2">
          <Reveal>
            <div className="glass-strong h-full rounded-panel p-6 sm:p-8">
              <h3 className="flex items-center gap-2 text-lg font-bold text-ink">
                <Check className="size-5 text-success" aria-hidden="true" /> Working
              </h3>
              <ul className="mt-5 space-y-4">
                {readyEntries.map((entry) => (
                  <li key={entry.id}>
                    <p className="text-[15px] font-semibold text-ink">{entry.title}</p>
                    <p className="mt-1 text-sm leading-6 text-ink-muted">{entry.description}</p>
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>
          <Reveal delay={0.1}>
            <div className="glass-strong h-full rounded-panel p-6 sm:p-8">
              <h3 className="flex items-center gap-2 text-lg font-bold text-ink">
                <Clock className="size-5 text-accent-text" aria-hidden="true" /> Limited or not yet
              </h3>
              <ul className="mt-5 space-y-4">
                {pendingEntries.map((entry) => (
                  <li key={entry.id}>
                    <p className="text-[15px] font-semibold text-ink">{entry.title}</p>
                    <p className="mt-1 text-sm leading-6 text-ink-muted">{entry.description}</p>
                  </li>
                ))}
              </ul>
              <p className="mt-6 text-sm text-ink-muted">
                The full list is on the{" "}
                <Link href="/status" className="font-semibold text-accent-text underline underline-offset-2">
                  Build status
                </Link>{" "}
                page.
              </p>
            </div>
          </Reveal>
        </div>
      </Container>
    </section>
  );
}
