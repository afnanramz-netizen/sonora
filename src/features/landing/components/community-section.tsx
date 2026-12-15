import { Gamepad2, Music2, PartyPopper, Sprout, Timer, type LucideIcon } from "lucide-react";

import { Container } from "@/components/layout/container";
import { Reveal } from "@/components/shared/reveal";
import type { RoomCategory } from "@/types/content";

const moods: ReadonlyArray<{
  category: RoomCategory;
  blurb: string;
  icon: LucideIcon;
}> = [
  { category: "Chill", blurb: "Soft beats for slow evenings.", icon: Sprout },
  { category: "Focus", blurb: "Quiet backing for deep work.", icon: Timer },
  { category: "Party", blurb: "Turn the volume and the mood up.", icon: PartyPopper },
  { category: "Music", blurb: "Share new finds, one track at a time.", icon: Music2 },
  { category: "Gaming", blurb: "Scores for the squad's next match.", icon: Gamepad2 },
];

export function CommunitySection() {
  return (
    <section aria-labelledby="community-heading" className="mt-20 sm:mt-28">
      <Container size="wide">
        <Reveal className="mx-auto max-w-2xl text-center">
          <h2 id="community-heading" className="font-display text-4xl text-ink sm:text-5xl">
            A room for every mood
          </h2>
          <p className="mt-4 text-lg leading-8 text-ink-muted">
            Public rooms that other members can find, private rooms for your inner circle, and a category on each room so people can find the right one.
          </p>
        </Reveal>

        <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {moods.map((mood, index) => (
            <Reveal as="li" key={mood.category} delay={index * 0.07}>
              <div className="glass sheen flex h-full flex-col rounded-card p-6">
                <span className="flex size-12 items-center justify-center rounded-full border border-border-strong bg-ink/5 text-accent-text">
                  <mood.icon className="size-5" aria-hidden="true" />
                </span>
                <h3 className="mt-5 text-lg font-bold text-ink">{mood.category}</h3>
                <p className="mt-1.5 flex-1 text-sm leading-6 text-ink-muted">{mood.blurb}</p>
              </div>
            </Reveal>
          ))}
        </ul>
      </Container>
    </section>
  );
}
