import type { Metadata } from "next";
import type { ReactNode } from "react";

import "@/features/admin/admin.css";

/**
 * SONORA Control Room. It is part of the same website but shares nothing of the
 * member app's frame (no player, chat or rooms), and search engines are told to
 * stay out whatever the site-wide setting says.
 */
export const metadata: Metadata = {
  title: { default: "SONORA Control Room", template: "%s · SONORA Control Room" },
  robots: { index: false, follow: false },
};

export default function AdminRootLayout({ children }: { children: ReactNode }) {
  return <div className="cr">{children}</div>;
}
