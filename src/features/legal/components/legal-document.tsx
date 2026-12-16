import { FileText } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { Container } from "@/components/layout/container";
import { Badge } from "@/components/ui/badge";
import { LEGAL_PAGES, legalFacts } from "@/config/legal";

/**
 * A legal page: a title, the "draft" banner (until the documents are reviewed), a short contents list,
 * and sections. The words come from src/features/legal/content/*; the facts they depend on come from
 * src/config/legal.ts, and a missing fact shows as a visible, marked placeholder, never as a guess.
 */
export function LegalDocument({
  title,
  intro,
  sections,
}: {
  title: string;
  intro: string;
  sections: readonly { id: string; title: string; body: ReactNode }[];
}) {
  return (
    <Container className="py-16 sm:py-24">
      <header className="max-w-3xl">
        <p className="flex items-center gap-2 text-sm font-semibold tracking-[0.3em] text-accent-text">
          <FileText className="size-5" aria-hidden="true" />
          SONORA
        </p>
        <h1 className="font-display mt-6 text-4xl leading-tight text-balance text-ink sm:text-5xl">{title}</h1>
        <p className="mt-4 text-sm text-ink-faint">Last changed {legalFacts.lastChanged}</p>
        {legalFacts.review === "draft" ? <DraftBanner /> : null}
        <p className="mt-6 text-base leading-7 text-ink-muted">{intro}</p>
      </header>

      <nav aria-label="On this page" className="glass mt-10 max-w-3xl rounded-control p-5">
        <h2 className="text-xs font-bold tracking-[0.2em] text-ink-faint uppercase">On this page</h2>
        <ol className="mt-3 grid gap-x-8 gap-y-1 text-sm sm:grid-cols-2">
          {sections.map((section, index) => (
            <li key={section.id}>
              <a href={`#${section.id}`} className="inline-block py-1 font-medium text-ink-muted transition-colors hover:text-ink">
                {index + 1}. {section.title}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <div className="mt-12 max-w-3xl space-y-12">
        {sections.map((section, index) => (
          <section key={section.id} id={section.id} aria-labelledby={`${section.id}-heading`} className="scroll-mt-24">
            <h2 id={`${section.id}-heading`} className="font-display text-2xl text-ink">
              {index + 1}. {section.title}
            </h2>
            <div className="legal-prose mt-4 space-y-4 text-base leading-7 text-ink-muted">{section.body}</div>
          </section>
        ))}
      </div>

      <aside aria-label="Other legal pages" className="mt-16 max-w-3xl border-t border-border pt-8">
        <h2 className="text-xs font-bold tracking-[0.2em] text-ink-faint uppercase">Other pages</h2>
        <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
          {LEGAL_PAGES.map((page) => (
            <li key={page.href}>
              <Link href={page.href} className="inline-block py-1 font-medium text-ink-muted transition-colors hover:text-ink">
                {page.title}
              </Link>
            </li>
          ))}
        </ul>
      </aside>
    </Container>
  );
}

function DraftBanner() {
  return (
    <div role="note" className="mt-6 rounded-control border border-dashed border-accent/50 bg-accent/8 p-4 text-sm leading-6 text-ink-muted">
      <Badge tone="demo" className="mb-2">
        Draft
      </Badge>
      <p>
        This is a <strong className="text-ink">draft</strong>. It describes what SONORA does today, in plain words, but it has
        not been reviewed by a lawyer and it is not final. Marked gaps like{" "}
        <Fill value={null} label="this one" /> are facts the person running SONORA still has to fill in.
      </p>
    </div>
  );
}

/** A fact from src/config/legal.ts, or a visible marked gap when it is not filled in yet. */
export function Fill({ value, label }: { value: string | number | null; label: string }) {
  if (value !== null && value !== "") return <>{value}</>;
  return (
    <mark data-placeholder="true" className="rounded-sm border border-dashed border-accent/60 bg-accent/10 px-1.5 py-0.5 text-[0.95em] font-semibold text-accent-text">
      [{label}: to be added before launch]
    </mark>
  );
}

/** The support address as a link, or a marked gap. */
export function SupportEmail() {
  const email = legalFacts.supportEmail;
  if (!email) return <Fill value={null} label="support email address" />;
  return (
    <a href={`mailto:${email}`} className="font-semibold text-accent-text underline underline-offset-2">
      {email}
    </a>
  );
}

/** A short list inside a section. */
export function Bullets({ items }: { items: readonly ReactNode[] }) {
  return (
    <ul className="list-disc space-y-2 pl-6 marker:text-ink-faint">
      {items.map((item, index) => (
        <li key={index}>{item}</li>
      ))}
    </ul>
  );
}

/** A link to another page of the site or to a provider's own document. */
export function DocLink({ href, children }: { href: string; children: ReactNode }) {
  const external = /^https?:/.test(href);
  return external ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className="font-semibold text-accent-text underline underline-offset-2">
      {children}
    </a>
  ) : (
    <Link href={href} className="font-semibold text-accent-text underline underline-offset-2">
      {children}
    </Link>
  );
}
