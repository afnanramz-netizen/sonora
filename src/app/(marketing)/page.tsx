import { CommunitySection } from "@/features/landing/components/community-section";
import { FeaturedRooms } from "@/features/landing/components/featured-rooms";
import { FinalCta } from "@/features/landing/components/final-cta";
import { HeroSection } from "@/features/landing/components/hero-section";
import { HowItWorks } from "@/features/landing/components/how-it-works";
import { Showcase } from "@/features/landing/components/showcase";

/** The landing page: hero, how it works, featured rooms, features, community, final call to action. */
export default function LandingPage() {
  return (
    <>
      <HeroSection />
      <HowItWorks />
      <FeaturedRooms />
      <Showcase />
      <CommunitySection />
      <FinalCta />
    </>
  );
}
