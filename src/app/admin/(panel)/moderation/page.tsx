import type { Metadata } from "next";

import { PlaceholderPage } from "@/features/admin/components/placeholder-page";

export const metadata: Metadata = { title: "Moderation" };

export default function AdminSectionPage() {
  return <PlaceholderPage href="/admin/moderation" />;
}
