import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { ADMIN_ROLES, PERMISSIONS, can, type AdminRole } from "@/features/admin/roles";
import { csvCell, csvRow, exportCsv, EXPORT_HEADER } from "@/features/admin/users/csv";
import { friendlyDbError } from "@/features/admin/users/errors";
import { NO_FILTERS, PAGE_SIZES, filterArgs, hasActiveFilters, parseUserFilters, presetRange, userFiltersQuery, validDate } from "@/features/admin/users/filters";
import { refuseAction } from "@/features/admin/users/gate";
import { ASSIGNABLE_ROLES, availableActions, mayActOn, rankOf, roleChangeProblem } from "@/features/admin/users/permissions";
import { parseDetail, parseHistory, parseInsights, parseNote, parseSummary, parseUserRow } from "@/features/admin/users/shape";

const NOW = Date.parse("2026-12-21T12:00:00Z");

describe("the filters in the address", () => {
  it("start with sensible defaults, newest first, 25 to a page", () => {
    const f = parseUserFilters({}, NOW);
    expect(f).toMatchObject({ q: "", status: null, role: null, verified: null, registered: null, sort: "registered", dir: "desc", page: 1, size: 25 });
    expect(hasActiveFilters(f)).toBe(false);
    expect(userFiltersQuery(f)).toBe("");
  });

  it("read what is valid and ignore the rest, so a doctored address cannot reach the database", () => {
    const f = parseUserFilters({ status: "banned", role: "owner", verified: "maybe", sort: "email", dir: "sideways", page: "-4", size: "9999", registered: "forever", q: "  ann\u0000e  " }, NOW);
    expect(f).toMatchObject({ status: null, role: null, verified: null, sort: "registered", dir: "desc", page: 1, size: 25, registered: null, q: "ann e" });
    expect(parseUserFilters({ page: "2.5" }, NOW).page).toBe(1);
    expect(parseUserFilters({ page: "300000" }, NOW).page).toBe(1);
    expect(parseUserFilters({ q: "x".repeat(300) }, NOW).q).toHaveLength(100);
    expect(parseUserFilters({ q: ["first", "second"] }, NOW).q).toBe("first");
  });

  it("accept every real value", () => {
    const f = parseUserFilters({ status: "suspended", role: "moderator", verified: "unverified", sort: "last_active", dir: "asc", page: "3", size: "50" }, NOW);
    expect(f).toMatchObject({ status: "suspended", role: "moderator", verified: "unverified", sort: "last_active", dir: "asc", page: 3, size: 50 });
    for (const size of PAGE_SIZES) expect(parseUserFilters({ size: String(size) }, NOW).size).toBe(size);
  });

  it("turn a registration preset into UTC dates", () => {
    expect(presetRange("today", NOW)).toEqual({ from: "2026-12-21", to: "2026-12-21" });
    expect(presetRange("7d", NOW)).toEqual({ from: "2026-12-15", to: "2026-12-21" });
    expect(presetRange("30d", NOW)).toEqual({ from: "2026-11-22", to: "2026-12-21" });
    expect(presetRange("custom", NOW)).toBeNull();
    expect(parseUserFilters({ registered: "7d" }, NOW)).toMatchObject({ from: "2026-12-15", to: "2026-12-21" });
  });

  it("check a custom range: real dates only, in order, and a custom range with no dates is no filter", () => {
    expect(parseUserFilters({ registered: "custom", from: "2026-12-01", to: "2026-12-10" }, NOW)).toMatchObject({ from: "2026-12-01", to: "2026-12-10" });
    expect(parseUserFilters({ registered: "custom", from: "2026-12-10", to: "2026-12-01" }, NOW)).toMatchObject({ from: "2026-12-01", to: "2026-12-10" });
    expect(parseUserFilters({ registered: "custom", from: "2026-02-30", to: "x" }, NOW)).toMatchObject({ registered: null, from: null, to: null });
    expect(parseUserFilters({ registered: "custom", from: "2026-12-01" }, NOW)).toMatchObject({ from: "2026-12-01", to: null });
    expect(validDate("2026-02-29")).toBeNull();
    expect(validDate("2028-02-29")).toBe("2028-02-29");
    expect(validDate("2026-1-1")).toBeNull();
  });

  it("round trip through the address, leaving out whatever is at its default", () => {
    const f = parseUserFilters({ q: "ann", status: "active", sort: "name", dir: "asc", page: "2", size: "10", registered: "custom", from: "2026-12-01", to: "2026-12-05" }, NOW);
    const again = parseUserFilters(Object.fromEntries(new URLSearchParams(userFiltersQuery(f))), NOW);
    expect(again).toEqual(f);
    expect(userFiltersQuery(f, { page: 1 })).not.toContain("page=");
    expect(userFiltersQuery(parseUserFilters({ registered: "7d" }, NOW))).toBe("registered=7d");
  });

  it("reset clears the filters but keeps how the list is sorted", () => {
    const f = parseUserFilters({ q: "x", status: "suspended", sort: "name", dir: "asc", page: "4", size: "50" }, NOW);
    const cleared = NO_FILTERS(f);
    expect(hasActiveFilters(cleared)).toBe(false);
    expect(cleared).toMatchObject({ sort: "name", dir: "asc", size: 50, page: 1 });
  });

  it("become the database's arguments, and nothing else", () => {
    const f = parseUserFilters({ q: "ann", status: "active", role: "member", verified: "na", registered: "today" }, NOW);
    expect(filterArgs(f)).toEqual({ p_search: "ann", p_status: "active", p_role: "member", p_verified: "na", p_from: "2026-12-21", p_to: "2026-12-21", p_sort: "registered", p_dir: "desc" });
    expect(Object.keys(filterArgs(parseUserFilters({}, NOW)))).toHaveLength(8);
    expect(filterArgs(parseUserFilters({}, NOW)).p_search).toBeNull();
  });
});

describe("the CSV export", () => {
  it("makes every formula harmless, whatever it starts with", () => {
    for (const evil of ["=HYPERLINK(\"http://x\",\"y\")", "+1+1", "-2+3", "@SUM(A1)", "\t=1+1", "\r=1+1", "=cmd|' /C calc'!A0"]) {
      const cell = csvCell(evil);
      expect(cell.replace(/^"/, "").startsWith("'"), JSON.stringify(evil)).toBe(true);
    }
    expect(csvCell("Mira Vale")).toBe("Mira Vale");
    expect(csvCell("2026-12-21T12:00:00Z")).toBe("2026-12-21T12:00:00Z");
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
  });

  it("quotes commas and quotation marks, and flattens line breaks", () => {
    expect(csvCell('Smith, "Bob"')).toBe('"Smith, ""Bob"""');
    expect(csvCell("two\nlines\r\nhere")).toBe("two lines here");
    expect(csvRow(["a", "b,c", 3])).toBe('a,"b,c",3');
  });

  it("writes only the columns the database function returns, with a header and a byte-order mark", () => {
    const csv = exportCsv([
      { user_id: "11111111-1111-1111-1111-111111111111", username: "mira", display_name: "=1+1", email: "mira@example.com", status: "active", role: null, verified: true, created_at: "2026-12-01T00:00:00Z", last_active: null },
      { user_id: "22222222-2222-2222-2222-222222222222", username: "kai", display_name: "Kai", email: null, status: "suspended", role: "moderator", verified: null, created_at: "2026-12-02T00:00:00Z", last_active: "2026-12-20T10:00:00Z" },
    ]);
    const lines = csv.replace(/^\uFEFF/, "").trim().split("\r\n");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(lines[0]).toBe(EXPORT_HEADER.join(","));
    expect(lines[1]).toBe("11111111-1111-1111-1111-111111111111,'=1+1,mira,mira@example.com,active,member,yes,2026-12-01T00:00:00Z,");
    expect(lines[2]).toContain("kai,,suspended,moderator,n/a");
    expect(lines).toHaveLength(3);
    expect(EXPORT_HEADER.join(" ").toLowerCase()).not.toMatch(/password|token|secret|session|ip/);
  });
});

describe("the rules for who may act on whom", () => {
  it("rank: only on someone lower, never on yourself, and a super admin may act on another super admin", () => {
    expect(rankOf(null)).toBe(0);
    expect(rankOf("super_admin")).toBeGreaterThan(rankOf("admin"));
    for (const actor of ADMIN_ROLES) expect(mayActOn(actor, null, true)).toBe(false);
    expect(mayActOn("moderator", null, false)).toBe(true);
    expect(mayActOn("moderator", "moderator", false)).toBe(false);
    expect(mayActOn("moderator", "admin", false)).toBe(false);
    expect(mayActOn("admin", "moderator", false)).toBe(true);
    expect(mayActOn("admin", "admin", false)).toBe(false);
    expect(mayActOn("admin", "super_admin", false)).toBe(false);
    expect(mayActOn("super_admin", "super_admin", false)).toBe(true);
    expect(mayActOn("super_admin", "super_admin", true)).toBe(false);
  });

  it("role changes: an admin only moves people among the three lower roles, nobody changes their own, and not everyone may change roles", () => {
    expect(roleChangeProblem("admin", null, "moderator", false)).toBeNull();
    expect(roleChangeProblem("admin", "support", "content_manager", false)).toBeNull();
    expect(roleChangeProblem("admin", null, "admin", false)).toMatch(/super admin/i);
    expect(roleChangeProblem("admin", "admin", null, false)).toMatch(/super admin/i);
    expect(roleChangeProblem("admin", "super_admin", "admin", false)).toMatch(/super admin/i);
    expect(roleChangeProblem("super_admin", null, "super_admin", false)).toBeNull();
    expect(roleChangeProblem("super_admin", "admin", "admin", false)).toMatch(/already/i);
    expect(roleChangeProblem("super_admin", null, "admin", true)).toMatch(/own role/i);
    for (const actor of ["moderator", "content_manager", "support"] as AdminRole[]) expect(roleChangeProblem(actor, null, "support", false)).toMatch(/cannot change roles/i);
    expect(ASSIGNABLE_ROLES).toEqual(ADMIN_ROLES);
  });

  it("offers each administrator only the actions that would be allowed", () => {
    const member = { role: null, state: "active", isSelf: false } as const;
    expect(availableActions("support", member)).toEqual([]);
    expect(availableActions("content_manager", member)).toEqual([]);
    expect(availableActions("moderator", member)).toEqual(["warn", "suspend"]);
    expect(availableActions("admin", member)).toEqual(["warn", "suspend", "deactivate", "role"]);
    expect(availableActions("super_admin", member)).toEqual(["warn", "suspend", "deactivate", "role"]);
    expect(availableActions("moderator", { role: null, state: "suspended", isSelf: false })).toEqual(["warn", "suspend", "restore"]);
    expect(availableActions("admin", { role: null, state: "deactivated", isSelf: false })).toEqual(["warn", "reactivate", "role"]);
    expect(availableActions("admin", { role: "admin", state: "active", isSelf: false })).toEqual([]);
    expect(availableActions("super_admin", { role: "admin", state: "active", isSelf: false })).toEqual(["warn", "suspend", "deactivate", "role"]);
    expect(availableActions("super_admin", { role: "super_admin", state: "active", isSelf: true })).toEqual([]);
  });

  it("the permission table: who sees the directory, e-mail addresses, and may export", () => {
    const who = (permission: keyof typeof PERMISSIONS) => ADMIN_ROLES.filter((role) => can(role, permission));
    expect(who("users.view")).toEqual(["super_admin", "admin", "moderator", "support"]);
    expect(who("users.email")).toEqual(["super_admin", "admin", "support"]);
    expect(who("users.export")).toEqual(["super_admin", "admin"]);
    expect(who("users.deactivate")).toEqual(["super_admin", "admin"]);
    expect(who("users.roles")).toEqual(["super_admin", "admin"]);
    expect(who("users.suspend")).toEqual(["super_admin", "admin", "moderator"]);
    expect(who("users.warn")).toEqual(["super_admin", "admin", "moderator"]);
    expect(who("roles.manage")).toEqual(["super_admin"]);
  });

  it("every action refuses a stranger, a non-administrator and a role without the permission before anything else happens", () => {
    expect(refuseAction({ kind: "signed_out" }, "users.suspend")).toMatchObject({ ok: false, error: { code: "unauthenticated" } });
    expect(refuseAction({ kind: "not_admin" }, "users.suspend")).toMatchObject({ ok: false, error: { code: "forbidden" } });
    expect(refuseAction({ kind: "not_set_up" }, "users.suspend")).not.toBeNull();
    expect(refuseAction({ kind: "admin", role: "support" }, "users.suspend")).toMatchObject({ ok: false, error: { code: "forbidden" } });
    expect(refuseAction({ kind: "admin", role: "moderator" }, "users.suspend")).toBeNull();
    expect(refuseAction({ kind: "admin", role: "moderator" }, "users.deactivate")).not.toBeNull();
  });
});

describe("the database's words, made plain", () => {
  it("knows every refusal the database gives, and shows none of its own text", () => {
    for (const message of ["not_allowed", "not_allowed_on_target", "own_account", "last_super_admin", "invalid_text", "invalid_days", "invalid_category", "invalid_role", "not_found", "not_restricted", "already_deactivated", "target_restricted", "no_change"]) {
      const out = friendlyDbError({ message });
      expect(out.message, message).not.toContain("_");
      expect(out.message.length).toBeGreaterThan(10);
    }
    expect(friendlyDbError({ message: "relation \"public.secrets\" does not exist", code: "42P01" }).message).not.toContain("secrets");
    expect(friendlyDbError({ message: "x", code: "PGRST202" }).message).toMatch(/migration/i);
    expect(friendlyDbError(null).code).toBe("unavailable");
  });
});

describe("reading the database's answers", () => {
  const row = { user_id: "u1", username: "mira", display_name: "Mira", avatar_path: null, email: null, status: "active", status_until: null, role: null, verified: null, created_at: "2026-12-01T00:00:00Z", last_active: null, total_count: 7 };
  it("accepts a user row and refuses a doctored one", () => {
    expect(parseUserRow(row)).toMatchObject({ total: 7, row: { id: "u1", name: "Mira", status: "active", role: null, verified: null } });
    expect(parseUserRow({ ...row, status: "banned" })).toBeNull();
    expect(parseUserRow({ ...row, role: "owner" })).toBeNull();
    expect(parseUserRow({ ...row, verified: "yes" })).toBeNull();
    expect(parseUserRow({ ...row, total_count: "many" })).toBeNull();
    expect(parseUserRow({ ...row, created_at: "someday" })).toBeNull();
    expect(parseUserRow(null)).toBeNull();
  });
  it("reads the six numbers and refuses a missing one rather than showing zero", () => {
    const s = { generated_at: "2026-12-21T12:00:00Z", total: 9, active_30d: 5, new_today: 1, new_month: 4, suspended: 1, deactivated: 0, verified: 8, with_email: 9 };
    expect(parseSummary(s)).toMatchObject({ total: 9, active30d: 5, newToday: 1, withEmail: 9 });
    expect(parseSummary({ ...s, verified: undefined })).toBeNull();
    expect(parseSummary({ ...s, total: "x" })).toBeNull();
  });
  it("reads history, notes, insights and a profile, and refuses what it does not know", () => {
    expect(parseHistory({ id: 1, action_type: "warned", category: "spam", reason: "r", metadata: {}, actor_name: "A", actor_role: "moderator", created_at: "2026-12-01T00:00:00Z" })).toMatchObject({ kind: "warned", actorRole: "moderator" });
    expect(parseHistory({ id: 1, action_type: "banished", created_at: "2026-12-01T00:00:00Z" })).toBeNull();
    expect(parseNote({ id: "n1", note: "hello", author_name: "A", author_role: "support", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", mine: true })).toMatchObject({ mine: true, authorRole: "support" });
    expect(parseNote({ id: "n1", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" })).toBeNull();
    expect(parseInsights({ range: "1y" })).toBeNull();
    expect(parseDetail({})).toBeNull();
    expect(parseDetail(null)).toBeNull();
  });
});

describe("the code of user management", () => {
  const read = (path: string) => readFileSync(path, "utf8");
  const files = ["actions", "server", "shape", "filters", "csv", "errors", "gate", "permissions"].map((name) => `src/features/admin/users/${name}.ts`).concat(["src/app/api/v1/admin/users/export/route.ts"]);

  it("never touches the Supabase secret key, and never reads or writes a table directly", () => {
    for (const file of files) {
      expect(read(file), file).not.toMatch(/SUPABASE_SECRET_KEY|getSupabaseAdminConfig|service_role|secretKey/);
      expect(read(file), file).not.toMatch(/\.from\(/);
    }
  });
  it("never draws anything as HTML", () => {
    for (const name of ["admin-notes-panel", "user-table", "user-activity-panel", "user-account-history", "user-profile-header", "account-action-modal", "role-management-modal", "user-filters", "user-insights"]) {
      expect(read(`src/features/admin/users/components/${name}.tsx`), name).not.toMatch(/dangerouslySetInnerHTML|\.innerHTML|insertAdjacentHTML|document\.write/);
    }
  });
  it("asks who is calling before doing anything, in every action and in the export route", () => {
    for (const chunk of read("src/features/admin/users/actions.ts").split("export async function ").slice(1)) {
      expect(chunk.split("\n").slice(0, 5).join("\n")).toMatch(/getAdminVisitor\(/);
    }
    const route = read("src/app/api/v1/admin/users/export/route.ts");
    const at = (needle: string) => route.indexOf(needle);
    expect(at("isSameOriginRequest(request")).toBeGreaterThan(-1);
    expect(at("await getAdminVisitor()")).toBeGreaterThan(at("isSameOriginRequest(request"));
    expect(at("refuseAction(visitor")).toBeGreaterThan(at("await getAdminVisitor()"));
    expect(at('rpc("admin_users_export"')).toBeGreaterThan(at("refuseAction(visitor"));
    expect(route).toContain("export async function POST");
    expect(route).not.toContain("export async function GET");
  });
  it("calls only migration 26's functions for these actions", () => {
    const actions = read("src/features/admin/users/actions.ts");
    for (const fn of ["admin_user_suspend", "admin_user_restore", "admin_user_deactivate", "admin_user_warn", "admin_user_set_role", "admin_user_note_add", "admin_user_note_update", "admin_user_note_delete"]) expect(actions).toContain(`"${fn}"`);
    expect(actions).not.toMatch(/admin_set_role|admin_log_action|auth\.admin/);
  });
  it("keeps notes and history out of the person's own data download and out of every member-facing file", () => {
    const memberFiles = ["src/features/auth/actions.ts", "src/features/account/actions.ts", "src/lib/auth/session.ts"];
    for (const file of memberFiles) expect(read(file), file).not.toMatch(/user_admin_notes|user_account_actions/);
  });
});
