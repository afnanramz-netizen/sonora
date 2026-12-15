# SONORA: backups and recovery

Written 2026-12-15 (Phase 11F, audit finding C1). **Read the next paragraph first.**

> **Right now there is no backup of SONORA's data.** Your Supabase project is on the Free plan, which "does not include project backups" (read from your dashboard, Database, Backups, during the Phase 11 audit). A deleted row, a mistaken migration, a lost or compromised project, or a Supabase incident would mean the accounts, rooms, messages, library and uploaded pictures are **gone**. This document is the plan; **I have not seen a backup exist, and I have not rehearsed a restore.** Where a step below depends on something I could not check, it says so.

## 1. What there is to protect, and where it lives

| What | Where it lives | Recoverable from code? |
| --- | --- | --- |
| **The structure** (tables, functions, rules, indexes) | Supabase Postgres | **Yes.** All 20 migrations are in `supabase/migrations/` (and on GitHub). A new project plus the 20 files gives the same empty structure. |
| **The data** (profiles, friends, rooms, queue, library, playlists, messages, notifications, listening record, feed, achievements) | Supabase Postgres, `public` schema | **No.** Only a backup has it. |
| **Accounts** (emails, password hashes, sign-in methods) | Supabase Auth, `auth` schema | **No.** Only a backup has it. This is sensitive: treat any copy of it as a secret. |
| **Uploaded files**: avatars, profile and room covers, chat files | Supabase Storage buckets `avatars`, `profile-covers`, `room-covers` (pictures) and `chat-media` (private chat files) | **No.** Only a copy has them. |
| **The code** | GitHub (`afnanramz-netizen/sonora`, private) | Yes (it is the copy). |
| **The settings** (keys, addresses) | Vercel environment variables and your `.env.local` | **No.** Keep the list of names in [ENVIRONMENT_CHECKLIST.md](ENVIRONMENT_CHECKLIST.md) and the values in a password manager. |
| **Supabase and Vercel dashboard settings** (Site URL, redirect URLs, email limits, exposed schemas, Realtime options) | The two dashboards | **No.** The checklist lists every setting that must be restored by hand. |

## 2. The decision (yours): pay for backups, or accept the risk and export by hand

| Option | What you get | Cost | When it fits |
| --- | --- | --- | --- |
| **A. Supabase Pro plan** | Daily backups kept 7 days (as your dashboard says); point-in-time recovery is a separate add-on. | Paid, monthly | Before real people trust SONORA with data they care about. |
| **B. Stay on Free and export by hand (section 3)** | A copy you made yourself, as old as your last export. | Free; costs your time | A portfolio demo with friends, where losing a week of data is acceptable. |

Recommendation (unchanged from the audit): **B now, A before any open launch.** Whichever you choose, **the first copy must exist before the next migration is run.**

## 3. The manual export (Option B)

**You do this; I cannot.** It needs the database password, which only you hold, and I must never see it. **I have not run any of these commands against your project.** I have checked only that the plan is consistent with how Supabase documents its tools; the first time you use it, do it on a quiet day and read each result.

### 3.1 When

- **Always before a migration** (the checklist in [MIGRATION_ROLLBACK.md](MIGRATION_ROLLBACK.md) puts it first).
- **Weekly** otherwise (for example Sunday evening). Keep the last four.
- Before you delete anything in bulk in the dashboard.

### 3.2 The database (rows, accounts)

1. Dashboard, your project, **Connect**: copy the **Session pooler** connection string. It contains your database password. Keep it in a password manager; **never paste it in a chat, a file in the project or a screenshot.**
2. On your Mac install the Postgres tools once: `brew install libpq` (then add it to your path as brew says; `pg_dump --version` should answer).
3. In a terminal, with the string in a variable that is not saved to history:

```bash
read -s SONORA_DB_URL        # paste the connection string, press Return (nothing is shown)
pg_dump "$SONORA_DB_URL" --data-only --schema=public -F c -f sonora-public-$(date +%F).dump
pg_dump "$SONORA_DB_URL" --data-only --schema=auth -t auth.users -t auth.identities -F c -f sonora-auth-$(date +%F).dump
unset SONORA_DB_URL
```

   The first line copies **the data of everything SONORA made** (the structure comes back from the migrations). The second copies **the accounts** (people, sign-in methods). The second file is **sensitive**.
4. Check the files are not empty (`ls -l sonora-*.dump`): the public one should be well over a few hundred kilobytes once you have friends using the site.
5. Store them **encrypted or in a password-protected archive, outside the project folder, never in Git.** Do not email or upload them to anything you would not trust with everyone's email addresses.

*Why `--data-only`:* the structure is rebuilt from the migrations, which is cleaner than restoring a structure that the migrations already define. *Not verified:* whether restoring `auth.users` into a new project's managed `auth` schema works exactly as written; **rehearse it on the test project** (Step 11E) before you rely on it. If it does not, the fallback is that people sign up again and the `public` data is re-linked by an id mapping (a manual job that I would write with you).

### 3.3 The files

- **Pictures (avatars, covers):** Dashboard, **Storage**, each bucket, download the folder; or with the Supabase command-line tool (not installed here; its `supabase storage --help` shows the exact copy command for your version). Pictures are re-uploadable by their owners, so losing them is annoying, not catastrophic.
- **Chat files (`chat-media`, private):** the same. They are people's own files; losing them is a real loss, and a copy of them is a **private copy of other people's content**: store it as carefully as the accounts.

## 4. If something goes wrong: what to do

| What happened | First | Then |
| --- | --- | --- |
| **A bad migration** | Stop. Do not run anything else. | Migration 19 or 20: run its rollback ([MIGRATION_ROLLBACK.md](MIGRATION_ROLLBACK.md), section 4). Older: restore from your last export (section 5). |
| **Someone's data was deleted by mistake** (a room, a library) | Do not touch the database. Ask what exactly, and when. | Only a backup brings it back. With Option B, restore into the **test project** and copy the rows over by hand; never overwrite the live project blindly. |
| **A key leaked** (Supabase, YouTube, GIPHY, Spotify, cookie secret) | Rotate it now in that service's dashboard. | Put the new value in Vercel and `.env.local`, redeploy. The Supabase **publishable** key is public by design; the **secret** key is not used by the app at all (that is a tested rule). For `SONORA_COOKIE_SECRET`, changing it only signs people out of Spotify. |
| **Your Supabase project is lost or locked** | Create a new project. | Run the 20 migrations, restore the data (section 5), upload the files, then change `NEXT_PUBLIC_SUPABASE_URL` and the key in Vercel, Authentication, URL configuration, redeploy. **Everyone is signed out** (a new project has new signing keys). |
| **The Vercel project is lost** | The code is on GitHub. | Import the repository again, set the variables from your list ([ENVIRONMENT_CHECKLIST.md](ENVIRONMENT_CHECKLIST.md)), redeploy. Add the new address to Supabase (Site URL, redirect URLs) and to the Spotify app. |
| **Your GitHub account is lost** | Your local copy of the project is the only code. | Keep it. A second copy on another disk is cheap insurance. |
| **The site is simply down** | Check `https://<your address>/api/health/ready` (database and sign-in) and Supabase's own status page. | If Supabase is down, nothing to do but wait. Free projects are also **paused after a period of inactivity** (a platform rule I know of but did not verify on your dashboard): the dashboard offers to restore it. |

## 5. Restoring (Option B), step by step

**Always into a new or test project first, never over the live one.**

1. Create a project; note its address and keys.
2. SQL Editor: run migrations 1 to 20 in file-name order ([MIGRATION_ROLLBACK.md](MIGRATION_ROLLBACK.md), section 2).
3. Restore the data: `pg_restore --data-only --disable-triggers -d "<connection string>" sonora-public-<date>.dump` (triggers off so that restoring does not create duplicate notifications, feed items or achievements). *Not verified on Supabase:* some managed databases do not allow `--disable-triggers` for a non-superuser; if yours refuses, restore table by table in dependency order or ask me to write the order.
4. Restore the accounts the same way (`sonora-auth-<date>.dump`) **before** the public data, because profiles point at accounts.
5. Upload the files back into the same bucket names.
6. Point the app at it (Vercel variables, Supabase URL configuration) and open it as yourself.
7. Read the counts back: how many profiles, rooms, messages versus what you remember or what the export reported. **A restore you have not counted is not a restore.**

## 6. What is, and is not, promised

- **Recovery point** (how much you can lose): with weekly exports, **up to a week**. With Pro's daily backup, up to a day.
- **Recovery time** (how long it takes): **unknown.** I have never restored SONORA, so any number would be a guess.
- **Not covered by anything here:** Supabase or Vercel account takeover (turn on two-step sign-in on both, and on GitHub), someone with a valid login deleting their own content (that is not a fault), and the content other people shared that you are not entitled to keep a copy of (a copy of chat files is a copy of private data).
- **The first real test is yours to schedule:** do one export and one restore into the test project (Step 11E) and write the time and the counts in this file. Until then, treat this plan as written, not proven.

## 7. Rehearsing a restore (on the TEST project, never with real people's data)

A backup you have never restored is a hope, not a backup. The rehearsal uses **only test data**, so nobody's real information is copied anywhere. It needs the test project ([TEST_PROJECT.md](TEST_PROJECT.md)) and the Postgres tools from section 3.2. **I have not run any of this.**

1. Put some data in the test project: sign up two test accounts by hand in an app pointed at it, make a room, send a message, upload a picture. (The automatic live tests delete their own accounts when they finish, so they leave nothing to back up.)
2. Take the same two dumps as in section 3.2, but with the **test project's** connection string.
3. Note the numbers: in the SQL Editor, `select count(*) from public.profiles; select count(*) from public.messages; select count(*) from public.rooms; select count(*) from auth.users;`.
4. **Wipe the test data** (dashboard, Authentication, Users, delete them; the rows follow).
5. Restore as in section 5, into the same test project.
6. Run the same four counts. **They must match step 3.** Sign in with one of the restored accounts. Open the room. If the sign-in fails, the `auth` restore needs the extra care section 5 describes; write what happened.
7. Record the date and the result here, and in [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md) (finding C1). Until a restore has worked once, the honest status is "export exists, restore unproven".

