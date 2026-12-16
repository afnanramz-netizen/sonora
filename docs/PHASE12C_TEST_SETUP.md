# SONORA Phase 12C: test project and live tests

**Status:** partly built. **On 2026-12-16 you chose D: no test project for now.** What is built stays (approved by moving on); everything that needs a live project is **unproven** and every later document says so. If you change your mind, section 2 and [TEST_PROJECT.md](TEST_PROJECT.md) still apply and `npm run e2e:live` is ready. (Originally: blocked on one decision of yours.) Nothing is committed (12A, 12B and 12C are uncommitted together), nothing is pushed or deployed, and I changed no setting in any dashboard. This is step 12C of [PHASE12_AUDIT_AND_PLAN.md](PHASE12_AUDIT_AND_PLAN.md); you approved 12B ("Approve, start 12C").

## 1. The short version

**The test project cannot be made today without paying or pausing something.** I looked (read-only) at your Supabase dashboard and at its "New project" page: **Supabase's Free plan allows only 2 active free projects across all your organizations, and you have 2 active (`autovera` and `Sonora`; `AeroTrack` is paused).** The page says it is "unable to create project" and lists the ways out (upgrade, delete or pause one, or transfer one). Without a test project, nothing that needs a real Supabase can be run: not "Delete account", "Download my data" or "Report" for real, not two people at once, not voice and screen sharing between two browsers, not the load tests (11E). **Those are all still unproven.**

So I built everything that does not need the project, and tested all of that; the signed-in browser tests are written but have **never run**.

## 2. The decision (yours): how to get a test project

Full table with costs in [TEST_PROJECT.md](TEST_PROJECT.md) section 2. In short:

| | |
| --- | --- |
| **A. Upgrade the organization to Pro** (recommended) | A monthly fee (about $25 a month when I checked in Step 1; a second project's compute is about $10 a month, covered by a $10 credit; **I cannot see your bill, check the pricing page**). **It also gives production daily backups, which closes launch blocker C-1.** |
| **B. Pause `autovera` while testing** | Your car-showroom site's database goes offline while it is paused. Fine only if that site can be down for a few days. |
| **C. Test on production** | **No**: the runner refuses it on purpose. |
| **D. Do not make one yet** | 12C stays unproven; the launch papers will say "not tested live" for each feature above and I will not call them working. Possible for a while, not enough for a public launch. |

## 3. What was built

| Part | What it is | State |
| --- | --- | --- |
| **The guard** (`scripts/lib/live-target.mjs`) | Decides from settings alone whether a target may be tested: it refuses the **production project in any spelling** (trailing slash, capitals, spaces), a **secret key**, a missing "yes", a path in the address, a production build environment, any `E2E_*` secret setting; it never prints a key. | **Tested** (25 tests, 16 deliberate breaks) |
| **The runner** (`npm run e2e:live`, `scripts/e2e-live.mjs`) | Asks the guard; builds the app for the test project with **every provider key blanked** (Spotify, YouTube, GIPHY, TURN, cookie secret); **searches the finished build for the production address and refuses to go on if it finds it**; runs Playwright; then **rebuilds your normal build** so nothing is left on a test build. | **Tested** by running it for real with an address that does not exist: guard, build, clean scan, pre-flight refusal, restore, in that order. Refuses at once with no settings or with the production address |
| **The pre-flight** (`tests/live/support/global-setup.ts`) | Before the first test it asks the test project four public questions (email confirmation off? tables there? migration 21 there? app ready?) and, if anything is wrong, stops with one message listing everything. Creates nothing. | **Tested** against a pretend Supabase (9 tests) |
| **The live Playwright config** (`playwright.live.config.ts`) | Real Chromium with a **fake microphone and fake screen**, one test at a time, runs the same guard when it loads, so it cannot be started by hand against anything else. | Loads, lists 11 tests; refuses without settings |
| **Two browser specs** (`tests/live/01-accounts.spec.ts`, `02-people-together.spec.ts`) | One person's whole life (sign up, sign out and in, wrong password, download my data and read the file, delete with a wrong password and a wrong username and then the right ones, sign in after deletion); two windows (friend request, a private message that arrives live both ways, reporting a message and a person, what the other person is left with when one deletes). Accounts end in `@sonora-e2e.test` (never delivered) and are deleted through the app at the end. | **Written, type-checked, listed; NEVER RUN.** Written from the screens' own labels; expect small fixes on the first run |
| **One-paste setup** (`scripts/combine-migrations.mjs`) | Joins the 21 migrations into one file for the test project's SQL Editor (`supabase/.temp/test-project-setup.sql`, ignored by Git). | **Tested**: builds the same database, function for function and policy for policy, as the 21 files one by one (in an embedded Postgres) |
| **[TEST_PROJECT.md](TEST_PROJECT.md)** | Why, the snag, the options, the exact steps (including "tick Grant API access to new tables automatically" so it behaves like production, "Confirm email" off, Realtime public access off), where the settings go, how to run. | Written |
| **[MANUAL_TEST_CHECKLIST.md](MANUAL_TEST_CHECKLIST.md)** | 26 lines for what only people can judge: two real devices, voice across different networks, phones, Safari and Firefox, a screen reader, large text, email deliverability, and the pre-announcement checks. | Written; none done |
| **Restore rehearsal** ([BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md) section 7) | A restore of **test data only** (never real people's), with counts before and after. | Written; **not run** (needs the test project and the Postgres tools) |

## 4. What was tested

| Check | Result |
| --- | --- |
| Types, style | clean |
| Unit and database tests | **3,151 tests in 129 files, all passing** (was 3,113 in 126; +38) |
| Ordinary browser tests (Chromium, desktop and phone) | **178 passing**, unchanged |
| `npm audit` | 0 vulnerabilities |
| **16 deliberate breaks of the safety setup** (allow production; no "yes"; allow a secret key; a provider key not blanked; allow a path; allow a production build environment; the secret-key rule drifting from the build check; a production address smuggled into the test environment; no scan of the build; scan skips the server folder; normal build not restored; the config loading without the guard; the pre-flight forgetting to refuse production; the real settings file becoming trackable; migrations out of order; the live tests runnable as plain `playwright test`) | **All 16 caught.** One was missed at first (the scan), so the scan moved into the guard library and is now tested for real |
| The pipeline, end to end, with a made-up project address | guard accepted it; the app **built** for it; the scan found **nothing**; Playwright started; the **pre-flight refused** with a plain message; the normal build was **restored** |

## 5. Not done, and why

- **Every live check** (above): no project.
- **Voice and screen sharing with fake devices, the live cross-user security checks, the load tests (11E):** not written. They depend on real behaviour of a real project (Realtime limits, the real sign-up rate limit of 30 per 5 minutes per address, how the screens react), so writing them blind would produce code I could not trust; they are the first things I write once a target exists. Until then **no capacity claim is made**.
- **Restore rehearsal:** written, not run (also needs `pg_dump`, which is not installed here).
- **Phone, Safari, Firefox, screen reader, real networks:** the manual checklist; nobody has done it.

## 6. What happens next

1. **You choose A, B or D** (section 2) and, for A or B, make the project ([TEST_PROJECT.md](TEST_PROJECT.md) section 3, ten minutes), put three lines in `.env.e2e.local`, and say "ready".
2. I run `npm run e2e:live`, fix what the first run finds in the two specs, write the voice and screen specs with fake devices, the live security checks and the load tests (a careful, measured, never-on-production script), run migration-21 end to end on it, and report what was proven and what was not. That finishes 12C.
3. If you choose D, I go on to 12D (page speed and compatibility), 12E (landing page) and 12F (launch papers) and every one of them will say plainly which features are untested live.

## 7. The decision

Approve what is built, and tell me A, B or D. Commit and push only on your word.
