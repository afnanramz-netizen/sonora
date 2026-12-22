import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { UserAccountHistory } from "@/features/admin/users/components/user-account-history";
import { UserActivityPanel } from "@/features/admin/users/components/user-activity-panel";
import { UserEmptyState } from "@/features/admin/users/components/user-empty-state";
import { UserPagination } from "@/features/admin/users/components/user-pagination";
import { UserProfileHeader } from "@/features/admin/users/components/user-profile-header";
import { UserProfileInformation } from "@/features/admin/users/components/user-profile-information";
import { UserRoleBadge, UserStatusBadge } from "@/features/admin/users/components/user-status-badge";
import { UserTable, type UserRowView } from "@/features/admin/users/components/user-table";
import { parseUserFilters } from "@/features/admin/users/filters";
import type { HistoryItem, UserDetail } from "@/features/admin/users/types";

const html = (element: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(element);
const NOW = Date.parse("2026-12-21T12:00:00Z");
const filters = parseUserFilters({}, NOW);

const row = (patch: Partial<UserRowView> = {}): UserRowView => ({ id: "11111111-1111-1111-1111-111111111111", username: "mira", name: "Mira Vale", avatarPath: null, avatarUrl: null, email: "mira@example.com", status: "active", statusUntil: null, role: null, verified: true, createdAt: "2026-12-01T10:00:00Z", lastActive: "2026-12-21T11:00:00Z", ...patch });
const detail = (patch: Partial<UserDetail> = {}): UserDetail => ({
  viewerRole: "support", id: "11111111-1111-1111-1111-111111111111", username: "mira", name: "Mira Vale", avatarPath: null, bio: "Loves jazz", createdAt: "2026-12-01T10:00:00Z", profileUpdatedAt: "2026-12-05T10:00:00Z",
  email: "mira@example.com", emailVisible: true, verified: true, lastSignInAt: "2026-12-20T10:00:00Z", lastSeenAt: null,
  status: { state: "active", until: null, reason: null, since: null, by: null }, role: null,
  activity: { listeningSessions: 3, listeningMinutes: 95, lastListenedAt: "2026-12-19T10:00:00Z", songsListened: 5, roomsHosted: 1, roomsJoined: 2, playlists: 2, songsLiked: 4, friends: 1, followers: 2, following: 3, messagesSent: 10 },
  recent: [{ kind: "room_created", at: "2026-12-19T10:00:00Z", label: "Jazz night", isPrivate: false, minutes: null }, { kind: "room_joined", at: "2026-12-18T10:00:00Z", label: null, isPrivate: true, minutes: null }, { kind: "listened", at: "2026-12-17T10:00:00Z", label: null, isPrivate: false, minutes: 20 }],
  recordsVisible: true,
  counts: { warnings: 0, suspensions: 0, notes: 0 }, ...patch,
});

describe("the directory table", () => {
  it("shows a person once as a table row and once as a phone card, with the columns the brief names", () => {
    const out = html(createElement(UserTable, { rows: [row()], filters, basePath: "/admin/users", now: NOW }));
    for (const heading of ["Picture", "Name", "Username", "Email", "Status", "Registered", "Last active", "Role", "Actions"]) expect(out).toContain(heading);
    expect(out.match(/Mira Vale/g)!.length).toBeGreaterThanOrEqual(2);
    expect(out).toContain('href="/admin/users/11111111-1111-1111-1111-111111111111"');
    expect(out).toContain("1 h ago");
    expect(out).toContain("1 Dec 2026");
  });

  it("shows no e-mail where the role has none, and says 'Not seen' for someone never seen", () => {
    const out = html(createElement(UserTable, { rows: [row({ email: null, lastActive: null })], filters, basePath: "/admin/users", now: NOW }));
    expect(out).not.toContain("@example.com");
    expect(out).toContain("Not seen");
  });

  it("makes the sortable headings links that reverse the order and say which way the list runs", () => {
    const sortedByName = parseUserFilters({ sort: "name", dir: "asc" }, NOW);
    const out = html(createElement(UserTable, { rows: [row()], filters: sortedByName, basePath: "/admin/users", now: NOW }));
    expect(out).toContain('aria-sort="ascending"');
    // The way back from A-to-Z is Z-to-A, which is the default direction, so the address says only "sort=name".
    expect(out).toMatch(/href="\/admin\/users\?sort=name"/);
    expect(out).toContain("sort=username");
    expect(out).toContain('aria-sort="none"');
  });

  it("escapes what a member typed as their name (a name is text, never markup)", () => {
    const out = html(createElement(UserTable, { rows: [row({ name: "<img src=x onerror=alert(1)>" })], filters, basePath: "/admin/users", now: NOW }));
    expect(out).not.toContain("<img src=x");
    expect(out).toContain("&lt;img src=x");
  });
});

describe("badges, paging and empty states", () => {
  it("name every state in words, with the end date of a suspension when asked", () => {
    expect(html(createElement(UserStatusBadge, { state: "active" }))).toContain("Active");
    expect(html(createElement(UserStatusBadge, { state: "suspended", until: "2026-12-28T00:00:00Z", withDate: true }))).toContain("Suspended until 28 Dec 2026");
    expect(html(createElement(UserStatusBadge, { state: "deactivated" }))).toContain("Deactivated");
    expect(html(createElement(UserRoleBadge, { role: null }))).toContain("Member");
    expect(html(createElement(UserRoleBadge, { role: "content_manager" }))).toContain("Content manager");
  });

  it("pages by link, with the range and no previous page on the first", () => {
    const out = html(createElement(UserPagination, { filters: parseUserFilters({ size: "10" }, NOW), total: 42, basePath: "/admin/users" }));
    expect(out).toContain("1–10 of 42");
    expect(out).toContain("Page 1 of 5");
    expect(out).toContain('aria-label="Next page"');
    expect(out).toContain("page=2");
    expect(out).not.toContain('aria-label="Previous page"');
    expect(html(createElement(UserPagination, { filters: parseUserFilters({ page: "5", size: "10" }, NOW), total: 42, basePath: "/admin/users" }))).toContain("41–42 of 42");
    expect(html(createElement(UserPagination, { filters: filters, total: 0, basePath: "/admin/users" }))).toContain("No members");
  });

  it("says why the list is empty, and offers the way back only when filters caused it", () => {
    const filtered = html(createElement(UserEmptyState, { filtered: true, resetHref: "/admin/users" }));
    expect(filtered).toContain("No member matches these filters");
    expect(filtered).toContain("Reset all filters");
    const none = html(createElement(UserEmptyState, { filtered: false, resetHref: "/admin/users" }));
    expect(none).toContain("There are no members yet");
    expect(none).not.toContain("Reset");
  });
});

describe("a member's profile", () => {
  it("shows an e-mail address only to a role allowed to see one, and says so when it is hidden", () => {
    expect(html(createElement(UserProfileInformation, { detail: detail() }))).toContain("mira@example.com");
    const hidden = html(createElement(UserProfileInformation, { detail: detail({ email: null, emailVisible: false }) }));
    expect(hidden).not.toContain("@example.com");
    expect(hidden).toContain("Hidden for your role");
    const header = html(createElement(UserProfileHeader, { detail: detail({ email: null, emailVisible: false }), avatarUrl: null }));
    expect(header).not.toContain("@example.com");
    expect(header).toContain("Mira Vale");
  });

  it("says that the activity is what was RECORDED, and never names a private room", () => {
    const out = html(createElement(UserActivityPanel, { detail: detail() }));
    expect(out).toContain("Jazz night");
    expect(out).toContain("(private)");
    expect(out).toContain("for 20 min");
    expect(out).toContain("leaves no record");
    expect(out).toContain("1 h 35 min");
    expect(out).toContain("A count only; messages are never shown here");
  });

  it("history lists only what was recorded, newest first, with who and why, and always the creation", () => {
    const items: HistoryItem[] = [
      { id: 3, kind: "warned", category: "spam", reason: "Posted the same link in six rooms", metadata: {}, actorName: "Kai", actorRole: "moderator", at: "2026-12-10T10:00:00Z" },
      { id: 2, kind: "suspended", category: null, reason: "Repeated spam", metadata: { days: 7 }, actorName: null, actorRole: null, at: "2026-12-09T10:00:00Z" },
      { id: 1, kind: "role_changed", category: null, reason: "Joined the team", metadata: { from: null, to: "support" }, actorName: "Ana", actorRole: "super_admin", at: "2026-12-08T10:00:00Z" },
    ];
    const out = html(createElement(UserAccountHistory, { detail: detail(), items }));
    expect(out).toContain("Warning: Spam");
    expect(out).toContain("by Kai (Moderator)");
    expect(out).toContain("Suspended for 7 days");
    expect(out).toContain("an administrator who has since left");
    expect(out).toContain("Role changed from Regular member to Support");
    expect(out).toContain("Account created");
    expect(out.indexOf("Warning: Spam")).toBeLessThan(out.indexOf("Account created"));
    expect(out).not.toContain("No warnings, restrictions or role changes");
    const empty = html(createElement(UserAccountHistory, { detail: detail(), items: [] }));
    expect(empty).toContain("No warnings, restrictions or role changes have been recorded.");
    expect(empty).toContain("Account created");
  });

  it("a person's own words are text: a bio with markup in it is shown, not run", () => {
    const out = html(createElement(UserProfileInformation, { detail: detail({ bio: "<script>alert(1)</script>" }) }));
    expect(out).not.toContain("<script>");
    expect(out).toContain("&lt;script&gt;");
  });
});
