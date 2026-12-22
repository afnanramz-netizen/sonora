# Stage 03: production-readiness report and the exact steps

Date: 2026-12-23. Branch: `admin-stage-03` (local only). **Nothing has been committed, pushed, deployed or run on your database.** Every step
below that changes something says who does it, and none of them happens until you say so.

## 1. Verdict

**Ready to publish, once you approve and run the steps in section 4.** After the independent review, one real production-breaking bug
(the member list and export would have failed on real Supabase) and three permission gaps were fixed, with tests. What is **not**
proven, and cannot be before you run it: behaviour on your actual Supabase project, and a suspension being enforced inside
Supabase itself (section 5).

| Check | Result |
| --- | --- |
| Type check, linter | 0 errors |
| Unit + database tests | **3,555 passed** (154 files); database part 1,170 |
| Production build (real settings) | succeeded; the local test server is not in it |
| Browser tests, Chromium desktop + phone | **240 passed**, 2 skipped |
| Browser tests, Firefox + WebKit | **352 passed**, 11 skipped |
| Real browser, local stand-in with fake people (this round) | profile pages as super admin and as moderator: own account hides notes and history, a higher-ranked person's too; note buttons follow the rules; no e-mail for a moderator |
| Independent review of the migration | 9 findings, 9 acted on (see [MIGRATION_26_SECURITY_REVIEW.md](MIGRATION_26_SECURITY_REVIEW.md)) |
| Personal-detail and secret scan of every changed file | clean (to be re-run on the final diff just before any commit) |
| Run against your live Supabase | **not done** |

## 2. What is on your live database today (read-only look, 2026-12-22)

Migrations up to 25 are there; none of migration 26 is; migration 21 (reports, "download my data", account deletion) is not. Migration 26
does not need 21 or 22.

## 3. What this stage changes for your members and for you

- Members: a suspended or deactivated person is turned away from SONORA's pages and sees why (and until when).
- Administrators: a Users section (directory, profile, actions, notes, warnings, roles, insights, CSV export).
- Moderators now see the Users section (no e-mail addresses, no export). Content managers do not.
- The **old role function** (Stage 01) now follows the same rules as the new one.

## 4. The exact steps

Legend: **you** = you do it in your browser; **me** = I do it, only after you say the words in quotes.

### Step 1. Final local check (me, no approval needed beyond today's)

Already done: all the results in section 1. Before any commit I re-run the personal-detail scan on the exact diff.

### Step 2. Commit (me, after you say "Commit Stage 03")

One commit on the local branch `admin-stage-03`. Nothing leaves your computer.

### Step 3. Push and open the pull request (me, after you say "Push Stage 03 and open the pull request")

The repository is **public**, so the migration, the documents and the tests become publicly readable (they contain no personal details,
passwords, keys or real data; the scan checks that). CI runs the same tests as above. I wait for CI and report; I do not merge.
Merging is what publishes the website, so that is Step 8.

### Step 4. Before-check (you)

1. Tell me **"Copy the before-check"**; I put `supabase/checks/26_before.sql` on your clipboard.
2. Supabase dashboard, your SONORA project, **SQL Editor**, new query, paste, **Run**.
3. You get 14 rows. The `ok` column must be `true` on every row. (Three rows, marked "(information)", are always true: they only report
   whether migration 21 is there and whether any account already has a Supabase ban.) Send me a screenshot.
4. If any row is false: **stop**. Do not run the migration.

### Step 5. Run migration 26 (you)

1. Tell me **"Copy migration 26"**; I put the file on your clipboard and check it is exactly the file in the repository.
2. SQL Editor, new query, paste, **Run**. Expected: **"Success. No rows returned"**.
3. If you see any error: do **not** run it again blindly. Send me the screenshot. (Running it again is safe, but I need to see what
   stopped it.)

### Step 6. After-check (you)

Same as Step 4 with **"Copy the after-check"** (`26_after.sql`). Expect 14 rows, all `true`. Send me a screenshot. If any is false, I tell
you whether to run the rollback (section 6) or fix forward.

### Step 7. Outside check (me, after you say "Check Supabase from outside")

Read-only questions with the public key, as I did on 2026-12-22: the three tables answer "permission denied" (they exist and are
closed to visitors), and the new functions are closed to visitors.

### Step 8. Merge (me, after you say "Merge Stage 03", only if CI is fully green and Steps 4 to 7 passed)

Merging publishes the website (Vercel deploys `main` automatically, about a minute). Doing this **after** the migration means the Users
section works from the first second. (Either order is safe; see the review.)

### Step 9. Live check (you, then me)

1. Open `/admin/users` signed in as yourself. The six numbers should appear, "Suspended" should be 0.
2. Compare three of them with the database. SQL Editor, read-only:

   ```sql
   select
     (select count(*) from public.profiles) as total_members,
     (select count(*) from public.profiles where created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC') as new_this_month,
     (select count(*) from public.profiles p join auth.users u on u.id = p.id where u.email_confirmed_at is not null) as verified;
   ```

3. **Trial on an account you control and can sign in to in a second browser (not anyone else's).** Open its profile in the Users section:
   - Add a note, edit it, delete it.
   - Send a warning (category "other", reason "Test of the warning record").
   - Suspend it for 1 day with the reason "Test of suspension". In the other browser, reload SONORA within about 15 seconds: it should show
     **"Your account is suspended"** with the end date and a Sign out button.
   - Restore it ("Test finished"). SONORA should work again for that account within about 15 seconds.
   - Look at its **Account history** (three entries: warned, suspended, restored) and the **Audit log** (the matching entries, plus the note entries).
   - Press **Export CSV** once; check the file opens and has the right number of people; check the audit log shows the export (without any
     search words).
4. Send me what you saw. I will say plainly what I could not check myself. **I never report a live test as passed unless you tell me you did it
   and what you saw.**

### Step 10. Afterwards (me)

I record the real outcome in the Stage 03 report and my notes, and we decide whether to start the ban plan.

## 5. The one limitation that remains, in plain words

A suspension stops the person **inside SONORA's own website**. Supabase itself does not know they are suspended, so someone technical who
talks to Supabase directly with their own login could keep doing what any ordinary member can do (post messages, create rooms and
playlists) until the suspension ends. Details, what Supabase's own ban would and would not change, and the staged plan are in
[ACCOUNT_BAN_INTEGRATION_PLAN.md](ACCOUNT_BAN_INTEGRATION_PLAN.md). It is a plan only; nothing in it is built.

Other known limits, unchanged: the member gate is remembered for 15 seconds per server; it **fails open** (a database problem or a missing
migration never locks anyone out); a warning is recorded but nothing is sent to the member; "Last active" and "Active users" count only what
SONORA records; members can delete their own account (migration 21's rule), which removes their restriction.

## 6. If something goes wrong

| Situation | What to do |
| --- | --- |
| The migration stops with an error | Send me the screenshot. Running it again is safe. |
| The Users page says "the latest database migration has not been run yet" | Step 5 has not been done, or has not finished. Nothing else is affected. |
| The after-check shows a `false` | Tell me which row. Do not use the Users page for actions until we know. |
| You want to undo everything | SQL Editor: run `supabase/rollbacks/20261223100000_user_management.down.sql` (ask me to copy it). **It deletes every suspension, warning, note and history row** and makes everyone active again. The website keeps working: the Users section then says the migration is missing. |
| An account is restricted by mistake and you cannot use the Control Room | In the SQL Editor (you replace `THE-ACCOUNT-ID`; find it with `select id from auth.users where email = 'the address'`): `delete from public.user_account_status where user_id = 'THE-ACCOUNT-ID';` (works at once; leaves no history row) |
| You lost the only super admin role | `insert into public.admin_roles (user_id, role) values ('THE-ACCOUNT-ID', 'super_admin') on conflict (user_id) do update set role = 'super_admin';` (this is how it was done in Stage 02) |
| You want to see who is restricted right now | `select user_id, status, suspended_until, set_at from public.user_account_status;` (read-only) |

## 7. What I will not do without your word

Commit, push, open a pull request, merge, deploy, run any SQL on your project, enter your passwords or keys anywhere, create a Supabase
project or account, or start the ban work. I hold no credentials for your Supabase project and never run SQL on it; I only copy files to your
clipboard and ask the public address read-only questions.
