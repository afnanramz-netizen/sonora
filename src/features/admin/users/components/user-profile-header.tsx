import { Clock, Mail, ShieldCheck, ShieldQuestion } from "lucide-react";
import type { ReactNode } from "react";

import { AdminBadge, AdminCard } from "../../components/primitives";
import { utcDate, utcDateTime } from "../format";
import type { UserDetail } from "../types";
import { UserAvatar } from "./user-avatar";
import { UserRoleBadge, UserStatusBadge } from "./user-status-badge";

/** Who this is, at a glance, and where the actions go. */
export function UserProfileHeader({ detail, avatarUrl, children }: { detail: UserDetail; avatarUrl: string | null; children?: ReactNode }) {
  return (
    <AdminCard>
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
        <UserAvatar name={detail.name} src={avatarUrl} size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-semibold tracking-tight">{detail.name}</h1>
          <p className="truncate text-sm text-[var(--cr-muted)]">@{detail.username}</p>
          <p className="mt-3 flex flex-wrap items-center gap-2">
            <UserStatusBadge state={detail.status.state} until={detail.status.until} withDate />
            <UserRoleBadge role={detail.role} />
            {detail.verified === null ? null : detail.verified ? (
              <AdminBadge tone="ok">
                <ShieldCheck className="size-3" aria-hidden="true" /> Verified
              </AdminBadge>
            ) : (
              <AdminBadge tone="neutral">
                <ShieldQuestion className="size-3" aria-hidden="true" /> Unverified
              </AdminBadge>
            )}
          </p>
          <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-xs text-[var(--cr-muted)]">
            <div className="flex items-center gap-1.5">
              <dt className="sr-only">Email</dt>
              <Mail className="size-3.5" aria-hidden="true" />
              <dd className="min-w-0 break-all">{detail.emailVisible ? (detail.email ?? "No e-mail address") : "Hidden for your role"}</dd>
            </div>
            <div className="flex items-center gap-1.5">
              <dt className="sr-only">Joined</dt>
              <Clock className="size-3.5" aria-hidden="true" />
              <dd>Joined {utcDate(detail.createdAt)}</dd>
            </div>
            <div className="flex items-center gap-1.5">
              <dt>Last seen</dt>
              <dd>{detail.lastSeenAt ? utcDateTime(detail.lastSeenAt) : "never reported"}</dd>
            </div>
          </dl>
        </div>
      </div>
      {children ? <div className="mt-5 border-t border-[var(--cr-line)] pt-4">{children}</div> : null}
    </AdminCard>
  );
}
