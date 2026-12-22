# Migration 26: database and security review

Reviewed 2026-12-22/23, before anything was published or run. Scope: `supabase/migrations/20261223100000_user_management.sql`, its
rollback `supabase/rollbacks/20261223100000_user_management.down.sql`, the permissions on everything it creates, row level
security, and how it fits the database you already have. **Nothing was run on your live database.** Everything here was found and
fixed on the local branch `admin-stage-03`; the migration has never been applied anywhere real, so editing it was safe.

## How it was reviewed

1. **A line-by-line read** of the migration and the rollback, by me.
2. **An independent read** by a second reviewer who was given only the files and the intended rules, not my conclusions. Its nine
   findings were each checked by me (a test that fails first, then a fix); the table below says which were real.
3. **A database built the way real Supabase builds one.** Supabase gives the browser roles every right on every new table,
   sequence and function by default; the ordinary test stand-in only did that for functions. The review tests
   (`tests/db/user-management-review.test.ts`) add the table and sequence defaults and the real `auth.users.email` column type, and
   check the database's own permission records (not just behaviour).
4. **Read-only questions to your live project** with the public key the website already uses (does this table or function exist?). They
   change nothing.
5. **Supabase Auth's own source code** for the ban plan (separate document).

## Findings

| # | Severity | What | Found by | Status |
| --- | --- | --- | --- | --- |
| 1 | **High** | **The member list and the CSV export would have failed on real Supabase.** Real Supabase stores `auth.users.email` as `varchar(255)`; the function declared the column `text`, and PL/pgSQL refuses that mismatch ("structure of query does not match function result type"). Every earlier test passed because the test database used `text`. Nothing unsafe would have been returned; the Users page would simply have shown errors. | independent reviewer, confirmed against Supabase Auth's own table definition | **Fixed** (`u.email::text`); the test database now uses `varchar(255)` as real Supabase does, and a test keeps it that way. With the real type, 9 existing tests failed before the fix |
| 2 | **Medium** | **Rank bypass by replacing a restriction.** A second suspension replaces the first, so a moderator could suspend someone an admin had suspended for 90 days, for 1 day, and so undo the admin's decision; an admin could deactivate and then reactivate to get around a super admin's suspension. | me, while reading | **Fixed** (`private.restriction_rank`, checked in suspend, deactivate and restore). Proved: with the guard removed the new test fails |
| 3 | Medium | **Private records readable about yourself or someone above you.** Any moderator or support person could read the notes and history written about themselves, or about an admin, and add notes about them. | independent reviewer | **Fixed**: notes and history work only for someone you may act on; the profile opens and says "not shown to you" (checked in a browser) |
| 4 | Medium | **Words put under someone else's name.** An admin could rewrite or delete a super admin's note, which would still show the super admin as author. | independent reviewer | **Fixed**: only the author changes a note's words; deleting needs to be the author, a super admin, or an admin over someone of lower rank |
| 5 | Low | The history table's id counter was open to the browser roles under Supabase's defaults (not reachable through the API). | me | **Fixed** (revoked) |
| 6 | Low | An index on `user_presence(last_seen_at)`: that table is rewritten about every 20 seconds per person online, and an index on that column makes each update more expensive. Nothing needed the index. | me | **Removed** |
| 7 | Low | A profile's recent activity said "made or joined a private room / playlist at time T" (name hidden). Migration 25 promises that who joined a private room is never sent. | independent reviewer | **Fixed**: only public rooms and playlists are listed |
| 8 | Low | Race: a caller's role was checked before the global action lock was taken, so someone demoted a moment earlier could still act once. And "newest restriction" was ordered by transaction start time, not commit order. | independent reviewer | **Fixed**: the role is checked again after the lock; ordering uses the id |
| 9 | Low | (Existing since migration 24.) Any staff role, even support, could write audit entries with any action name, including `account.suspended`, under their own name. | independent reviewer | **Fixed**: `admin_log_action` refuses `account.*` and `admin.role_changed`; the app never wrote those through it |
| 10 | Nit | A missing sort or direction skipped validation; restoring a suspension that had already ended wrote a "restored" row; text could contain invisible direction-changing characters. | independent reviewer | **Fixed** |

### Not changed, and why

- **A suspension is not enforced inside Supabase itself.** Known and documented since the Stage 03 report; the plan to close it is
  [ACCOUNT_BAN_INTEGRATION_PLAN.md](ACCOUNT_BAN_INTEGRATION_PLAN.md).
- **Members can delete their own account** (`delete_my_account`, migration 21, not on your live database yet). That removes their
  restriction, notes and history with it, and the only super admin could delete themselves and leave none. This is migration 21's
  rule, not 26's, so I did not change it. Decide before you run migration 21: refuse deletion for the last active super admin
  (recommended), and decide whether a currently restricted person may delete their account.
- **A restriction written straight into the table, outside the Control Room, has no history row**, so it counts as rank 0 and any
  moderator can lift it. Only the owner of the database can do this.
- **The directory reads every profile on each request** (fine into the tens of thousands of members; beyond that it needs paging by a
  cursor), and the **index on `profiles` is built without `concurrently`** (a split-second write pause on a small table; the SQL Editor
  cannot run the concurrent form).
- Notes and the profile itself are not rank-limited for viewing, only the private records and the actions are (a moderator may open an
  admin's profile, without e-mail address, notes or history).

### Looked for, and not found

- Any public function that skips its role check (every one starts with `admin_require`; `my_account_state` returns only the caller's
  own state). Any function runnable by a visitor (a test reads the permission records of every function it creates).
- A `SECURITY DEFINER` function that does not pin its search path, or uses an unqualified name (all 28 pin it).
- SQL injection (no dynamic SQL except a fixed list in the permissions loop; search wildcards are escaped; sorting uses fixed branches),
  spreadsheet injection (handled in the export), e-mail addresses shown to moderators (list, profile, search, export: none).
- A way to act on yourself, to act on equal or higher rank (except super admin on super admin), to give or take admin and super admin as an
  admin, or to remove the last active super admin. A test compares the database with the web app's rules for every pair of roles.
- Anything the migration needs from migrations 21 or 22 (it applies and works without them; tested).

## The rollback

Re-read against migrations 24 and 25: the five re-created functions come back exactly as they were (a test compares the whole catalog
before and after), `create or replace` keeps their permissions, all 17 callable functions and 11 helpers are dropped in a valid order,
the `profiles` index is dropped (the other three go with their tables). Two consequences you should know: **it deletes every suspension, warning, note and history row**, and it
makes every restricted account active again at once. Running it twice is harmless.

## Fit with your existing Supabase database

Facts read from your live project (read-only, 2026-12-22, public key, no data read):

| Question | Answer |
| --- | --- |
| Migration 24 (admin foundation) live? | Yes: `admin_roles`, `admin_audit_log` exist and are closed to visitors; `admin_set_role(p_user, p_role)` and `admin_my_role()` exist |
| Migration 25 (Overview) live? | Yes (the user confirmed it, and its pages work) |
| Any migration 26 object already there? | No: the three tables and the new functions are absent |
| Migration 21 (reports, data export, account deletion) live? | No: `user_reports` and `message_reports` are absent |

What that means for running it:

- **Needs only migrations 1 to 25**; proven by building a database without 21 and 22 and running the migration and the directory on it.
- **Safe to run twice** (a test runs it twice and compares every function, permission, table, index, policy and trigger).
- **Re-created functions keep their names, parameters and answer types**; `create or replace` would otherwise refuse. The before-check
  verifies this on your database before you run anything.
- **Nothing existing is altered**: no table, column, policy or data. One index is added to `profiles`.
- **The app and the migration may go live in either order.** Code first: the Users section says "the latest database migration has not
  been run yet" and members are unaffected (the member gate fails open). Migration first: nothing visible changes until the code arrives.
- The Supabase dashboard's **Security Advisor** will probably show "RLS enabled, no policy" for the three new tables (that is
  intentional: nobody may read them from a browser) and warnings that signed-in users can run 17 `SECURITY DEFINER` functions (also
  intentional, as with Stage 01 and 02: each function checks the caller's role first).
- If a call says "function not found" in the first seconds after the migration, Supabase is still refreshing its API cache; wait a
  few seconds.

### What this review could not check

The real Supabase Auth, Realtime and Storage services, the real PostgREST (argument names are checked by a test against the function
list instead), your project's dashboard settings, and whether the SQL Editor runs a whole pasted script as one transaction (the
migration is safe to run again if it stops halfway).

## Tests added for this review

`tests/db/user-management-review.test.ts` (23 tests): permission records of the tables, the counter and all 28 functions; search
paths; unchanged permissions of the re-created functions; second run changes nothing; works without migrations 21 and 22; the rank
bypass; private records; note rules; private rooms; reserved audit names; the small fixes; every database call the app makes
against the real function signatures; and the two check scripts (below).

Two read-only scripts for your SQL Editor, each tested against a database before and after the migration, are in
`supabase/checks/`: `26_before.sql` and `26_after.sql`.
