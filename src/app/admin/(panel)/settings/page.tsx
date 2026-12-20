import type { Metadata } from "next";

import { AdminEmailForm, AdminPasswordForm } from "@/features/admin/components/account-forms";
import { AdminBadge, AdminPageHeader } from "@/features/admin/components/primitives";
import { requireAdmin } from "@/features/admin/guard";
import { ROLE_LABEL } from "@/features/admin/roles";

export const metadata: Metadata = { title: "Settings" };

export default async function AdminSettingsPage() {
  const { user, role } = await requireAdmin("settings.account", "/admin/settings");
  return (
    <>
      <AdminPageHeader title="Settings" subtitle="Your administrator account. Platform settings arrive in a later stage.">
        <AdminBadge tone="accent">{ROLE_LABEL[role]}</AdminBadge>
      </AdminPageHeader>
      <div className="grid gap-4 xl:grid-cols-2">
        <AdminEmailForm currentEmail={user.email} />
        <AdminPasswordForm />
      </div>
    </>
  );
}
