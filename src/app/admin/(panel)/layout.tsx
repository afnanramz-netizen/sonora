import { Suspense, type ReactNode } from "react";

import { AdminShell } from "@/features/admin/components/admin-shell";
import { AdminLoadingState } from "@/features/admin/components/primitives";
import { requireAdmin } from "@/features/admin/guard";
import { getViewer } from "@/lib/auth/session";

/** Every signed-in Control Room page. The check is made on the server before anything is drawn; each page asks again. */
async function Panel({ children }: { children: ReactNode }) {
  const { user, role } = await requireAdmin("dashboard.view");
  const viewer = await getViewer();
  return (
    <AdminShell identity={{ name: viewer?.profile.displayName ?? "Administrator", email: user.email, role, avatarUrl: viewer?.profile.avatarUrl ?? null }}>
      {children}
    </AdminShell>
  );
}

export default function PanelLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<AdminLoadingState label="Opening the Control Room" />}>
      <Panel>{children}</Panel>
    </Suspense>
  );
}
