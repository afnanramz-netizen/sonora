import type { Metadata } from "next";

import { LegalDocument } from "@/features/legal/components/legal-document";
import { copyrightIntro, copyrightSections } from "@/features/legal/content/copyright";
import { publicPage } from "@/lib/seo/metadata";

export const metadata: Metadata = publicPage({
  title: "Copyright and music",
  path: "/copyright",
  description: "Where the music comes from, what SONORA does not own, and how to report a copyright problem.",
});

export default function Page() {
  return <LegalDocument title="Copyright and music" intro={copyrightIntro} sections={copyrightSections} />;
}
