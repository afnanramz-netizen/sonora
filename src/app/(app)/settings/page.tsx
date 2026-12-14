import type { Metadata } from "next";
import { Suspense } from "react";

import { PageSkeleton } from "@/components/ui/skeleton";
import { SettingsView } from "@/features/settings/components/settings-view";
import { parseSettingsTab } from "@/features/settings/tabs";
import { loadBlocks, loadMyPrivacy } from "@/lib/social/queries";

export const metadata: Metadata = { title: "Settings" };

type SettingsPageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default function SettingsPage({ searchParams }: SettingsPageProps) {
  return (
    <Suspense fallback={<PageSkeleton label="Opening your settings" />}>
      <SettingsLoader searchParams={searchParams} />
    </Suspense>
  );
}

/**
 * A link such as /settings?tab=notifications opens that tab; anything else opens
 * Account. Your real privacy choices and block list are read here, on the server,
 * so the Privacy tab shows what is saved. If the server has not had the social
 * update yet they come back empty and the tab says so.
 */
async function SettingsLoader({ searchParams }: SettingsPageProps) {
  const query = await searchParams;
  const raw = query.tab;
  const [privacy, blocks] = await Promise.all([loadMyPrivacy(), loadBlocks()]);
  return (
    <SettingsView
      initialTab={parseSettingsTab(Array.isArray(raw) ? raw[0] : raw)}
      privacy={privacy.status === "ok" ? privacy.data : null}
      blocks={blocks.status === "ok" ? blocks.data : null}
    />
  );
}
