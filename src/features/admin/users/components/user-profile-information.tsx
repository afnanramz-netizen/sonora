import { AdminCard } from "../../components/primitives";
import { utcDate, utcDateTime } from "../format";
import type { UserDetail } from "../types";
import { UserRoleBadge, UserStatusBadge } from "./user-status-badge";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-3 gap-3 border-b border-[var(--cr-line)] py-2.5 text-sm last:border-0">
      <dt className="text-[var(--cr-faint)]">{label}</dt>
      <dd className="col-span-2 min-w-0 break-words">{children}</dd>
    </div>
  );
}

/** The profile as SONORA holds it. An e-mail address appears only for roles allowed to see one. */
export function UserProfileInformation({ detail }: { detail: UserDetail }) {
  return (
    <AdminCard title="Profile information">
      <dl>
        <Row label="Full name">{detail.name}</Row>
        <Row label="Username">@{detail.username}</Row>
        <Row label="Email">{detail.emailVisible ? (detail.email ?? <span className="text-[var(--cr-faint)]">No e-mail address</span>) : <span className="text-[var(--cr-faint)]">Hidden for your role</span>}</Row>
        <Row label="Bio">{detail.bio ? <span className="whitespace-pre-wrap">{detail.bio}</span> : <span className="text-[var(--cr-faint)]">None written</span>}</Row>
        <Row label="Account created">{utcDateTime(detail.createdAt)}</Row>
        <Row label="Profile last changed">{utcDateTime(detail.profileUpdatedAt)}</Row>
        <Row label="Last seen online">{detail.lastSeenAt ? utcDateTime(detail.lastSeenAt) : <span className="text-[var(--cr-faint)]">Never reported</span>}</Row>
        <Row label="Last password sign-in">{detail.lastSignInAt ? utcDateTime(detail.lastSignInAt) : <span className="text-[var(--cr-faint)]">Not recorded</span>}</Row>
        <Row label="Account status">
          <UserStatusBadge state={detail.status.state} until={detail.status.until} withDate />
          {detail.status.state !== "active" ? (
            <span className="mt-1.5 block text-xs text-[var(--cr-muted)]">
              Since {utcDate(detail.status.since)}
              {detail.status.by ? ` by ${detail.status.by}` : ""}. Reason: {detail.status.reason ?? "none recorded"}
            </span>
          ) : null}
        </Row>
        <Row label="Verification">{detail.verified === null ? "Not applicable (no e-mail address)" : detail.verified ? "E-mail confirmed" : "E-mail not confirmed"}</Row>
        <Row label="Role">
          <UserRoleBadge role={detail.role} />
        </Row>
      </dl>
    </AdminCard>
  );
}
