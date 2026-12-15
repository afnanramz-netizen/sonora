# SONORA: production deployment guide

Written 2026-12-16 (Phase 12F). **A runbook, not a button.** It says what to do, in what order, what each step proves, and how to go back. Nothing here has been run on the live project: it is written from the state read on 2026-12-15 and from the tests. **I deploy nothing and change no setting; every step in a dashboard is yours.** Read [DEPLOYMENT_APPROVAL.md](DEPLOYMENT_APPROVAL.md) first and tick [LAUNCH_CHECKLIST.md](LAUNCH_CHECKLIST.md) as you go.

## 1. What "deploy" means for SONORA

- **A push (merge) to `main` on GitHub publishes the site** within minutes: Vercel builds it and, if the build succeeds, switches production to it. There is no other step. A failed build leaves the old site running.
- **Settings are read at build time**: changing a Vercel setting does nothing until a new deployment.
- **The database is separate**: migrations are run by hand in Supabase's SQL Editor, one at a time, **before** the code that needs them. SONORA's code is written to cope with a migration that has not been run yet (the feature says "not available yet"), so the order is forgiving, but run the migration first anyway.
- **The site is hidden from search engines until you add one setting** (`SONORA_ALLOW_INDEXING=true`), and it is open to anyone who has the address.

Three stages, each safe to stop at:

| Stage | What | Reversible? |
| --- | --- | --- |
| **1. Ship the code, still hidden** | commit, pull request with green checks, merge | Yes: promote the previous deployment in Vercel (section 8) |
| **2. Switch on the new features** | migration 21, then a live try, then the owner's switch (`accountTrustVerified`) | Yes for the code; **an account deleted by a test is gone for good**, so test with throw-away accounts |
| **3. Open the door** | `SONORA_ALLOW_INDEXING=true`, domain, announce | Yes: remove the setting and redeploy; what search engines already copied stays copied |

## 2. Before you start (all stages)

1. `npm run launch:check` on your computer: read every FAIL. Many are expected before Stage 3 (see the checklist).
2. A **fresh export** of the database and the files ([BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md) section 3), stored outside the project. If you cannot make one, say so to yourself: you are changing a database you cannot restore.
3. Vercel: Project Settings, Environment Variables: confirm `NEXT_PUBLIC_APP_URL` is exactly the site's address with **no slash at the end**. The build refuses to publish otherwise (on purpose).
4. Make sure the **GitHub checks have run once and are green** on a pull request (they have never run on GitHub): Actions tab. If the first run fails on something about the browser install or Node, send me the log; the workflow is untested there.

## 3. Stage 1: ship the code, still hidden

1. Commit (say the word; I write one commit per phase or one commit, as you prefer, with the usual closing line) and push a **branch**, not `main`.
2. Open a **pull request** into `main`. Wait for "Checks and browser tests" to go green. Vercel also makes a preview of the branch (a preview has no database: it will say accounts are not set up, which is correct).
3. Merge. In Vercel, Deployments: watch the build. **Open the build log and find the lines starting `[SONORA environment check] production build`.** "all settings look right", or warnings you understand (no cookie secret, no relay), means go on. A `PROBLEM` line stops the build: fix that setting, redeploy.
4. When it is live: `npm run launch:check -- --live https://sonora-qyc5.vercel.app` (or your address). Expected while hidden: every live check passes; the legal pages are noted as "still drafts".
5. Look at it yourself: the home page, `/privacy`, `/status`, sign in, Settings (Download my data and Delete account will answer "not available yet": correct until migration 21).

## 4. Stage 2: migration 21 and the live try

1. Fresh export (section 2).
2. Say **"Copy migration 21"**; I put the file on your clipboard (and check it with `pbpaste | cmp`). Paste it in Supabase, SQL Editor, Run. Expect **"Success. No rows returned"**.
3. **Read it back.** Paste each query below into the SQL Editor; each must return exactly what is written.

```sql
-- 1. The five new functions exist, and a visitor cannot run them. Expect five rows, each anon_can_run = false.
select p.proname, has_function_privilege('anon', p.oid, 'execute') as anon_can_run
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('report_user', 'report_message', 'export_my_data', 'my_storage_objects', 'delete_my_account')
 order by 1;
```

```sql
-- 2. The two report tables exist with Row Level Security on. Expect two rows, each rls_on = true.
select c.relname, c.relrowsecurity as rls_on
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname in ('user_reports', 'message_reports')
 order by 1;
```

```sql
-- 3. The browser has no right on either table. Expect no rows.
select table_name, grantee, privilege_type
  from information_schema.role_table_grants
 where table_schema = 'public' and table_name in ('user_reports', 'message_reports') and grantee in ('anon', 'authenticated');
```

   Then: Database, Advisors: **Security**: no new warning compared with before; **Performance**: still 0 warnings.
4. **Try it live, with two accounts you made for this** (names like "test-a" and "test-b", real emails you control; delete both at the end): in Settings, Account of one: **Download my data** (open the file: your own details only). Report the other person from their profile; send a message and report it. Read both in the dashboard with the queue query in [MODERATION.md](MODERATION.md). Make a room with a picture and a message, then **Delete account** on the room's owner: the room is gone, the picture no longer opens, the other account is untouched. Tell me what you saw, in your own words.
5. If it all works: I change one line in `src/config/launch.ts` (`accountTrustVerified: true`) and you ship it as a small pull request. **If anything is wrong: do not flip it.** Roll back with `supabase/rollbacks/20261215100000_account_trust.down.sql` only if you must (it deletes reports; export them first).

## 5. Environment variables, step by step

Vercel, the project, **Settings, Environment Variables**. For each: name, value, **Production** only (never Preview: a preview must never reach the real database), Save, then **redeploy** (Deployments, the latest, three dots, Redeploy). Never paste a value to me.

| To do | Name | Value |
| --- | --- | --- |
| Seal the Spotify cookie (R05) | `SONORA_COOKIE_SECRET` | 64 random hex characters. In a terminal: `openssl rand -hex 32`, copy the result straight into Vercel. Changing it later signs people out of Spotify (they reconnect) |
| GIF search (R14) | `GIPHY_API_KEY` | a free key from developers.giphy.com |
| Voice relay (B11) | `VOICE_TURN_URLS` and `VOICE_TURN_SECRET` (or `VOICE_TURN_USERNAME` and `VOICE_TURN_CREDENTIAL`) | from your TURN provider |
| Open the door (D06) | `SONORA_ALLOW_INDEXING` | exactly `true` |
| Function region | not a variable: Project Settings, Functions | Seoul (`icn1`), then redeploy |

## 6. Moving to your own domain (R03)

Do all of it in one sitting; the build refuses a half-done change.

1. Buy the domain (your registrar). In Vercel, Project Settings, Domains, add it (and the `www` form). **Vercel shows the exact DNS records for your project: enter those at your registrar. Do not copy records from any document.** Wait until Vercel shows the domain as valid.
2. **Supabase**, Authentication, URL Configuration: Site URL = the new address; Redirect URLs: the new address and `<address>/**` (keep the old ones until you have tested).
3. **Vercel**, Environment Variables: `NEXT_PUBLIC_APP_URL` = the new address (no slash); `SPOTIFY_REDIRECT_URI` = `<address>/auth/spotify/callback`.
4. **Spotify dashboard**: add the same redirect address, exactly.
5. In the repository: `config/environments.json` (`appUrl`) to the new address, and the text of the Privacy Policy if it names the address. (I do this on your word.)
6. Redeploy, then `npm run launch:check -- --live <new address>`. Test sign-up, sign-in and Spotify connect.
7. Last: add a redirect from the old `vercel.app` address if you want one (Vercel does this when the domain is set as primary), and remove the old Supabase redirect entries.

## 7. Stage 3: open the door

Only when every blocker on the checklist is ticked.

1. `npm run launch:check` clean (the git lines need the release cut: set the final version, date the changelog, tag; see [RELEASING.md](RELEASING.md) section 3).
2. D06: add `SONORA_ALLOW_INDEXING=true`, redeploy.
3. `npm run launch:check -- --live <address> --expect public`: robots lets crawlers in and names the sitemap; pages no longer say noindex; the legal pages show no "draft" and no gap.
4. D08, a last sign-up and room by a fresh account. Then tell people.

## 8. If something goes wrong

| What you see | First move | Notes |
| --- | --- | --- |
| The new site is broken or wrong | **Vercel, Deployments, the previous good one, Promote to Production** (or "Instant Rollback") | Seconds; changes no code and no data |
| A build stops with a `PROBLEM` line | Fix the setting it names (names only, never values), redeploy | The old site is still up |
| A migration is wrong | Its rollback script (`supabase/rollbacks/`) only if you must; otherwise leave it and tell me | Roll the **site** back first only if the old code still works with the new database ([MIGRATION_ROLLBACK.md](MIGRATION_ROLLBACK.md)) |
| People cannot sign up | The email sender: Supabase, Logs, Auth; the `auth_email_failed` lines in the Vercel log | Almost always B02 |
| "Not ready" on `/api/health/ready` | Supabase dashboard: is the project paused or down? Vercel log `readiness_failed` shows which half (`database_down`, `auth_down`) | A paused Free project resumes from its dashboard |
| Data looks wrong or missing | **Stop writing**: do not run anything. Read [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md) section 4 | |
| Someone reports something dangerous | [MODERATION.md](MODERATION.md) section 4 first, the code later | |

## 9. What I do and do not do on the day

I do: write the commit, the pull request text, the one-line changes (the owner's switch, the legal facts, `config/environments.json`), read build logs and check results you paste, and answer. I do **not**: merge, push to `main` without your word, run a migration, change a Vercel, Supabase, GitHub, Spotify or Google setting, touch DNS, send an email, or create an account on your project.
