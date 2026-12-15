import type { Metadata } from "next";
import { Suspense } from "react";
import { Trophy } from "lucide-react";

import { EmptyState } from "@/components/ui/empty-state";
import { PageSkeleton } from "@/components/ui/skeleton";
import { AchievementsView } from "@/features/achievements/components/achievements-view";
import { loadAchievements } from "@/lib/achievements/queries";
import { requireViewer } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Achievements" };

export default function AchievementsPage() {
  return (
    <Suspense fallback={<PageSkeleton label="Opening your achievements" />}>
      <Loader />
    </Suspense>
  );
}

/**
 * Your own achievements and progress. The database measures everything from the
 * real records (and unlocks what you have already reached while it answers); if the
 * server has not had the update yet the page says so and nothing else is affected.
 */
async function Loader() {
  await requireViewer("/achievements");
  const loaded = await loadAchievements();
  if (loaded.status === "rate_limited") {
    return <EmptyState icon={<Trophy className="size-6" />} title="Slow down a moment" description="You opened Achievements very fast. Wait a few seconds and reload." />;
  }
  if (loaded.status !== "ok") {
    return <EmptyState icon={<Trophy className="size-6" />} title="Achievements are not available yet" description="This part of SONORA needs an update on the server first. Nothing is wrong with your account." />;
  }
  return <AchievementsView items={loaded.items} />;
}
