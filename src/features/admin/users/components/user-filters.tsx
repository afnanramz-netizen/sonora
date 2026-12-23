"use client";

import { ArrowDownUp, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition, type ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

import { ROLE_ENTRIES } from "../labels";
import { hasActiveFilters, NO_FILTERS, PAGE_SIZES, REGISTERED_PRESETS, ROLE_FILTERS, SORTS, STATUS_FILTERS, VERIFIED_FILTERS, userFiltersQuery, type UserFilters as Filters } from "../filters";
import { UserSearch } from "./user-search";

const STATUS_LABEL: Record<string, string> = { active: "Active", suspended: "Suspended", deactivated: "Deactivated" };
const VERIFIED_LABEL: Record<string, string> = { verified: "Verified", unverified: "Unverified", na: "Not applicable" };
const REGISTERED_LABEL: Record<string, string> = { today: "Today", "7d": "Last 7 days", "30d": "Last 30 days", custom: "Custom range" };
const SORT_LABEL: Record<string, string> = { registered: "Registration date", name: "Name (A to Z)", username: "Username", last_active: "Last active" };

function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("block min-w-0", className)}>
      <span className="mb-1 block text-xs font-medium text-[var(--cr-faint)]">{label}</span>
      {children}
    </label>
  );
}
const select = "cr-input !min-h-10 text-sm";

/** What the order button does, in the words that fit what is being sorted. */
function orderWords(f: Filters): string {
  const byWord = f.sort === "name" || f.sort === "username";
  if (byWord) return f.dir === "asc" ? "A to Z" : "Z to A";
  return f.dir === "desc" ? "Newest first" : "Oldest first";
}

/**
 * Search, filters, sorting and page size. Every change goes into the page's address and the SERVER answers: the
 * directory is never loaded into the browser. "Reset" clears the filters and keeps how the list is sorted.
 */
export function UserFilters({ filters, basePath, canEmail }: { filters: Filters; basePath: string; canEmail: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = (change: Partial<Filters>) => {
    const query = userFiltersQuery(filters, { page: 1, ...change });
    start(() => router.replace(query ? `${basePath}?${query}` : basePath, { scroll: false }));
  };
  const resetQuery = userFiltersQuery(NO_FILTERS(filters));
  const active = hasActiveFilters(filters);

  return (
    <section aria-label="Search and filters" aria-busy={pending} className={cn("cr-card p-4 transition-opacity", pending && "opacity-70")}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-12">
        <div className="sm:col-span-2 lg:col-span-4">
          <span className="mb-1 block text-xs font-medium text-[var(--cr-faint)]">Search</span>
          <UserSearch key={filters.q} initial={filters.q} canEmail={canEmail} onSearch={(q) => go({ q })} />
        </div>
        <Field label="Account status" className="lg:col-span-2">
          <select className={select} value={filters.status ?? ""} onChange={(event) => go({ status: (event.target.value || null) as Filters["status"] })}>
            <option value="">All statuses</option>
            {STATUS_FILTERS.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Role" className="lg:col-span-2">
          <select className={select} value={filters.role ?? ""} onChange={(event) => go({ role: (event.target.value || null) as Filters["role"] })}>
            <option value="">All roles</option>
            {ROLE_FILTERS.map((r) => (
              <option key={r} value={r}>
                {ROLE_ENTRIES[r]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Verification" className="lg:col-span-2">
          <select className={select} value={filters.verified ?? ""} onChange={(event) => go({ verified: (event.target.value || null) as Filters["verified"] })}>
            <option value="">Any</option>
            {VERIFIED_FILTERS.map((v) => (
              <option key={v} value={v}>
                {VERIFIED_LABEL[v]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Registered" className="lg:col-span-2">
          <select className={select} value={filters.registered ?? ""} onChange={(event) => go({ registered: (event.target.value || null) as Filters["registered"], from: null, to: null })}>
            <option value="">Any time</option>
            {REGISTERED_PRESETS.map((p) => (
              <option key={p} value={p}>
                {REGISTERED_LABEL[p]}
              </option>
            ))}
          </select>
        </Field>

        {filters.registered === "custom" ? (
          <>
            <Field label="From (UTC date)" className="lg:col-span-3">
              <input type="date" className={select} value={filters.from ?? ""} max={filters.to ?? undefined} onChange={(event) => go({ from: event.target.value || null })} />
            </Field>
            <Field label="To (UTC date)" className="lg:col-span-3">
              <input type="date" className={select} value={filters.to ?? ""} min={filters.from ?? undefined} onChange={(event) => go({ to: event.target.value || null })} />
            </Field>
          </>
        ) : null}

        <Field label="Sort by" className="lg:col-span-4">
          <div className="flex gap-2">
            <select className={cn(select, "min-w-0 flex-1")} value={filters.sort} onChange={(event) => go({ sort: event.target.value as Filters["sort"], dir: event.target.value === "name" || event.target.value === "username" ? "asc" : "desc" })}>
              {SORTS.map((s) => (
                <option key={s} value={s}>
                  {SORT_LABEL[s]}
                </option>
              ))}
            </select>
            <button type="button" className="cr-btn !px-3" data-tone="secondary" aria-label={`Order: ${filters.dir === "asc" ? "ascending" : "descending"}. Press to reverse.`} onClick={() => go({ dir: filters.dir === "asc" ? "desc" : "asc" })}>
              <ArrowDownUp className="size-4" aria-hidden="true" />
              <span className="text-xs whitespace-nowrap">{orderWords(filters)}</span>
            </button>
          </div>
        </Field>
        <Field label="Rows per page" className="lg:col-span-2">
          <select className={select} value={filters.size} onChange={(event) => go({ size: Number(event.target.value) })}>
            {PAGE_SIZES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </Field>
        <div className="flex items-end lg:col-span-2">
          {active ? (
            <Link href={resetQuery ? `${basePath}?${resetQuery}` : basePath} replace scroll={false} className="cr-btn w-full" data-tone="ghost">
              <RotateCcw className="size-4" aria-hidden="true" /> Reset all filters
            </Link>
          ) : null}
        </div>
      </div>
    </section>
  );
}
