import { Check } from "lucide-react";
import type { ReactNode } from "react";

import { Container } from "@/components/layout/container";
import { Reveal } from "@/components/shared/reveal";
import { cn } from "@/lib/utils/cn";

import {
  DiscoverPreview,
  ListeningPreview,
  ScreenSharePreview,
  VoicePreview,
} from "./showcase-mocks";

interface Feature {
  id: string;
  eyebrow: string;
  title: string;
  body: string;
  points: readonly string[];
  visual: ReactNode;
}

const features: readonly Feature[] = [
  {
    id: "listening",
    eyebrow: "Shared listening",
    title: "One moment, heard together",
    body: "Everyone in the room is on the same second of the same song. Hosts press play, and the whole room follows.",
    points: ["A shared queue the room can add to", "Host and co-host playback controls", "Late joiners land on the right second"],
    visual: <ListeningPreview />,
  },
  {
    id: "voice",
    eyebrow: "Voice chat",
    title: "Talk over the music, not around it",
    body: "Crystal-clear voice sits alongside the track, with clear indicators for who is speaking and who is muted.",
    points: ["Speaking rings on every avatar", "One-tap mute and deafen", "Host controls for busy rooms"],
    visual: <VoicePreview />,
  },
  {
    id: "screen",
    eyebrow: "Screen sharing",
    title: "Show lyrics, visuals or the whole vibe",
    body: "Share a window with the room when it helps, and stop with a single click. Sharing is always visible and always optional.",
    points: ["A clear banner while anyone is sharing", "Hosts decide who can share", "Nothing is ever recorded"],
    visual: <ScreenSharePreview />,
  },
  {
    id: "discover",
    eyebrow: "Music discovery",
    title: "Find the next song worth sharing",
    body: "Browse by mood, genre and what your friends are playing right now, then take it straight into a room.",
    points: ["Playlists and collections by mood", "See what friends are listening to", "Save tracks to your library"],
    visual: <DiscoverPreview />,
  },
];

export function Showcase() {
  return (
    <div className="mt-20 space-y-20 sm:mt-28 sm:space-y-28">
      {features.map((feature, index) => (
        <section key={feature.id} aria-labelledby={`${feature.id}-heading`}>
          <Container size="wide">
            <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
              <Reveal className={cn(index % 2 === 1 && "lg:order-2")}>
                <p className="text-sm font-bold tracking-[0.2em] text-accent-text uppercase">
                  {feature.eyebrow}
                </p>
                <h2
                  id={`${feature.id}-heading`}
                  className="mt-4 font-display text-4xl leading-tight text-ink sm:text-5xl"
                >
                  {feature.title}
                </h2>
                <p className="mt-5 max-w-lg text-lg leading-8 text-ink-muted">{feature.body}</p>
                <ul className="mt-7 space-y-3">
                  {feature.points.map((point) => (
                    <li key={point} className="flex items-center gap-3 text-[15px] font-medium text-ink">
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent-text">
                        <Check className="size-3.5" aria-hidden="true" />
                      </span>
                      {point}
                    </li>
                  ))}
                </ul>
              </Reveal>
              <Reveal delay={0.12} y={30}>
                {feature.visual}
              </Reveal>
            </div>
          </Container>
        </section>
      ))}
    </div>
  );
}
