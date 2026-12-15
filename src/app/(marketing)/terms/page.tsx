import type { Metadata } from "next";

import { LegalDocument } from "@/features/legal/components/legal-document";
import { termsIntro, termsSections } from "@/features/legal/content/terms";
import { publicPage } from "@/lib/seo/metadata";

export const metadata: Metadata = publicPage({
  title: "Terms of Service",
  path: "/terms",
  description: "The rules for using SONORA.",
});

export default function Page() {
  return <LegalDocument title="Terms of Service" intro={termsIntro} sections={termsSections} />;
}
