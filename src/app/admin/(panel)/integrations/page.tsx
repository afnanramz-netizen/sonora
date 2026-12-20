import type { Metadata } from "next";

import { PlaceholderPage } from "@/features/admin/components/placeholder-page";

export const metadata: Metadata = { title: "Integrations" };

export default function AdminSectionPage() {
  return <PlaceholderPage href="/admin/integrations" />;
}
