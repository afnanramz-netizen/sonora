import type { Metadata } from "next";

import { CommunitySection } from "@/features/landing/components/community-section";
import { EarlyAccess } from "@/features/landing/components/early-access";
import { FaqSection } from "@/features/landing/components/faq-section";
import { FinalCta } from "@/features/landing/components/final-cta";
import { HeroSection } from "@/features/landing/components/hero-section";
import { HowItWorks } from "@/features/landing/components/how-it-works";
import { Showcase } from "@/features/landing/components/showcase";
import { TrustSection } from "@/features/landing/components/trust-section";

// The home page keeps the site-wide title, description and sharing card (src/app/layout.tsx); it only adds its own canonical address.
export const metadata: Metadata = { alternates: { canonical: "/" } };

/** The landing page: hero, how it works, features, what to expect today, moods, trust, questions, final call to action. */
export default function LandingPage() {
  return (
    <>
      <HeroSection />
      <HowItWorks />
      <Showcase />
      <EarlyAccess />
      <CommunitySection />
      <TrustSection />
      <FaqSection />
      <FinalCta />
    </>
  );
}
