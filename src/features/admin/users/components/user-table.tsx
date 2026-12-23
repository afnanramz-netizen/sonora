import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight } from "lucide-react";
import Link from "next/link";

import { cn } from "@/lib/utils/cn";

import { relativeTime } from "../../overview/format";
import { userFiltersQuery, type Sort, type UserFilters } from "../filters";
import { utcDate, utcDateTime } from "../format";
import type { UserRow } from "../types";
import { UserAvatar } from "./user-avatar";
import { UserRoleBadge, UserStatusBadge } from "./user-status-badge";

export interface UserRowView extends UserRow {
  readonly avatarUrl: string | null;
}

function SortHeader({ label, sort, filters, basePath, className }: { label: string; sort: Sort; filters: UserFilters; basePath: string; className?: string }) {
  const active = filters.sort === sort;
  const next = active && filters.dir === "asc" ? "desc" : "asc";
  const query = userFiltersQuery(filters, { sort, dir: sort === "registered" || sort === "last_active" ? (active ? next : "desc") : next, page: 1 });
  const Icon = !active ? ArrowUpDown : filters.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th scope="col" aria-sort={active ? (filters.dir === "asc" ? "ascending" : "descending") : "none"} className={cn("cr-label px-3 py-2.5 text-left", className)}>
      <Link href={`${basePath}?${query}`} className="inline-flex items-center gap-1.5 hover:text-[var(--cr-text)]">
        {label}
        <Icon className={cn("size-3", active ? "text-[var(--cr-accent-text)]" : "opacity-50")} aria-hidden="true" />
      </Link>
    </th>
  );
}

/** One person as a table row (computer) . */
export function UserRowLine({ user, now }: { user: UserRowView; now: number }) {
  return (
    <tr className="border-b border-[var(--cr-line)] transition-colors last:border-0 hover:bg-[rgb(255_255_255/0.035)]">
      <td className="px-3 py-3">
        <UserAvatar name={user.name} src={user.avatarUrl} />
      </td>
      <td className="max-w-56 px-3 py-3">
        <Link href={`/admin/users/${user.id}`} className="block truncate font-medium hover:text-[var(--cr-accent-text)]">
          {user.name}
        </Link>
      </td>
      <td className="max-w-40 truncate px-3 py-3 text-[var(--cr-muted)]">@{user.username}</td>
      <td className="max-w-56 truncate px-3 py-3 text-[var(--cr-muted)]" title={user.email ?? undefined}>
        {user.email ?? <span className="text-[var(--cr-faint)]">{"—"}</span>}
      </td>
      <td className="px-3 py-3">
        <UserStatusBadge state={user.status} until={user.statusUntil} withDate />
      </td>
      <td className="cr-num px-3 py-3 whitespace-nowrap text-[var(--cr-muted)]">{utcDate(user.createdAt)}</td>
      <td className="px-3 py-3 whitespace-nowrap text-[var(--cr-muted)]">
        {user.lastActive ? <time dateTime={user.lastActive} title={utcDateTime(user.lastActive)}>{relativeTime(user.lastActive, now)}</time> : <span className="text-[var(--cr-faint)]">Not seen</span>}
      </td>
      <td className="px-3 py-3">
        <UserRoleBadge role={user.role} />
      </td>
      <td className="px-3 py-3 text-right">
        <Link href={`/admin/users/${user.id}`} className="cr-btn" data-tone="secondary" data-size="sm" aria-label={`View ${user.name}'s profile`}>
          View <ChevronRight className="size-3.5" aria-hidden="true" />
        </Link>
      </td>
    </tr>
  );
}

/** One person as a card (phones and narrow windows). */
function UserCard({ user, now }: { user: UserRowView; now: number }) {
  return (
    <li className="border-b border-[var(--cr-line)] py-3.5 last:border-0">
      <Link href={`/admin/users/${user.id}`} className="flex items-start gap-3">
        <UserAvatar name={user.name} src={user.avatarUrl} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{user.name}</span>
          <span className="block truncate text-xs text-[var(--cr-faint)]">@{user.username}</span>
          {user.email ? <span className="mt-0.5 block truncate text-xs text-[var(--cr-muted)]">{user.email}</span> : null}
          <span className="mt-2 flex flex-wrap items-center gap-1.5">
            <UserStatusBadge state={user.status} until={user.statusUntil} withDate />
            <UserRoleBadge role={user.role} />
          </span>
          <span className="mt-2 block text-xs text-[var(--cr-faint)]">
            Joined {utcDate(user.createdAt)} · {user.lastActive ? `seen ${relativeTime(user.lastActive, now)}` : "not seen"}
          </span>
        </span>
        <ChevronRight className="mt-1 size-4 shrink-0 text-[var(--cr-faint)]" aria-hidden="true" />
      </Link>
    </li>
  );
}

/** The directory: a real table on a computer, cards on a phone. The same rows; nothing is hidden by the narrow layout except the layout. */
export function UserTable({ rows, filters, basePath, now }: { rows: readonly UserRowView[]; filters: UserFilters; basePath: string; now: number }) {
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[56rem] border-collapse text-sm">
          <caption className="sr-only">SONORA members</caption>
          <thead>
            <tr className="border-b border-[var(--cr-line)]">
              <th scope="col" className="cr-label w-14 px-3 py-2.5 text-left">
                <span className="sr-only">Picture</span>
              </th>
              <SortHeader label="Name" sort="name" filters={filters} basePath={basePath} />
              <SortHeader label="Username" sort="username" filters={filters} basePath={basePath} />
              <th scope="col" className="cr-label px-3 py-2.5 text-left">Email</th>
              <th scope="col" className="cr-label px-3 py-2.5 text-left">Status</th>
              <SortHeader label="Registered" sort="registered" filters={filters} basePath={basePath} />
              <SortHeader label="Last active" sort="last_active" filters={filters} basePath={basePath} />
              <th scope="col" className="cr-label px-3 py-2.5 text-left">Role</th>
              <th scope="col" className="cr-label px-3 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((user) => (
              <UserRowLine key={user.id} user={user} now={now} />
            ))}
          </tbody>
        </table>
      </div>
      <ul className="md:hidden" aria-label="SONORA members">
        {rows.map((user) => (
          <UserCard key={user.id} user={user} now={now} />
        ))}
      </ul>
    </>
  );
}
