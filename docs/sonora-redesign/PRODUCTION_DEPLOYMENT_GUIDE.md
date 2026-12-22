# SONORA: production deployment guide (redesign, Stages 4 to 9)

Written 2026-12-17 at the end of Stage 9. **A guide, not a button: nothing in it has been run on the live site, and I have changed no setting in Vercel, Supabase, Spotify, Google or GitHub.** Every step that touches production is yours to take, or mine only on your word.

It sits on top of the fuller runbook written in Phase 12, [docs/PRODUCTION_DEPLOYMENT.md](../PRODUCTION_DEPLOYMENT.md), which stays the reference for the three launch stages (ship hidden, switch on account features, open the door). This guide says what is different now and gathers everything the redesign needs in one place.

## Where things stand today

| | State |
| --- | --- |
| Live site | https://sonora-qyc5.vercel.app, built from `main` (`05b3a44`): Stages 1 to 3 of the redesign |
| Stages 4 to 7 | on GitHub as branch `stage-6-destinations` (not merged) |
| Stage 8 | on GitHub as branch `stage-8-finale` (not merged) |
| Stage 9 | on this computer, branch `stage-9-final` (see the Stage 9 report for whether it is committed) |
| Search engines | kept out (the indexing switch is off) |
| Database | migrations 1 to 20 are live; **21 and 22 have not been run** (the documents say so; I cannot see the live database) |
| Launch check | `npm run launch:check` reports **6 blockers**, all of them yours: the legal facts, the legal review, migration 21 confirmed live, the final version number, the changelog date, and the 17 boxes of [docs/LAUNCH_CHECKLIST.md](../LAUNCH_CHECKLIST.md) |

So: **the code can be published as the hidden early-access site it already is. It is not ready to be announced as an open public service until those six are done.**

## 1. Required environment variables

Set in Vercel (Project Settings, Environment Variables). They are read **when the site is built**, so a change needs a new deployment. The build stops by itself when a required one is missing or wrong (`config/environment-check.ts`); the reason is printed in the build log under `[SONORA environment check]`.

| Variable | Needed | What it is | Without it |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | **yes** | the site's own address, `https`, no slash at the end; must equal the one in `config/environments.json` | the build stops |
| `NEXT_PUBLIC_SUPABASE_URL` | **yes** | the production Supabase project's address | the build stops |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | **yes** | the publishable key (`sb_publishable_...`). A secret key here stops the build | the build stops |
| `SPOTIFY_CLIENT_ID` and `SPOTIFY_REDIRECT_URI` | together, or neither | the Spotify app's id, and exactly `<site address>/auth/spotify/callback` | Spotify is switched off |
| `SONORA_COOKIE_SECRET` | recommended | 32 or more random characters; seals the Spotify cookie | the cookie is stored unsealed (a warning in the log); shorter than 32 stops the build |
| `YOUTUBE_API_KEY`, `YOUTUBE_REGION_CODE` | recommended | a server-only Google key for search; region defaults to `US` | YouTube search is off |
| `VOICE_STUN_URLS`, `VOICE_TURN_URLS`, `VOICE_TURN_USERNAME`, `VOICE_TURN_CREDENTIAL` (or `VOICE_TURN_SECRET`, `VOICE_TURN_TTL_SECONDS`) | recommended | the relay for voice and screen sharing | voice can fail on strict networks |
| `GIPHY_API_KEY` | optional | the GIF tab in chat | the tab is off |
| `CHAT_MAX_UPLOAD_MB` | optional | 1 to 50, default 25 | 25 MB |
| `SONORA_ALLOW_INDEXING` | optional | exactly `true` lets search engines in | the site stays hidden (as now) |
| `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | **must not exist** | SONORA never uses a service-role key | if one is present the production build stops |

No key or secret is in the repository; real values live only in Vercel and in the git-ignored `.env.local` on this computer. `.env.example` lists the names.

**The redesign (Stages 2 to 9) added no environment variable.**

## 2. Required provider configuration

| Provider | Where | What must be set |
| --- | --- | --- |
| **Spotify** | developer dashboard, your app | Redirect URI exactly `<site address>/auth/spotify/callback` (and `http://127.0.0.1:3000/auth/spotify/callback` for local work). Sign-in uses PKCE: there is no client secret. The app is in Spotify's development mode: only you and the testers you list can connect |
| **YouTube** | Google Cloud console | a YouTube Data API key, restricted to that API. It is used only on the server. There is no Google sign-in |
| **GIPHY** (optional) | GIPHY developers | an API key |
| **Voice relay** (recommended) | a TURN provider of your choice | the URLs and credentials above. None is configured as far as the documents say |

A change of the site's address (your own domain) means changing the Spotify redirect URI, `NEXT_PUBLIC_APP_URL`, `SPOTIFY_REDIRECT_URI`, `config/environments.json` and the Supabase URLs below together: the seven steps are in [docs/PRODUCTION_DEPLOYMENT.md](../PRODUCTION_DEPLOYMENT.md).

## 3. Supabase configuration

- **Authentication, URL configuration:** Site URL = the site's address. Redirect URLs = the site's address and `<site address>/**`.
- **Email templates:** confirmation and password reset should point at `<site address>/auth/confirm?token_hash=...&type=email` (or `recovery`); the exact templates are in [docs/SUPABASE_SETUP.md](../SUPABASE_SETUP.md). The older `/auth/callback?code=...` form still works as a fallback.
- **Email sender:** Supabase's built-in sender allows about two emails an hour and only to members of your Supabase organisation. Real visitors cannot confirm an account until you set up your own sender. This is on the launch checklist.
- **Realtime:** "Allow public access" should be **off** (rooms, chat and voice use private channels and do not need it). The Phase 11 documents record it as still on: it is one of the open dashboard items.
- **Sign-in protection:** CAPTCHA and the leaked-password check are off, per the same documents. SONORA has no rate limit of its own on sign-in, sign-up and password reset (Stage 9 report, section 8), so one of the two is worth switching on before an open launch.
- **Row Level Security** is on for every table; the rules are in the migrations and are rehearsed by the database tests.
- **Migrations** are run by you, by hand, in the SQL Editor, one at a time. Say "Copy migration 21" (or 22) and I put the file on your clipboard and check the copy; I never run one.

| Migration | What it adds | Needed by | State |
| --- | --- | --- | --- |
| 1 to 20 | everything up to Phase 11 | the live site | live (per the documents) |
| **21** `account_trust` | reports, "download my data", account deletion | Settings pages (they say "not available yet" until it is run) | **not run** |
| **22** `discover_block_filter` | rooms hosted by someone you blocked no longer appear in Discover or in the universe | Stage 4's real rooms (works without it; the blocked host's room is simply still listed) | **not run** |
| **23** `members_control_playback` | every member of a room can play, pause and change the song, not only the host and moderators | rooms work without it, with the older rule | live (run 2026-12-20) |
| **26** `user_management` | User Management in the Control Room (directory, profiles, suspensions, warnings, notes, roles, export) and the rule that a suspended or deactivated member is stopped. Three new tables, no existing table changed (see [docs/USER_MANAGEMENT_ARCHITECTURE.md](../USER_MANAGEMENT_ARCHITECTURE.md)). Run `supabase/checks/26_before.sql` first and `26_after.sql` after; exact steps in [docs/ADMIN_STAGE_03_PRODUCTION_READINESS.md](../ADMIN_STAGE_03_PRODUCTION_READINESS.md) | the Users section says the migration is missing; members are not affected (the member gate fails open) | **not run yet** |
| **25** `admin_overview` | the Control Room's Overview (cards, charts, live rooms, activity feed and its live updates; see [docs/ADMIN_STAGE_02_REPORT.md](../ADMIN_STAGE_02_REPORT.md)). It adds functions, triggers and one index, and changes no table | the Overview shows "the latest migration (25) has not been run yet" instead of numbers; nothing else is affected | **not run yet** |
| **24** `admin_foundation` | the Control Room at `/admin` (see [docs/ADMIN_ROLES_AND_PERMISSIONS.md](../ADMIN_ROLES_AND_PERMISSIONS.md)) | `/admin` only: nobody can enter it until this is run | live (run 2026-12-20) |

Each of 19 to 22 has a matching file in `supabase/rollbacks/`. Make an export of the database first: on the Free plan there is no automatic backup ([docs/BACKUP_AND_RECOVERY.md](../BACKUP_AND_RECOVERY.md)).

## 4. Build commands

```bash
npm ci
```

```bash
npm run build
```

```bash
npm run start
```

Vercel runs the first two by itself. Node 22. Before any release, on this computer:

| Command | What it proves | Takes |
| --- | --- | --- |
| `npm run typecheck` and `npm run lint` | no type or lint errors | 1 min |
| `npm test` | unit and database tests (3,300 or so) | 1 min |
| `npm run e2e` | browser tests in Chromium, on the production build | 2 min |
| `npm run e2e:cross` | the same in Firefox and Safari's engine | 2 min |
| `PERF_DEVICES=phone npm run perf:lab`, then `PERF_DEVICES=desktop,desktop-software,desktop-no3d npm run perf:lab` | page size and speed budgets. Run it in these two halves: in one piece it reaches its own ten-minute limit | 12 min |
| `npm audit --omit=dev` | no known vulnerability in what ships | seconds |
| `npm run launch:check` | what the repository says about readiness | seconds |

If the 3D scenes changed, retake their still pictures against a running copy: `node scripts/capture-universe-stills.mjs <address>` and `node scripts/capture-finale-stills.mjs <address>` (the second prints where the power control is in the picture; copy that number into `globals.css` if it changed).

## 5. Deployment procedure

A merge into `main` on GitHub publishes the site: Vercel builds it and switches over if the build succeeds. A failed build leaves the old site running.

1. **Decide what goes.** The redesign's stages are stacked: `stage-8-finale` contains Stages 4 to 8, and `stage-9-final` contains everything. One pull request from the last branch you want brings all of it.
2. **Push that branch** (only on your word) and open a pull request into `main`. GitHub runs type check, lint, unit tests, a build and the Chromium browser tests, plus the audit. Vercel builds a preview copy of the branch.
3. **Wait for green checks.** One older browser test (the sign-in form by keyboard) is unsteady on a busy computer; if it is the only failure, run the checks again before deciding.
4. **Merge** (only on your word). Watch the build in Vercel and read the `[SONORA environment check] production build` lines in its log.
5. **Run the checks in section 6.**
6. **Migrations, if you want what they add:** 22 any time (it only hides more); 21 following Stage 2 of the Phase 12 runbook, with throw-away accounts, because a deleted account is gone for good.

Do not: push straight to `main`, change a Vercel setting and expect it to apply without a new deployment, or run a migration without an export.

## 6. Post-deployment checks

```bash
npm run launch:check -- --live https://sonora-qyc5.vercel.app --expect hidden
```

It asks the live site read-only questions: health, the security headers, robots.txt and "noindex", the nine public pages, that `/dashboard` sends a stranger to sign in, the sharing picture and the manifest.

Then by eye, signed out:

| Look at | Expect |
| --- | --- |
| Home page on a computer | the 3D universe; scrolling moves the camera through seven stations; the list at the right edge works |
| Bottom of the home page | the sound sculpture; the power control turns it off and on; the links open |
| Home page on a phone | the still picture, six cards, the footer's picture; "View in 3D" works |
| `/privacy`, `/status` | the page, and the footer with its picture |
| `/login` | the form; Tab walks every field |

Signed in (your own account): Home, Discover, Rooms, Friends, Library each open, with their 3D band on a computer; a room opens with its 3D header; music still plays in a room you know.

What only two people on two devices can show (never yet done for most of it): joining a room by link, chat arriving, the queue staying in step, friend requests. The list is in [docs/MANUAL_TEST_CHECKLIST.md](../MANUAL_TEST_CHECKLIST.md).

## 7. Rollback considerations

- **The site:** in Vercel, Deployments, promote the previous deployment. It takes seconds and needs no code change. Or revert the merge commit on GitHub, which publishes the old code again.
- **Settings:** put the old value back and redeploy.
- **The database:** `supabase/rollbacks/` has a file for each of migrations 19 to 22; how and when to use them is in [docs/MIGRATION_ROLLBACK.md](../MIGRATION_ROLLBACK.md) (that document still says "21 migrations" and "three rollbacks": there are 22 and four). Rolling back 21 after people have used it loses their reports and export records. Older migrations have no rollback file.
- **What cannot be undone:** a deleted account; what a search engine copied while indexing was on; anything pushed to the public GitHub repository.
- **The redesign needs no database change of its own** except migration 22, so going back to an earlier deployment is always safe for the data.

## 8. Known limitations

**Yours to decide or do before an open launch** (the launch check lists them):

- who operates SONORA, the governing country, a support email address, the minimum age; and a legal review of the five draft documents
- migration 21, seen working live, then the `accountTrustVerified` switch
- the final version number and a dated changelog section (the version is still `0.12.0-rc.1`)
- the 17 blockers of the launch checklist: backups, your own email sender, two-step sign-in on the dashboards, branch protection, the relay for voice, and the rest

**Technical:**

- **Set `SONORA_COOKIE_SECRET` in Vercel** if it is not there: without it the cookie that holds the Spotify token is not sealed (the build log warns).
- **The security policy for scripts (CSP) is in report-only mode:** it reports what it would block and blocks nothing yet. Turning it on is a decision for after a quiet period of reports.
- **No backups** on the current Supabase plan, and **no monitoring or alerts**.
- **Functions run in Washington and the database is in Seoul,** so every signed-in page pays for the distance.
- **Spotify is limited to you and your listed testers** until Spotify approves the app, and Spotify playback is never synchronised between listeners (its rules forbid it). YouTube rooms are private-only.
- **The second Vercel project, `sonora`,** still builds every push; it has no settings and should be deleted.
- **The GitHub repository is public.**
- **Never tested on a real phone or tablet, with a screen reader, or (for most features) by two people at once.**

Stale statements in the older documents, so they do not mislead: `DEPLOYMENT.md` ("not deployed yet"), `DEPLOYMENT_APPROVAL.md` and `RELEASE_SUMMARY.md` ("nothing committed"), `RELEASING.md` ("nothing has run on GitHub"), `PRODUCTION_READINESS.md` (old test counts). Phase 12 and the first three stages of the redesign have been merged and published since they were written.
