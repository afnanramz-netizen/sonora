import type { Metadata } from "next";

import { PlaceholderPage } from "@/features/admin/components/placeholder-page";

export const metadata: Metadata = { title: "Notifications" };

export default function AdminSectionPage() {
  return <PlaceholderPage href="/admin/notifications" />;
}
