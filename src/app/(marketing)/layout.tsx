import { Suspense, type ReactNode } from "react";

import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteHeaderWithAuth } from "@/components/layout/site-header-with-auth";

/**
 * Public website: header, page, footer. Wide scenes may spill sideways, never scroll.
 * The header knows whether you are signed in. That needs your cookies, so it
 * loads inside <Suspense>: until it arrives the header shows a quiet placeholder
 * where the sign-in buttons go (never the wrong buttons).
 */
export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <div className="clip-x">
      <Suspense fallback={<SiteHeader account={{ status: "loading" }} />}>
        <SiteHeaderWithAuth />
      </Suspense>
      <main id="main">{children}</main>
      <SiteFooter />
    </div>
  );
}
