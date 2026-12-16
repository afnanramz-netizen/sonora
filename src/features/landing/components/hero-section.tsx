import { Suspense } from "react";

import { Container } from "@/components/layout/container";
import { RoomSelector } from "@/features/universe/components/room-selector";
import { JourneyCaptions } from "@/features/universe/journey/journey-captions";
import { JourneyNav } from "@/features/universe/journey/journey-nav";
import { JourneyRoot } from "@/features/universe/journey/journey-root";
import { RoomPanelSlot, SceneNote, UniverseCursorSlot } from "@/features/universe/components/universe-slots";
import { UniverseStage } from "@/features/universe/components/universe-stage";
import { UniverseViewer } from "@/features/universe/components/universe-viewer";
import { UniverseProvider } from "@/features/universe/hooks/use-interaction";
import { UniverseRoomsProvider } from "@/features/universe/hooks/use-universe-rooms";

import { HeroCopy } from "./hero-copy";
import { LandingActions } from "./landing-actions";

/**
 * Landing hero: the Social Sound Universe. The headline sits above it and the three environments are real buttons
 * below it, over the picture on wider screens and in the normal page flow on a phone. For someone signed in the
 * environments hold the real public rooms; a guest sees the labelled example scene and is asked to sign in.
 * Pointing, clicking and dragging reach the 3D through the gaps between the text; vertical scrolling always stays
 * the page's.
 *
 * Since Stage 7 the hero is also the start of the camera journey: on a wide screen it stays in view while the page
 * scrolls past seven stations, and the camera travels between them (see features/universe/journey).
 */
export function HeroSection() {
  return (
    <UniverseProvider>
      <UniverseRoomsProvider>
        <JourneyRoot labelledBy="hero-heading" className="universe relative isolate -mt-[4.75rem] bg-canvas text-ink sm:-mt-20">
          <div className="journey-frame relative flex flex-col pt-[4.75rem] md:h-[max(100svh,46rem)] md:max-h-[68rem] sm:pt-20">
            {/* Who is looking is known only once the cookies are read, so this arrives after the page's shell. */}
            <Suspense fallback={null}>
              <UniverseViewer />
            </Suspense>

            <div data-universe-overlay="top" className="relative z-10 px-5 pt-8 text-center md:pointer-events-none md:pt-4 md:[&_a]:pointer-events-auto">
              <HeroCopy actions={<LandingActions />} />
            </div>

            <UniverseStage className="relative mt-4 aspect-[4/5] w-full md:absolute md:inset-0 md:mt-0 md:aspect-auto" />
            <RoomPanelSlot />
            <JourneyNav />

            <div data-universe-overlay="bottom" className="relative z-10 mt-auto pt-4 pb-6 md:pointer-events-none md:pt-0 md:pb-3 md:[&_button]:pointer-events-auto">
              <Container size="wide">
                <RoomSelector />
                <SceneNote />
              </Container>
            </div>

            <UniverseCursorSlot />
          </div>

          <JourneyCaptions />
        </JourneyRoot>
      </UniverseRoomsProvider>
    </UniverseProvider>
  );
}
