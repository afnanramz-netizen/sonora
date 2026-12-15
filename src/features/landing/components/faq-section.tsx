import { ChevronDown } from "lucide-react";

import { Container } from "@/components/layout/container";
import { Reveal } from "@/components/shared/reveal";

import { buildFaq } from "../faq";

/**
 * Questions people ask, in native <details> elements: they open and close with the keyboard and with a screen reader without
 * any script, and they work with JavaScript off. The answers are in src/features/landing/faq.tsx.
 */
export function FaqSection() {
  const items = buildFaq();
  return (
    <section id="faq" aria-labelledby="faq-heading" className="mt-20 scroll-mt-24 sm:mt-28">
      <Container size="wide">
        <Reveal className="mx-auto max-w-2xl text-center">
          <h2 id="faq-heading" className="font-display text-4xl text-ink sm:text-5xl">
            Questions, answered plainly
          </h2>
          <p className="mt-4 text-lg leading-8 text-ink-muted">What SONORA is, what it is not, and what is still being worked on.</p>
        </Reveal>
        <Reveal delay={0.1} className="mx-auto mt-10 max-w-3xl space-y-3">
          {items.map((item) => (
            <details key={item.id} className="glass group rounded-card open:glass-strong">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 rounded-card px-5 py-4 text-left text-base font-semibold text-ink marker:hidden [&::-webkit-details-marker]:hidden">
                <span>{item.question}</span>
                <ChevronDown className="size-5 shrink-0 text-accent-text transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
              </summary>
              <div className="space-y-3 px-5 pb-5 text-[15px] leading-7 text-ink-muted">{item.answer}</div>
            </details>
          ))}
        </Reveal>
      </Container>
    </section>
  );
}
