import "server-only";

/**
 * What user management asks the database, as the signed-in administrator. Every question goes through one of migration 26's
 * functions, which check the person's role and rank again; nothing here reads a table directly and nothing uses an elevated key.
 */
import { ask } from "../data";
import type { Loaded } from "../overview/types";
import { filterArgs, type UserFilters } from "./filters";
import { parseDetail, parseHistory, parseInsights, parseNote, parseSummary, parseUserRow } from "./shape";
import type { AdminNote, HistoryItem, UserDetail, UserPage, UsersInsights, UsersSummary } from "./types";

/** The server's clock, asked outside a page so the page itself stays free of clock reads. */
export const serverNow = (): number => Date.now();

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function loadUserPage(filters: UserFilters): Promise<Loaded<UserPage>> {
  return ask("admin_users_list", { ...filterArgs(filters), p_limit: filters.size, p_offset: (filters.page - 1) * filters.size }, (value) => {
    if (!Array.isArray(value)) return null;
    const parsed = value.map(parseUserRow);
    if (parsed.some((entry) => entry === null)) return null;
    const entries = parsed as NonNullable<(typeof parsed)[number]>[];
    return { rows: entries.map((entry) => entry.row), total: entries[0]?.total ?? 0 };
  });
}

export function loadUsersSummary(): Promise<Loaded<UsersSummary>> {
  return ask("admin_users_summary", undefined, parseSummary);
}

export function loadUsersInsights(range: "24h" | "7d" | "30d" | "90d"): Promise<Loaded<UsersInsights>> {
  return ask("admin_users_insights", { p_range: range }, parseInsights);
}

export function loadUserDetail(id: string): Promise<Loaded<UserDetail>> {
  if (!UUID.test(id)) return Promise.resolve({ ok: false, reason: "That is not a valid account." });
  return ask("admin_user_detail", { p_user: id }, parseDetail);
}

export function loadUserHistory(id: string): Promise<Loaded<HistoryItem[]>> {
  return ask("admin_user_history", { p_user: id, p_limit: 50 }, (value) => {
    if (!Array.isArray(value)) return null;
    const items = value.map(parseHistory);
    return items.some((item) => item === null) ? null : (items as HistoryItem[]);
  });
}

export function loadUserNotes(id: string): Promise<Loaded<AdminNote[]>> {
  return ask("admin_user_notes", { p_user: id }, (value) => {
    if (!Array.isArray(value)) return null;
    const items = value.map(parseNote);
    return items.some((item) => item === null) ? null : (items as AdminNote[]);
  });
}
