# SONORA: the test project

Written 2026-12-15 (Phase 12C). The live browser tests, the load tests and the first real try of "Delete account", "Download my data" and "Report" all need **a second Supabase project that is not production**. This page says why, what stands in the way today, how to make it, and how to run the tests once it exists.

## 1. Why it must be a separate project

The live tests **create accounts, write data and delete accounts**. Your only project today ([ENVIRONMENTS.md](ENVIRONMENTS.md)) holds your friends' real accounts, so nothing automatic may touch it. The runner enforces this: it refuses the production address in any spelling, refuses a secret key, refuses to start unless you wrote `yes` in `.env.e2e.local`, builds the app with every provider key blanked, searches the finished build for the production address, and checks the test project again before the first test. 22 unit tests pin those refusals.

## 2. What stands in the way today (found 2026-12-15, read-only, in your dashboard)

**Supabase's Free plan allows only 2 active free projects across ALL your organizations.** You have three: **AeroTrack** (paused), **autovera** (active) and **Sonora** (active). On the "New project" page Supabase says it is unable to create a project and lists the choices below. I did not create, pause or change anything.

| Choice | What it costs or breaks | My view |
| --- | --- | --- |
| **A. Upgrade the organization to Pro** | A monthly fee (Pro was about $25 a month per organization when I checked the pricing page on 2026-12-15 during Phase 12 Step 1; a second project adds compute of about $10 a month, covered by a $10 monthly credit; **check the pricing page, I cannot see your bill**). **It also gives daily backups of production, which closes the biggest open launch blocker (C-1).** Email limits stay low until you add your own sender (H-1). | **Recommended if SONORA is going to launch.** One upgrade solves two blockers. |
| **B. Pause the `autovera` project while testing** | Your car-showroom site's database goes offline while it is paused (its site stops working). Free projects also pause by themselves after a week without use. You can un-pause it afterwards, but then **Sonora or the new project** may have to be paused in turn. | Only if that site can be down for a few days. Not for a launch. |
| **C. Test on production** | Test accounts and test data in the database your friends use; no load testing is possible; a mistake touches real data. | **No.** The runner refuses it on purpose. |
| **D. Do not make one yet** | Everything in 12C that needs a live target stays **unproven**: delete, download and report on a real Supabase; two people at once; voice and screen sharing between two browsers; load. The launch papers will say so, and I will not call those features working. | Possible for a while. Not enough for a public launch. |

## 3. Making the project (when you have chosen A or B)

All of this is in your dashboard; I do none of it.

1. **New project.** Name `sonora-test`. Region: the same as production if you can (Seoul), so the speed is comparable. A database password in your password manager (not in a file, not sent to me).
2. On that page **tick "Grant API access to new tables automatically"** (production was made before this option existed and has it, so the test project should behave the same). **Leave "Enable RLS on new tables automatically" unticked** (the migrations switch Row Level Security on themselves).
3. **Authentication, Sign In / Providers, Email:** switch **"Confirm email" OFF**. Test accounts then sign up without an inbox. (Leave it ON in production.)
4. **Authentication, URL Configuration:** Site URL `http://127.0.0.1:3403`; Redirect URLs `http://127.0.0.1:3403/**` and `http://127.0.0.1:3000/**`.
5. **Database:** run the migrations. **One paste:** in a terminal in the project folder run

```bash
node scripts/combine-migrations.mjs
```

   It writes `supabase/.temp/test-project-setup.sql` (all 21 migrations in order, about 560 KB; Git ignores it). Open the test project's **SQL Editor**, paste, run; expect "Success. No rows returned". You can also say "Copy test setup" and I put it on your clipboard. If the editor struggles with the size, run it in two halves with `--from` (for example `--from 11` for the second half after running migrations 1 to 10 one by one). A test proves the joined file builds exactly the same database as the 21 files one at a time (in an embedded Postgres, not in Supabase).
6. **Realtime, Settings:** switch **"Allow public access to channels" OFF** on this project. SONORA only uses private channels, so everything must keep working with it off; the live tests will show it. If they pass, you switch it off on production too (audit finding H-9).
7. **Project Settings, Data API / API Keys:** copy the **project address** and the **publishable key** (starts `sb_publishable_`). **Never the secret key.**

## 4. Telling me where it is

You do this in a file, not in the chat: copy `.env.e2e.example` to **`.env.e2e.local`** (Git ignores that name) and fill in the three lines. Neither value is secret (the publishable key is public by design), but keep the file local anyway.

```bash
cp .env.e2e.example .env.e2e.local
```

## 5. Running the live tests

```bash
npm run e2e:live              # everything in tests/live
npm run e2e:live -- accounts  # only files with "accounts" in the name
```

What it does, in order (stops at the first problem): the guard; a build for the test project with Spotify, YouTube, GIPHY and TURN keys blanked; a search of that build for the production address; the pre-flight check (sign-ups answer with a session, the tables exist, migration 21 exists, the app is ready); the tests; and a rebuild of your normal build so `npm start` is not left on a test build. Accounts are created with addresses ending `@sonora-e2e.test` (never delivered) and removed through "Delete account" at the end of each file.

**Written but not yet run:** [tests/live/01-accounts.spec.ts](../tests/live/01-accounts.spec.ts) (sign up, sign out and in, wrong password, download my data, delete with a wrong password, a wrong username and the right ones, sign in after deletion) and [tests/live/02-people-together.spec.ts](../tests/live/02-people-together.spec.ts) (two windows: friend request, a private message that arrives live both ways, reporting a message and a person, and what Bob is left with when Alice deletes her account). They were written from the screens' own labels and have **never run against a real project**, so expect to fix some small things on the first run.

**Not written yet, deliberately (they need a target to be written honestly):** voice and screen sharing between two browsers with a fake microphone and a fake screen (the runner already launches Chromium with the flags for it), the live cross-user security checks, and the load tests (11E).

## 6. Keeping it clean

- Never put real people's data in it (no copy of production, no real email addresses).
- The tests delete the accounts they make. To wipe everything: dashboard, Authentication, Users, delete; or delete the project and make a new one.
- A Free project **pauses after a week without use**: the pre-flight says so if it has.
- Anything you learn here about production settings (the Realtime switch, the Auth settings) goes into [ENVIRONMENT_CHECKLIST.md](ENVIRONMENT_CHECKLIST.md) with the date.
