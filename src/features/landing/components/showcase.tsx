import { Check } from "lucide-react";
import type { ReactNode } from "react";

import { Container } from "@/components/layout/container";
import { Reveal } from "@/components/shared/reveal";
import { cn } from "@/lib/utils/cn";

import {
  ChatPreview,
  DiscoverPreview,
  ListeningPreview,
  ScreenSharePreview,
  VoicePreview,
} from "./showcase-mocks";

export interface Feature {
  id: string;
  eyebrow: string;
  title: string;
  body: string;
  points: readonly string[];
  visual: ReactNode;
}

/** Exported so a test can check every claim (and every number) against the code. */
export const showcaseFeatures: readonly Feature[] = [
  {
    id: "listening",
    eyebrow: "Shared listening",
    title: "One queue, listened to together",
    body: "Everyone in the room adds songs to a shared queue, and the host and moderators press play. In a YouTube room, each person who follows the host hears the same song at the same moment. In a Spotify room everyone plays the queue on their own Premium account.",
    points: ["A shared queue the whole room can add to", "Host and moderator playback controls", "YouTube rooms: follow the host with one switch"],
    visual: <ListeningPreview />,
  },
  {
    id: "voice",
    eyebrow: "Voice chat",
    title: "Talk over the music, not around it",
    body: "Voice runs directly between the browsers in the room, so SONORA does not record it or store it. Everyone can see who is speaking and who is muted.",
    points: ["Speaking rings on every avatar", "One-tap mute, or join listen-only", "Up to 8 people in a voice chat"],
    visual: <VoicePreview />,
  },
  {
    id: "screen",
    eyebrow: "Screen sharing",
    title: "Show lyrics, visuals or whatever helps",
    body: "Share a window or your screen with the room, and stop with a single click. It is always optional and SONORA never records it. Sharing starts from a computer; phones and tablets can watch.",
    points: ["Up to 6 people can watch at once", "The host and moderators can end a share", "No sound is sent with the picture, so the music never plays twice"],
    visual: <ScreenSharePreview />,
  },
  {
    id: "discover",
    eyebrow: "Music search",
    title: "Find the next song worth sharing",
    body: "Search YouTube and Spotify, see what is popular, save tracks to your own library and playlists, then add them to a room's queue.",
    points: ["Search for songs, artists and albums", "Liked songs, playlists and a library of your own", "See what friends who share their listening are playing"],
    visual: <DiscoverPreview />,
  },
  {
    id: "friends",
    eyebrow: "Friends and messages",
    title: "Keep the conversation going",
    body: "Add friends and message them privately, and chat inside every room with replies, reactions, emoji, stickers and GIFs. Block anyone you do not want to hear from; they are not told.",
    points: ["Private conversations and room chat", "Reactions, stickers and GIFs", "Your privacy settings decide who sees what"],
    visual: <ChatPreview />,
  },
];

export function Showcase() {
  return (
    <div className="mt-20 space-y-20 sm:mt-28 sm:space-y-28">
      {showcaseFeatures.map((feature, index) => (
        <section key={feature.id} id={feature.id} aria-labelledby={`${feature.id}-heading`} className="scroll-mt-24">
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
