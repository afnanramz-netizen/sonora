import {
  Compass,
  Headphones,
  MessageCircleHeart,
  Mic,
  MonitorUp,
  Users,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";

import { Container } from "@/components/layout/container";
import { Reveal } from "@/components/shared/reveal";

const steps = [
  { title: "Create a room", body: "Name it, choose YouTube or Spotify as its music, and decide who may come in." },
  { title: "Invite your friends", body: "Share an invite link, or invite people you are already friends with." },
  { title: "Add songs and press play", body: "Everyone can add to the queue. The host and moderators run the playback." },
] as const;

/** Each tile jumps to its section further down this page. */
export const howItWorksTiles: ReadonlyArray<{ label: string; href: string; icon: LucideIcon }> = [
  { label: "Shared Rooms", href: "#listening", icon: Headphones },
  { label: "Voice Chat", href: "#voice", icon: Mic },
  { label: "Screen Sharing", href: "#screen", icon: MonitorUp },
  { label: "Messages", href: "#friends", icon: MessageCircleHeart },
  { label: "Music Search", href: "#discover", icon: Compass },
  { label: "Friends", href: "#friends", icon: Users },
];

export function HowItWorks() {
  return (
    <section aria-labelledby="how-heading" className="mt-20 sm:mt-28">
      <Container size="wide">
        <Reveal className="mx-auto max-w-2xl text-center">
          <h2 id="how-heading" className="font-display text-4xl text-ink sm:text-5xl">
            How SONORA works
          </h2>
          <p className="mt-4 text-lg leading-8 text-ink-muted">
            Three steps from an empty room to listening together.
          </p>
        </Reveal>

        <ol className="relative mx-auto mt-14 grid max-w-4xl gap-10 sm:grid-cols-3 sm:gap-6">
          <span
            aria-hidden="true"
            className="chrome-line absolute top-6 right-[17%] left-[17%] hidden sm:block"
          />
          {steps.map((step, index) => (
            <Reveal as="li" key={step.title} delay={index * 0.1} className="relative text-center">
              <span className="glass-strong relative mx-auto flex size-12 items-center justify-center rounded-full text-lg font-bold text-accent-text">
                {index + 1}
              </span>
              <h3 className="mt-5 text-lg font-bold text-ink">{step.title}</h3>
              <p className="mx-auto mt-2 max-w-[16rem] text-sm leading-6 text-ink-muted">
                {step.body}
              </p>
            </Reveal>
          ))}
        </ol>

        <ul className="mt-16 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6 lg:gap-4">
          {howItWorksTiles.map((tile, index) => (
            <Reveal as="li" key={tile.label} delay={index * 0.06}>
              <Link
                href={tile.href}
                className="glass sheen group flex h-full flex-col items-center gap-4 rounded-card px-4 py-7 text-center transition-[transform,border-color] duration-300 hover:-translate-y-1 hover:border-accent/60"
              >
                <span className="flex size-14 items-center justify-center rounded-full border border-border-strong bg-[image:var(--chrome)] text-[#0b2230] shadow-[inset_0_1px_0_rgb(255_255_255/0.7)] transition-transform duration-300 group-hover:scale-110">
                  <tile.icon className="size-6" aria-hidden="true" />
                </span>
                <span className="text-sm font-bold text-ink">{tile.label}</span>
              </Link>
            </Reveal>
          ))}
        </ul>
      </Container>
    </section>
  );
}
