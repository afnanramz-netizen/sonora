import { Container } from "@/components/layout/container";
import { RoomPanel } from "@/features/universe/components/room-panel";
import { RoomSelector } from "@/features/universe/components/room-selector";
import { UniverseCursor } from "@/features/universe/components/universe-cursor";
import { UniverseStage } from "@/features/universe/components/universe-stage";
import { UniverseProvider } from "@/features/universe/hooks/use-interaction";

import { HeroCopy } from "./hero-copy";
import { LandingActions } from "./landing-actions";

/**
 * Landing hero: the Social Sound Universe. The headline sits above it and the three example rooms are real buttons
 * below it, over the picture on wider screens and in the normal page flow on a phone. Pointing, clicking and
 * dragging reach the 3D through the gaps between the text; vertical scrolling always stays the page's.
 */
export function HeroSection() {
  return (
    <UniverseProvider>
      <section data-universe-root="" aria-labelledby="hero-heading" className="universe relative isolate -mt-[4.75rem] flex flex-col bg-canvas pt-[4.75rem] text-ink md:h-[max(100svh,46rem)] md:max-h-[68rem] sm:-mt-20 sm:pt-20">
        <div data-universe-overlay="top" className="relative z-10 px-5 pt-8 text-center md:pointer-events-none md:pt-4 md:[&_a]:pointer-events-auto">
          <HeroCopy actions={<LandingActions />} />
        </div>

        <UniverseStage className="relative mt-4 aspect-[4/5] w-full md:absolute md:inset-0 md:mt-0 md:aspect-auto" />
        <RoomPanel />

        <div data-universe-overlay="bottom" className="relative z-10 mt-auto pt-4 pb-6 md:pointer-events-none md:pt-0 md:pb-3 md:[&_button]:pointer-events-auto">
          <Container size="wide">
            <RoomSelector />
            <p className="mx-auto mt-2 text-center text-xs leading-5 text-ink-faint">
              Example scene: figures and covers are placeholders, not real people or music. Music plays through YouTube and Spotify. No ads, no tracking.
            </p>
          </Container>
        </div>

        <UniverseCursor />
      </section>
    </UniverseProvider>
  );
}
