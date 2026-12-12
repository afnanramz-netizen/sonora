import { ChromeRibbon } from "@/components/decor/chrome-ribbon";
import { Container } from "@/components/layout/container";
import { CreateRoomButton } from "@/components/rooms/create-room-button";
import { Reveal } from "@/components/shared/reveal";
import { Button } from "@/components/ui/button";

export function FinalCta() {
  return (
    <section aria-labelledby="cta-heading" className="mt-20 sm:mt-28">
      <Container size="wide">
        <Reveal>
          <div className="glass-strong relative isolate overflow-hidden rounded-panel px-6 py-16 text-center sm:px-12 sm:py-24">
            <ChromeRibbon
              variant="swirl"
              className="absolute -top-16 -left-20 -z-10 h-[26rem] w-[26rem] opacity-70 sm:-left-8"
            />
            <ChromeRibbon
              variant="loop"
              flip
              className="absolute -right-24 -bottom-24 -z-10 h-[24rem] w-[24rem] opacity-60 sm:-right-8"
            />
            <h2
              id="cta-heading"
              className="text-chrome mx-auto max-w-2xl pb-2 font-display text-4xl leading-tight text-balance sm:text-6xl"
            >
              Your next favourite moment starts together.
            </h2>
            <p className="mx-auto mt-5 max-w-md text-lg leading-8 text-ink-muted">
              Open a room, share the link and press play.
            </p>
            <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
              <CreateRoomButton>Create Your First Room</CreateRoomButton>
              <Button href="/discover" variant="secondary" size="lg">
                Explore Music
              </Button>
            </div>
          </div>
        </Reveal>
      </Container>
    </section>
  );
}
