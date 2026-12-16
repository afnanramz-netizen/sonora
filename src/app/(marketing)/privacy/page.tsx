import type { Metadata } from "next";

import { LegalDocument } from "@/features/legal/components/legal-document";
import { privacyIntro, privacySections } from "@/features/legal/content/privacy";
import { publicPage } from "@/lib/seo/metadata";

export const metadata: Metadata = publicPage({
  title: "Privacy Policy",
  path: "/privacy",
  description: "What SONORA collects about you, why, who can see it, how long it is kept, and how to download or delete it.",
});

export default function Page() {
  return <LegalDocument title="Privacy Policy" intro={privacyIntro} sections={privacySections} />;
}
