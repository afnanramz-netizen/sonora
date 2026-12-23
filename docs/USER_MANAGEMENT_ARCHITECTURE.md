# User management: how it is built (Control Room, Stage 03)

## Pages, endpoints and files

| Route | What | Code |
| --- | --- | --- |
| `/admin/users` | User Management: six numbers, filters, the directory, insights | `src/app/admin/(panel)/users/page.tsx`, `src/features/admin/users/components/*` |
| `/admin/users/[id]` | One member: profile, activity, history, notes, actions | `src/app/admin/(panel)/users/[id]/page.tsx` |
| `POST /api/v1/admin/users/export` | The CSV file (the only API route) | `src/app/api/v1/admin/users/export/route.ts` |
| `/account-restricted` | What a suspended or deactivated member sees instead of SONORA | `src/app/account-restricted/page.tsx` |
| Server Actions | suspend, restore, deactivate, warn, set role, add/update/delete note, load insights | `src/features/admin/users/actions.ts` |

Search, filters, sort, page and page size live in the **address** of `/admin/users` (`?q=…&status=…&sort=…&page=2`), so a view can be
shared, Back works, and the server (never the browser) does the work: only one page of people is sent. `filters.ts` parses and
validates the address (a doctored address is simply ignored) and `userFiltersQuery` writes it.

## The database (migration 26, `20261223100000_user_management.sql`)

Adds three tables, 17 callable functions, 11 private helpers and four indexes (one on an existing table), and re-creates five Stage 01/02
functions. **No existing table is changed.**

| Table | Holds | Browser access |
| --- | --- | --- |
| `user_account_status` | who is suspended (with an end time) or deactivated now; absent means active | none |
| `user_account_actions` | the history: suspended, restored, reactivated, deactivated, warned (with a category), role changed | none |
| `user_admin_notes` | internal notes: author, text, created and updated times | none |

All three have row level security on, **no policy and no grant**: not even an administrator can read or write them from a
browser. Everything goes through `security definer` functions that begin with `private.admin_require(roles)` and, for actions on
a person, check rank. They cascade-delete with the account (a person who deletes their account takes their notes, history and
restriction with them); the audit log keeps its entries.

The brief's `user_warnings` table was not created: a warning is a row of `user_account_actions` with type `warned` and a
category. `Pending` accounts do not exist in SONORA, so the status filter offers Active, Suspended, Deactivated; "unconfirmed
e-mail" is the **Verification** filter.

Functions (all callable only by signed-in people, each checking the role itself): `admin_users_list`, `admin_users_summary`,
`admin_users_insights`, `admin_users_export`, `admin_user_detail`, `admin_user_history`, `admin_user_notes`,
`admin_user_note_add|update|delete`, `admin_user_suspend|restore|deactivate|warn|set_role`, `my_account_state` (a person asks only
about **themselves**). Changed: `private.admin_require`, `admin_my_role`, `private.is_admin` (a restricted account is no
administrator) and `admin_set_role` (Stage 01's function now delegates to `admin_user_set_role`, so the old and new paths follow
the same rules), and `admin_log_action` (the hand-written audit entry function: it now refuses the account and role names). Undo: `supabase/rollbacks/20261223100000_user_management.down.sql` (rehearsed by a test; it **deletes the three
tables and their rows**).

Indexes: `profiles(created_at desc, id)`, `user_account_status(status, suspended_until)`,
`user_account_actions(user_id, created_at desc, id desc)`, `user_admin_notes(user_id, created_at desc)`. There is deliberately **no**
index on the busy `user_presence` table (a row there is rewritten every ~20 seconds per person online; an index on that column would
turn each of those cheap updates into a full index write). The history table's id counter is closed to the browser roles too.

### What the numbers mean

- **Last active** = the later of "last seen online" (`user_presence`, written while the chat layer is open) and the last
  password sign-in. A person who never opened the chat layer and has not signed in again shows "Not seen". That is **not proof of
  inactivity.**
- **Active users (30 days)** = anyone who did something SONORA records (listened, chatted, made a playlist or room, joined a room,
  liked a song), was seen online, or signed in. Quiet browsing and Spotify listening on a member's own account leave no record.
- **Verified** = e-mail confirmed. "Not applicable" = the account has no e-mail address.
- **Insights** keep two questions apart: what people *recorded* (days with activity) and whether they were *seen* (online, signed in).
- All days and hours are UTC. Search is a substring match on name and username, and on e-mail for roles that may see one; `%`
  and `_` typed by the person are letters, not wildcards.

## Enforcement: what a suspension really stops

The member side of SONORA asks one question in one place. `getAuthUser()` (`src/lib/auth/session.ts`) is what every page,
Server Action and API route uses to know who is signed in; for a suspended or deactivated account it now answers **nobody**. So
the whole member app treats them as signed out, including the live-channel token route. Pages send them to
`/account-restricted`, which says they are suspended (and until when), or deactivated, and offers Sign out and Contact. The
reason an administrator wrote is **never** shown to the member.

- The answer comes from `my_account_state()`, remembered for **15 seconds** per server so a busy page does not ask on every
  request. A suspension therefore bites within 15 seconds; a restoration likewise. A suspension ends **by itself** when its time is
  up (the database compares the end time with the clock; no job is needed).
- **Deliberate choice, fail open:** if the database cannot answer, or migration 26 has not been run yet, the person is *not*
  locked out. A gate that locks everyone out whenever the database hiccups, or the moment this code is deployed ahead of the
  migration, is worse than one that lets a suspended person through for a moment while everything else is failing too.
- **Limits, stated plainly.** (1) The gate is SONORA's server. A person who is already signed in keeps whatever their browser
  already holds: a live-channel token lasts up to an hour, and someone who calls Supabase's interface directly with their own
  login could still do what row level security allows. Closing that completely needs Supabase's own account ban
  (`banned_until`), which this stage does not touch because it changes Supabase's `auth` rows and could not be proven safe
  without a live test account (recommended follow-up). (2) A suspended person can still delete their own account, which removes
  their records: that is their right.
- The three Stage 01/02 functions that decide "is this person an administrator" also refuse a restricted account, so a
  suspended administrator loses the Control Room immediately (their open page fails on its next request).

## Export

`POST /api/v1/admin/users/export` (a POST so another website cannot make an administrator's browser trigger one): same-site
check, signed in, role may export, then `admin_users_export` with the page's filters (up to **5,000** people; the response says
if it was capped). Columns: id, name, username, e-mail (these roles may see e-mails), status, role, verified, registered, last
active. `csv.ts` makes any cell a spreadsheet would read as a formula harmless (a leading apostrophe for `= + - @`, tab or
carriage return, also behind spaces), quotes commas and quotation marks, and flattens line breaks. The database function writes
the audit entry.

## Things deliberately not done

Sending anything to a warned member (SONORA has no kind of notification for it); permanently deleting data; pending accounts;
reading messages; real-time updates of this section (the page asks again when you act or reload).
