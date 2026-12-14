import type { Metadata } from "next";
import { Suspense } from "react";
import { ChartColumn } from "lucide-react";

import { EmptyState } from "@/components/ui/empty-state";
import { PageSkeleton } from "@/components/ui/skeleton";
import { InsightsView } from "@/features/insights/components/insights-view";
import { parseRange, todayIn } from "@/lib/insights/ranges";
import { loadSummary, loadTimeZone } from "@/lib/insights/queries";
import { requireViewer } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Insights" };

type InsightsPageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default function InsightsPage({ searchParams }: InsightsPageProps) {
  return (
    <Suspense fallback={<PageSkeleton label="Opening your insights" />}>
      <Loader searchParams={searchParams} />
    </Suspense>
  );
}

/**
 * Your own listening. The range comes from the address (anything odd falls back to
 * the last 7 days), "today" is today in YOUR time zone, and the database only ever
 * answers for the person asking. If the server has not had the update yet, the page
 * says so and nothing else is affected.
 */
async function Loader({ searchParams }: InsightsPageProps) {
  await requireViewer("/insights");
  const query = await searchParams;
  const zone = await loadTimeZone();
  if (zone.status !== "ok") {
    return <EmptyState icon={<ChartColumn className="size-6" />} title="Insights are not available yet" description="This part of SONORA needs an update on the server first. Nothing is wrong with your account." />;
  }

  const first = (name: string) => {
    const value = query[name];
    return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
  };
  const range = parseRange({ get: first }, todayIn(zone.data));
  const summary = await loadSummary(range.from, range.to);

  if (summary.status === "rate_limited") {
    return <EmptyState icon={<ChartColumn className="size-6" />} title="Slow down a moment" description="You opened Insights very fast. Wait a few seconds and reload." />;
  }
  if (summary.status !== "ok") {
    return <EmptyState icon={<ChartColumn className="size-6" />} title="Insights are not available yet" description="This part of SONORA needs an update on the server first. Nothing is wrong with your account." />;
  }
  return <InsightsView summary={summary.data} range={range} storedZone={zone.data} />;
}
