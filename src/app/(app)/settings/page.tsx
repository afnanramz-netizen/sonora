import type { Metadata } from "next";
import { Suspense } from "react";

import { PageSkeleton } from "@/components/ui/skeleton";
import { SettingsView } from "@/features/settings/components/settings-view";
import { parseSettingsTab } from "@/features/settings/tabs";

export const metadata: Metadata = { title: "Settings" };

type SettingsPageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default function SettingsPage({ searchParams }: SettingsPageProps) {
  return (
    <Suspense fallback={<PageSkeleton label="Opening your settings" />}>
      <SettingsLoader searchParams={searchParams} />
    </Suspense>
  );
}

/** A link such as /settings?tab=notifications opens that tab; anything else opens Account. */
async function SettingsLoader({ searchParams }: SettingsPageProps) {
  const query = await searchParams;
  const raw = query.tab;
  return <SettingsView initialTab={parseSettingsTab(Array.isArray(raw) ? raw[0] : raw)} />;
}
