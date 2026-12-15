import type { Metadata } from "next";
import { Suspense } from "react";

import { DashboardView } from "@/features/dashboard/components/dashboard-view";
import { HomeActivity, HomeActivitySkeleton } from "@/features/feed/components/home-activity";
import { requireViewer } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Dashboard" };

export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardView activity={<HomeActivitySkeleton />} />}>
      <Loader />
    </Suspense>
  );
}

/** Home. The "Recent activity" block is your real feed (it replaced a sample list). */
async function Loader() {
  const viewer = await requireViewer("/dashboard");
  return <DashboardView activity={<Suspense fallback={<HomeActivitySkeleton />}><HomeActivity viewerId={viewer.id} /></Suspense>} />;
}
