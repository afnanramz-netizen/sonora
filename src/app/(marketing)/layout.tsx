import type { ReactNode } from "react";

import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";

/** Public website: header, page, footer. Wide scenes may spill sideways, never scroll. */
export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <div className="clip-x">
      <SiteHeader />
      <main id="main">{children}</main>
      <SiteFooter />
    </div>
  );
}
