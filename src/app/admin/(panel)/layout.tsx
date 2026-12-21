import { Suspense, type ReactNode } from "react";

import { getSupabasePublicConfig, isSupabaseConfigured } from "@/config/env.public";
import { AdminShell } from "@/features/admin/components/admin-shell";
import { AdminLoadingState } from "@/features/admin/components/primitives";
import { requireAdmin } from "@/features/admin/guard";
import { LiveConfigProvider } from "@/features/live-rooms/hooks/live-config";
import { getViewer } from "@/lib/auth/session";

/** Every signed-in Control Room page. The check is made on the server before anything is drawn; each page asks again. */
async function Panel({ children }: { children: ReactNode }) {
  const { user, role } = await requireAdmin("dashboard.view");
  const viewer = await getViewer();
  // The public address and publishable key (meant to be public) let this page join the administrators' live channel.
  const live = isSupabaseConfigured() ? { supabaseUrl: getSupabasePublicConfig().url, publishableKey: getSupabasePublicConfig().publishableKey, viewerId: user.id } : null;
  return (
    <LiveConfigProvider config={live}>
      <AdminShell identity={{ name: viewer?.profile.displayName ?? "Administrator", email: user.email, role, avatarUrl: viewer?.profile.avatarUrl ?? null }}>{children}</AdminShell>
    </LiveConfigProvider>
  );
}

export default function PanelLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<AdminLoadingState label="Opening the Control Room" />}>
      <Panel>{children}</Panel>
    </Suspense>
  );
}
