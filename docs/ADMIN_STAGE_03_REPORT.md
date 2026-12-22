# SONORA Control Room, Stage 03: user management

**Read next:** [production-readiness report and exact steps](ADMIN_STAGE_03_PRODUCTION_READINESS.md) · [migration 26 security review](MIGRATION_26_SECURITY_REVIEW.md) · [plan for Supabase's own account ban](ACCOUNT_BAN_INTEGRATION_PLAN.md). Where those differ from the numbers below, they are newer (they follow the independent review).

*(This file is written in two steps: the audit below was written before any code; the delivery report is added at the end.)*

## 1. Initial audit (written before implementation)

**What exists and is reused**

| Area | Found | Used for |
| --- | --- | --- |
| Accounts | `auth.users` (email, confirmation, last sign-in). No email is stored in `profiles` | email, "verified" (email confirmed), last sign-in: read only inside permission-checked database functions |
| Profiles | `public.profiles`: id, username, display_name, avatar_path, bio, cover_path, created_at, updated_at. RLS: a member reads/writes only their own row; others are read through functions | name, username, avatar, bio, registration date, "profile last updated" |
| Admin roles | `admin_roles` (one row per person, five roles), `private.admin_require(roles[])`, `admin_my_role()`, `admin_set_role()` (super admin only, never your own) | role column and filter; role changes |
| Audit log | `admin_audit_log`, written inside the database functions that change something | every Stage 03 action writes one entry in the same transaction |
| Presence and activity | `user_presence.last_seen_at` (set while the chat layer is open), `listening_sessions`, `listening_tracks`, `rooms`, `room_members`, `playlists`, `user_liked_tracks`, `messages`, `friendships`, `user_follows`; Stage 02's `private.admin_activity()` | activity counts and "last active" |
| Reports | `room_reports` only. `user_reports` / `message_reports` belong to migration 21, **not run live** | not used |
| Notifications | `notifications.kind` only allows direct messages, room messages, mentions, reactions | **a warning is recorded but never sent**: there is no kind for it |
| Account removal | `delete_my_account()` removes a person and everything that cascades from them | new tables cascade the same way, so a person who deletes their account takes their notes, history and restrictions with them |
| Migrations | 1 to 25 (21 and 22 not run live; 25 run on 2026-12-21) | Stage 03 adds migration 26 |

**What does not exist**

- No account status of any kind (no ban, suspension or deactivation, in the database or the app). Without something new, a "Suspend" button would be decoration. Stage 03 therefore adds the status **and** makes the member side of the app respect it (section on enforcement in `docs/USER_MANAGEMENT_ARCHITECTURE.md`).
- No place for administrators' notes, warnings, or a per-person history.
- No "pending" account status, so the "Pending" filter is not offered (the Verification filter covers unconfirmed email).
- Role changes could only be made by a super admin and could demote the last super admin's colleague without regard to whether the remaining one was active.

**Decisions taken from the audit**

1. Three new tables, none with any browser access (RLS on, no policy, no grant; functions only): `user_account_status` (the current restriction), `user_account_actions` (the history, which also holds warnings, so the brief's separate `user_warnings` table was not needed), `user_admin_notes`.
2. Every action is one database function that checks the caller's role and rank, validates the input, changes the data, writes the history row and the audit entry in one transaction.
3. `admin_require`, `admin_my_role` and `private.is_admin` now refuse a suspended or deactivated account, so a restricted administrator loses the Control Room at once.
4. The service key is not used anywhere; the app calls only these functions as the signed-in administrator.

## 2. What was built

**User Management** at `/admin/users` (heading, subtitle and six numbers as specified), a **member profile** at `/admin/users/[id]`,
every account action, notes, warnings, role management, filters, insights and a secure CSV export; and, so a suspension is real,
the member side now stops a suspended or deactivated account.

| Part | Where it gets its numbers / what it does |
| --- | --- |
| Total Registered Users, Active Users, New Today, New This Month, Suspended, Verified | `admin_users_summary`: counted from `profiles`, `auth.users`, `user_presence`, the recorded-activity tables and `user_account_status`. "Unavailable" with the reason if a number cannot be read. **Active** and **Last active** are floors, not totals (see the architecture note) |
| Directory | `admin_users_list`: columns avatar, name, username, e-mail (roles allowed), status, registered, last active, role, actions; server-side search (name, username, e-mail), filters (status, role, verification, registered: today / 7 days / 30 days / custom), sorting (registered, name, username, last active), page size 10/25/50/100, default 25. Only one page is ever sent to the browser. Table on a computer, cards on a phone |
| Profile | profile information, activity (listening sessions and minutes, songs, rooms created and joined, playlists, likes, friends, followers, messages **count**), recent activity (private rooms and playlists are never named), account history, notes |
| Actions | Send warning, Suspend (1 to 365 days), Restore, Deactivate, Reactivate, Change role. Each: confirmation dialog, required reason, your name and role shown, history row + audit entry in one transaction |
| Insights | registration trend, members over time, status, verification, roles, engagement (recorded activity kept apart from "seen online"), most recently active, for 24 hours / 7 / 30 / 90 days |
| Export | filtered CSV, up to 5,000 people, audit-logged, formula-safe |

Not done on purpose: sending warnings (no notification kind exists), permanent deletion, "Pending" accounts (not a SONORA state),
reading message content.

## 3. Routes, components, files

**Routes:** `/admin/users`, `/admin/users/[id]`, `/account-restricted`, `POST /api/v1/admin/users/export`.

**Components** (`src/features/admin/users/components/`): UserTable (with UserRowLine and the phone card), UserAvatar,
UserStatusBadge / UserRoleBadge, UserFilters, UserSearch, UserPagination, UserEmptyState, UserInsights, UserProfileHeader,
UserProfileInformation, UserActivityPanel, UserAccountHistory, AdminNotesPanel, AccountActionModal, RoleManagementModal,
UserActionsBar, ExportButton. Logic: `filters.ts`, `shape.ts`, `server.ts`, `actions.ts`, `permissions.ts`, `csv.ts`, `errors.ts`, `gate.ts`.

**New files:** migration 26 and its rollback; `src/features/admin/users/*`; `src/app/admin/(panel)/users/[id]/*` and `loading.tsx`;
`src/app/account-restricted/page.tsx`; `src/app/api/v1/admin/users/export/route.ts`; three documents; tests: `tests/db/user-management-migration.test.ts`,
`tests/unit/user-management.test.ts`, `tests/unit/user-management-render.test.ts`, `tests/unit/account-restriction.test.ts`.

**Changed existing files (14):** `src/lib/auth/session.ts` (the member gate), `src/features/admin/roles.ts` (the permissions and
function table), `src/app/admin/(panel)/users/page.tsx` (the placeholder became the directory), `admin-modal.tsx` (a stale "closed"
echo can no longer dismiss a dialog that was opened a moment later; this was a real bug found in testing), `data.ts` (error code
carried through; "migration missing" wording), `overview/types.ts` and `kpi-card.tsx` (a `compact` card, an optional error code),
two documents, and five tests (`rollback-rehearsal`, `route-protection`, `admin-access`, the admin browser spec, and the auth stub
which gained the `email_confirmed_at` column real Supabase has).

## 4. Database

Migration 26: three tables; 17 functions a signed-in person can call (16 new, plus Stage 01's `admin_set_role` re-created), 11 private helpers,
and four more Stage 01/02 functions re-created (`admin_require`, `admin_my_role`, `private.is_admin`, `admin_log_action`); four indexes; rollback included. **Not run on the live database.** RLS: all three tables have it on with **no policy and no grant**; a test proves a signed-in
member, an administrator and a visitor cannot read, write or delete them, and cannot call the private helpers.

## 5. Role permissions

See [USER_MANAGEMENT_PERMISSIONS.md](USER_MANAGEMENT_PERMISSIONS.md). In short: directory and profile for super admin, admin, moderator,
support (e-mail addresses for all but moderator); warn and suspend also for moderators; deactivate, change roles, export for super
admin and admin; an admin may not touch admin or super admin roles; nobody acts on themselves or on equal or higher rank; the last
active super admin is protected.

## 6. Testing: what was run

| Check | Result |
| --- | --- |
| `npm run typecheck`, `npm run lint` | 0 errors, 0 errors |
| `npm test` (unit + embedded-Postgres database) | **3,555 passed**, 154 files |
| of which new for this stage | database 29 (every function for every role, every actor/target pair against the web app's rules, the rank and last-super-admin rules, filters, sort, paging, search wildcards, counts against the rows, history, audit, notes, export, cascade on deletion, RLS); unit 25 + 11 + 9 |
| Database tests of earlier migrations (1 to 25) with migration 26 applied | all pass; rollback of 26 rehearsed (exact undo, repeatable, round trip) |
| `npm run build` (real settings) | succeeded; the local test server's address is not in it |
| `npm run e2e` (Chromium, desktop + phone) | **240 passed**, 2 skipped |
| `npm run e2e:cross` (Firefox, WebKit, WebKit phone) | **352 passed**, 11 skipped |
| In a real browser, against a **local stand-in for Supabase** (fake people, the real migrations) | signed in as super admin, moderator; directory loads server-side; search, role filter, sort links; profile; suspend (history row, audit entry, status updated); the suspended member signs in on the public page and lands on "Your account is suspended" with the end date; sign out from it; restore; note add / edit / delete (markup in a note is shown as text); role change with history; export (header, row count, formula cell made harmless, markup left as text, audit entry); export refused signed out (401), from another website (403), by GET (405); a moderator sees no e-mail address anywhere, no Export button, and only Warn and Suspend; phone layout with no sideways overflow; error and empty states |

## 7. Security checks

- **Server-side permissions:** every action and the export route check the caller's role before anything else; the database checks
  role and rank again inside each function (tests call every function as every role, as an ordinary member and as a visitor).
- **No privilege escalation:** nobody acts on themselves; rank rule; an admin cannot grant or take admin or super admin; a restricted
  account has no role; the last active super admin cannot be removed.
- **IDOR:** profile and action targets are UUIDs, validated; the database refuses unknown ones (`not_found`); permission never
  depends on a client-sent flag.
- **Input:** reasons and notes are length-checked and stripped of control characters in the app and the database; filters are
  whitelisted; search wildcards are escaped; every value goes to the database as a parameter, never as SQL text.
- **Privacy:** e-mail only for roles allowed; private rooms and playlists never named; message content never shown; notes and
  history not readable by members and not in "Download my data" (a test checks the download).
- **Secrets:** no service-role key anywhere (a test forbids it); the export has no password, token or sign-in column; the audit log
  never records search words or addresses; safe error messages (the database's own words are never shown).
- **Export:** POST only, same-site check, role check, 5,000-row cap, formula-injection guard, audit entry.

## 8. Known limitations (and what was not tested)

1. **Not tested against the live Supabase project**: migration 26 is not there yet. The directory, actions and enforcement were
   exercised against a local stand-in running the same SQL; the real Auth service, Realtime and storage were not part of that.
2. **A suspension stops SONORA's server, not Supabase itself** (details and the recommended `banned_until` follow-up in the
   architecture note). An already open session keeps what its browser holds for up to about an hour, and the gate takes up to 15
   seconds to notice a new suspension.
3. **Fail open by design** if the database cannot answer or migration 26 is missing.
4. "Last active" and "Active users" undercount people who only browse (no record exists).
5. The directory is computed in the database on each request: fine for tens of thousands of members; beyond that it needs paging by
   a cursor and a text-search index. The export is capped at 5,000 people per file.
6. Warnings are recorded but never sent to the member.
7. Not tried: a real phone, Safari on a Mac, a screen reader, a very large directory.
8. Development-only: Next.js's development server prints an "instant UI validation" error when a page redirects (this section's
   restricted-account redirect and the older signed-out redirect both do); the production build and the browser tests are clean.
9. Stage 01's role function now follows the new rules (reason recorded as "Changed with the older role function").

## 9. Production migration instructions

1. **Order does not matter for safety**: if the code is published first, the Users section says the migration is missing and members
   are unaffected; if the migration is run first, nothing changes until the code arrives.
2. In the Supabase SQL Editor for the live project, run `supabase/migrations/20261223100000_user_management.sql` as it is (ask for
   "Copy migration 26"). It is safe to run twice and changes no existing table or data. Expect "Success. No rows returned".
3. Check from outside that the new functions exist and are closed to strangers (an unsigned call answers 401, a made-up name 404).
4. Sign in as an administrator, open `/admin/users`, compare the six numbers with a count in the SQL Editor, then try a suspension on a
   throwaway account of your own (not a friend's), confirm the account is turned away with the explanation, and restore it.
5. Undo: `supabase/rollbacks/20261223100000_user_management.down.sql` (deletes the three tables and everything in them).

## 10. Stages 01 and 02 remain functional

Confirmed by the full unit, database and browser suites above (the Stage 01 and 02 database tests, the sign-in tests, the Overview
render tests and the public site's browser tests all pass with the new code), and by the local browser session: the Overview loads
for the moderator and the super admin, the sign-in notice and role menus behave as before. The one visible change to Stage 01: a moderator
now sees a **Users** entry (the directory without e-mail addresses). Stage 04 can begin once Stage 03 is approved and migration 26 has been run.
