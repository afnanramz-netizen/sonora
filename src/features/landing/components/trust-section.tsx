import { EyeOff, Music2, ShieldCheck, type LucideIcon } from "lucide-react";
import Link from "next/link";

import { Container } from "@/components/layout/container";
import { Reveal } from "@/components/shared/reveal";

const points: ReadonlyArray<{ title: string; body: string; icon: LucideIcon }> = [
  { title: "Private by default", body: "New profiles are visible to friends only. You choose who sees your profile, your favourite artists, your listening and your activity.", icon: ShieldCheck },
  { title: "No ads, no tracking", body: "SONORA shows no advertising, sells nothing about you and uses no analytics or tracking cookies. It keeps in your browser only what it needs to work.", icon: EyeOff },
  { title: "Your music stays with its owners", body: "SONORA does not host or sell music. Songs play through YouTube and Spotify, and SONORA never claims a music licence of its own.", icon: Music2 },
];

/** Three things that are true of how SONORA is built (each is stated in the Privacy Policy and the Cookies page). No numbers, no quotes. */
export function TrustSection() {
  return (
    <section aria-labelledby="trust-heading" className="mt-20 sm:mt-28">
      <Container size="wide">
        <Reveal className="mx-auto max-w-2xl text-center">
          <h2 id="trust-heading" className="font-display text-4xl text-ink sm:text-5xl">
            Built to be trusted
          </h2>
          <p className="mt-4 text-lg leading-8 text-ink-muted">
            Read the rules before you sign up: the{" "}
            <Link href="/privacy" className="font-semibold text-accent-text underline underline-offset-2">Privacy Policy</Link>, the{" "}
            <Link href="/terms" className="font-semibold text-accent-text underline underline-offset-2">Terms</Link> and the{" "}
            <Link href="/community-guidelines" className="font-semibold text-accent-text underline underline-offset-2">Community Guidelines</Link>.
          </p>
        </Reveal>
        <ul className="mt-12 grid gap-5 md:grid-cols-3">
          {points.map((point, index) => (
            <Reveal as="li" key={point.title} delay={index * 0.1}>
              <div className="glass h-full rounded-card p-6">
                <span className="flex size-12 items-center justify-center rounded-full border border-border-strong bg-ink/5 text-accent-text">
                  <point.icon className="size-5" aria-hidden="true" />
                </span>
                <h3 className="mt-5 text-lg font-bold text-ink">{point.title}</h3>
                <p className="mt-2 text-sm leading-6 text-ink-muted">{point.body}</p>
              </div>
            </Reveal>
          ))}
        </ul>
      </Container>
    </section>
  );
}
