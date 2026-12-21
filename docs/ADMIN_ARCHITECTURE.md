# SONORA Control Room: architecture (Stage 01)

The Control Room is part of the SONORA website, at `/admin`. It shares the site's
sign-in, database and hosting, and nothing of the member app's frame.

## 1. What the audit found before building

| Area | Found | Used as |
| --- | --- | --- |
| Framework | Next.js 16 (App Router, cache components), React 19, TypeScript strict, Tailwind 4 | the same; no package added |
| Sign-in | Supabase Auth with cookie sessions; `src/proxy.ts` refreshes and checks them; pages check again on the server | reused; the proxy gained an `/admin` rule |
| Roles | no platform-wide role of any kind (only roles inside a room) | new table `admin_roles` |
| Accounts and profiles | `auth.users` and `public.profiles` | reused; no second account or profile table |
| Data | RLS on every table; a member cannot read other members' rows | admin reading goes through database functions that check the role |
| Migrations | 23 files, run by hand in the SQL Editor | one new file, 24; none changed |
| Design | the member app has its own tokens and components | the Control Room has its own, scoped under `.cr`; the dialog-release helper is reused |

## 2. Routes

| Route | Who | In Stage 01 |
| --- | --- | --- |
| `/admin` | anyone | goes to the dashboard |
| `/admin/login` | anyone | built |
| `/admin/dashboard` | every role | built |
| `/admin/settings` | every role | built: change email and password |
| `/admin/users`, `rooms`, `music`, `playlists`, `social`, `moderation`, `analytics`, `integrations`, `notifications`, `system` | by role | a page that says it is not built yet |

Inside SONORA, a **Control Room** link appears in the side menu (computer) and the
menu drawer (phone) for administrators only.

## 3. Sign-in and protection

There is one Supabase account per person. Signing in at `/admin/login` is the same
sign-in as SONORA's, and what makes someone an administrator is their row in
`admin_roles`.

Four locks, each enough to keep a stranger out of the data:

1. **Proxy** (`src/lib/supabase/proxy.ts`): a visitor, and a signed-in member
   without a role, get a 307 to `/admin/login`; if the database cannot say,
   nobody goes in. The sign-in page tells a signed-in member that their account is
   not an administrator, so someone with two accounts knows to use the other one.
2. **Page** (`requireAdmin(permission)`): every admin page asks again, because a
   layout is not run again when moving between pages.
3. **Action**: every admin server action asks who is acting.
4. **Database**: every `admin_*` function checks the caller's role itself. This is
   the lock that holds even if the web app is wrong.

Sessions are SONORA's own (refreshed by the proxy; "Keep me signed in" as on the
member sign-in). An ended session sends the next page to `/admin/login`. Signing
out of the Control Room signs that browser out of SONORA too.

## 4. Data

`src/features/admin/data.ts` asks the database functions and returns either the
data or the reason it is not there. A number that cannot be read is shown as
**Unavailable**, never as zero and never invented.

| Dashboard item | Where it comes from |
| --- | --- |
| Total Users | profiles |
| Active Users | members seen in the last 30 days (`user_presence`); "online" is the last 3 minutes |
| Live Listening Rooms | open rooms with someone listening (player following the room), talking or sharing right now |
| Total Music Plays | listens of 2 minutes or more in rooms (`listening_days.sessions`). Solo listening and Spotify on a member's own are not counted |
| Total Playlists | playlists |
| Pending Reports | open room reports; reports about people and messages once migration 21 is run |
| Platform Activity | new profiles and listens per day, 14 days |
| Popular Tracks | listening totals, 30 days; YouTube titles are read for the page and not kept |
| System Status | what this server can tell: database, sign-in, which keys are set (never their values) |

A private room's name is never sent to the Control Room, and neither is who
reported something or who listened to a track.

### Stage 02: the Overview

`/admin/dashboard` is now the command centre (see `docs/ADMIN_STAGE_02_REPORT.md`). The page reads its first numbers
on the server; after that the browser asks again through four Server Actions in `src/features/admin/overview/actions.ts`
(a time range, the next page of rooms or events, the service checks). Each one confirms the caller is an administrator
whose role allows it, and the database checks again inside migration 25's functions. Nothing uses an elevated key.
A short message on the private channel `admin:activity` ("something happened", no details) makes an open Overview read
the feed and the rooms again at once; without it the page asks on a timer. The page is keyed by person and role, because
Next.js keeps pages you have left alive and would otherwise show the next person to sign in on the same tab the previous
person's numbers.

## 5. Components

In `src/features/admin/components/`: AdminButton, AdminInput, AdminCard,
AdminModal, AdminTable, AdminBadge, AdminSidebar, AdminHeader, AdminBreadcrumb,
AdminPageHeader, AdminEmptyState, AdminLoadingState,
AdminErrorState, AdminAvatar, plus AdminShell, the sign-in and account forms and the command search. The Overview's own
parts (KPI card, time-series chart, hour bars, distribution bars, live rooms panel, activity feed, system status, quick
actions, range control) are in `src/features/admin/overview/components/`. The look ("arctic glass") is in
`src/features/admin/admin.css`.

## 6. Audit log

`public.admin_audit_log`, written with `recordAdminAction()`
(`src/features/admin/audit.ts`) through `admin_log_action`, and read by super
admins and admins through `admin_audit_recent`. Secret-looking fields are removed
by the app and refused by the database.

Recorded now: sign-in, sign-out, password changed, email change requested, role
changed. Named for later stages: account suspended and restored, room closed,
content removed, moderation decided, security changed.

A signed-in administrator can call the logging function directly, so an entry says
who wrote it, not that the app did. Later stages that change things should write
their entry inside the same database function as the change.

## 7. Adding a section later

1. A database function that starts with `private.admin_require(array[...])`.
2. Its roles in `src/features/admin/roles.ts` (a test compares the two).
3. A loader in `data.ts`, and the page replaces its placeholder.
4. For anything that changes something: record it in the audit log.
