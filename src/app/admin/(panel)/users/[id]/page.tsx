import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getSupabasePublicConfig } from "@/config/env.public";
import { AdminBreadcrumb, AdminCard, AdminErrorState } from "@/features/admin/components/primitives";
import { requireAdmin } from "@/features/admin/guard";
import { can } from "@/features/admin/roles";
import { AdminNotesPanel } from "@/features/admin/users/components/admin-notes-panel";
import { UserAccountHistory } from "@/features/admin/users/components/user-account-history";
import { UserActionsBar } from "@/features/admin/users/components/user-actions-bar";
import { UserActivityPanel } from "@/features/admin/users/components/user-activity-panel";
import { UserProfileHeader } from "@/features/admin/users/components/user-profile-header";
import { UserProfileInformation } from "@/features/admin/users/components/user-profile-information";
import { loadUserDetail, loadUserHistory, loadUserNotes, UUID } from "@/features/admin/users/server";
import { getViewer } from "@/lib/auth/session";
import { avatarPublicUrl } from "@/lib/profiles/profile";

export const metadata: Metadata = { title: "Member profile" };

/**
 * One member. Everything comes from migration 26's functions, which check this administrator's role again; an e-mail
 * address is in the answer only if the role may see one. The actions on this page are offered only if they would be
 * allowed, and the database refuses them regardless.
 */
export default async function AdminUserProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, role } = await requireAdmin("users.view", `/admin/users/${UUID.test(id) ? id : ""}`);
  if (!UUID.test(id)) notFound();

  const [detail, viewer] = await Promise.all([loadUserDetail(id), getViewer()]);
  if (!detail.ok) {
    if (detail.code === "P0002") notFound();
    return <AdminErrorState title="This profile could not be loaded">{detail.reason}</AdminErrorState>;
  }
  const d = detail.data;
  // Notes and history are private records: the database shows them only for someone you may act on (never your own
  // account, never someone of your rank or above), so they are not even asked for otherwise.
  const [history, notes] = d.recordsVisible
    ? await Promise.all([loadUserHistory(id), can(role, "users.notes") ? loadUserNotes(id) : Promise.resolve(null)])
    : [null, null];
  const avatarUrl = avatarPublicUrl(getSupabasePublicConfig().url, d.avatarPath);
  const me = { name: viewer?.profile.displayName ?? "Administrator", role };

  return (
    // Keyed by who is looking, so the next person to sign in on this tab never sees the previous person's forms.
    <div key={`${user.id}:${role}`} className="space-y-6">
      <AdminBreadcrumb items={[{ label: "Control Room", href: "/admin/dashboard" }, { label: "User Management", href: "/admin/users" }, { label: d.name }]} />

      <UserProfileHeader detail={d} avatarUrl={avatarUrl}>
        <UserActionsBar target={{ id: d.id, name: d.name, role: d.role, state: d.status.state, isSelf: d.id === user.id }} current={d.role} viewer={me} />
      </UserProfileHeader>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-5">
        <div className="min-w-0 space-y-6 xl:col-span-3">
          <UserProfileInformation detail={d} />
          <UserActivityPanel detail={d} />
        </div>
        <div className="min-w-0 space-y-6 xl:col-span-2">
          {history ? (
            <>
              <UserAccountHistory detail={d} items={history.ok ? history.data : []} />
              {!history.ok ? <AdminErrorState title="The history could not be loaded">{history.reason}</AdminErrorState> : null}
            </>
          ) : (
            <AdminCard title="Notes and history">
              <p className="text-sm text-[var(--cr-muted)]">
                {d.id === user.id
                  ? "Notes and history about your own account are not shown to you."
                  : "Notes and history about someone of your rank or above are not shown to you."}
              </p>
            </AdminCard>
          )}
          {notes ? <AdminNotesPanel userId={d.id} notes={notes.ok ? notes.data : []} failure={notes.ok ? null : notes.reason} viewerRole={role} /> : null}
        </div>
      </div>
    </div>
  );
}
