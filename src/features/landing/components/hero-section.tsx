import { Container } from "@/components/layout/container";
import { HeroHeadphones } from "@/components/three/scene-frame";

import { HeroCopy } from "./hero-copy";
import { LandingActions } from "./landing-actions";

/**
 * Landing hero: the headline on the left, the chrome headphones on the right.
 * The scene is allowed to spill past the text column so the ribbons feel like
 * they belong to the whole page, while the page itself never scrolls sideways.
 */
export function HeroSection() {
  return (
    <section aria-labelledby="hero-heading" className="relative">
      <Container
        size="wide"
        className="grid items-center gap-2 pt-8 pb-4 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:gap-0 lg:pt-10"
      >
        <div className="relative z-10 lg:pr-6">
          <HeroCopy actions={<LandingActions />} />
        </div>
        <div className="relative -mx-5 h-[25rem] sm:mx-0 sm:h-[34rem] lg:-mr-20 lg:h-[43rem] xl:-mr-28">
          <HeroHeadphones className="feather-soft absolute inset-0" />
        </div>
      </Container>
    </section>
  );
}
