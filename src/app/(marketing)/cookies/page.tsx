import type { Metadata } from "next";

import { LegalDocument } from "@/features/legal/components/legal-document";
import { cookiesIntro, cookiesSections } from "@/features/legal/content/cookies";
import { publicPage } from "@/lib/seo/metadata";

export const metadata: Metadata = publicPage({
  title: "Cookies and local storage",
  path: "/cookies",
  description: "Exactly what SONORA keeps in your browser.",
});

export default function Page() {
  return <LegalDocument title="Cookies and local storage" intro={cookiesIntro} sections={cookiesSections} />;
}
