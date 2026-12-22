/**
 * The directory's filters, kept in the address of the page (so a view can be shared, the back button works and nothing is
 * loaded that was not asked for). Pure: every case is tested.
 */
import { ASSIGNABLE_ROLES } from "./permissions";
import type { AccountState, RoleFilter, Verification } from "./types";

export const STATUS_FILTERS: readonly AccountState[] = ["active", "suspended", "deactivated"];
export const ROLE_FILTERS: readonly RoleFilter[] = ["member", ...ASSIGNABLE_ROLES];
export const VERIFIED_FILTERS: readonly Verification[] = ["verified", "unverified", "na"];
export const REGISTERED_PRESETS = ["today", "7d", "30d", "custom"] as const;
export type RegisteredPreset = (typeof REGISTERED_PRESETS)[number];
export const SORTS = ["registered", "name", "username", "last_active"] as const;
export type Sort = (typeof SORTS)[number];
export const PAGE_SIZES = [10, 25, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = 25;
export const MAX_SEARCH = 100;

export interface UserFilters {
  readonly q: string;
  readonly status: AccountState | null;
  readonly role: RoleFilter | null;
  readonly verified: Verification | null;
  readonly registered: RegisteredPreset | null;
  /** Inclusive UTC dates (YYYY-MM-DD), already worked out from a preset. */
  readonly from: string | null;
  readonly to: string | null;
  readonly sort: Sort;
  readonly dir: "asc" | "desc";
  readonly page: number;
  readonly size: number;
}

type Params = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value);
const oneOf = <T extends string>(value: string | undefined, allowed: readonly T[]): T | null => (value !== undefined && (allowed as readonly string[]).includes(value) ? (value as T) : null);

/** A real calendar date written YYYY-MM-DD, or null. */
export function validDate(value: string | undefined | null): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value ? null : value;
}

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The dates a preset means, today being the UTC day of `nowMs`. */
export function presetRange(preset: RegisteredPreset, nowMs: number): { from: string; to: string } | null {
  const today = day(nowMs);
  if (preset === "today") return { from: today, to: today };
  if (preset === "7d") return { from: day(nowMs - 6 * 86_400_000), to: today };
  if (preset === "30d") return { from: day(nowMs - 29 * 86_400_000), to: today };
  return null;
}

export function parseUserFilters(params: Params, nowMs: number): UserFilters {
  const q = (first(params.q) ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, MAX_SEARCH);
  const registered = oneOf(first(params.registered), REGISTERED_PRESETS);
  let from: string | null = null;
  let to: string | null = null;
  if (registered === "custom") {
    from = validDate(first(params.from));
    to = validDate(first(params.to));
    if (from && to && from > to) [from, to] = [to, from];
  } else if (registered) {
    const range = presetRange(registered, nowMs)!;
    from = range.from;
    to = range.to;
  }
  const size = Number(first(params.size));
  const page = Number(first(params.page));
  return {
    q,
    status: oneOf(first(params.status), STATUS_FILTERS),
    role: oneOf(first(params.role), ROLE_FILTERS),
    verified: oneOf(first(params.verified), VERIFIED_FILTERS),
    registered: registered === "custom" && !from && !to ? null : registered,
    from,
    to,
    sort: oneOf(first(params.sort), SORTS) ?? "registered",
    dir: first(params.dir) === "asc" ? "asc" : "desc",
    page: Number.isInteger(page) && page >= 1 && page <= 100_000 ? page : 1,
    size: (PAGE_SIZES as readonly number[]).includes(size) ? size : DEFAULT_PAGE_SIZE,
  };
}

/** The address for a set of filters. Anything at its default is left out, so the plain page has a plain address. */
export function userFiltersQuery(filters: UserFilters, override: Partial<UserFilters> = {}): string {
  const f = { ...filters, ...override };
  const out = new URLSearchParams();
  if (f.q) out.set("q", f.q);
  if (f.status) out.set("status", f.status);
  if (f.role) out.set("role", f.role);
  if (f.verified) out.set("verified", f.verified);
  if (f.registered) {
    out.set("registered", f.registered);
    if (f.registered === "custom") {
      if (f.from) out.set("from", f.from);
      if (f.to) out.set("to", f.to);
    }
  }
  if (f.sort !== "registered") out.set("sort", f.sort);
  if (f.dir !== "desc") out.set("dir", f.dir);
  if (f.page > 1) out.set("page", String(f.page));
  if (f.size !== DEFAULT_PAGE_SIZE) out.set("size", String(f.size));
  return out.toString();
}

/** Anything narrowing the list (sorting and paging do not count). */
export function hasActiveFilters(f: UserFilters): boolean {
  return Boolean(f.q || f.status || f.role || f.verified || f.registered);
}

export const NO_FILTERS = (f: UserFilters): UserFilters => ({ ...f, q: "", status: null, role: null, verified: null, registered: null, from: null, to: null, page: 1 });

/** The arguments for the database's list and export functions. */
export function filterArgs(f: UserFilters): Record<string, unknown> {
  return {
    p_search: f.q || null,
    p_status: f.status,
    p_role: f.role,
    p_verified: f.verified,
    p_from: f.from,
    p_to: f.to,
    p_sort: f.sort,
    p_dir: f.dir,
  };
}
