import type { Metadata } from "next";

import { LegalDocument } from "@/features/legal/components/legal-document";
import { guidelinesIntro, guidelinesSections } from "@/features/legal/content/guidelines";
import { publicPage } from "@/lib/seo/metadata";

export const metadata: Metadata = publicPage({
  title: "Community Guidelines",
  path: "/community-guidelines",
  description: "How to behave in SONORA, and what happens when someone does not.",
});

export default function Page() {
  return <LegalDocument title="Community Guidelines" intro={guidelinesIntro} sections={guidelinesSections} />;
}
