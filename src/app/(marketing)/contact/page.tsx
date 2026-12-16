import type { Metadata } from "next";

import { LegalDocument } from "@/features/legal/components/legal-document";
import { contactIntro, contactSections } from "@/features/legal/content/contact";
import { publicPage } from "@/lib/seo/metadata";

export const metadata: Metadata = publicPage({
  title: "Contact and support",
  path: "/contact",
  description: "How to reach a person at SONORA, and how to report a person, a message or a room.",
});

export default function Page() {
  return <LegalDocument title="Contact and support" intro={contactIntro} sections={contactSections} />;
}
