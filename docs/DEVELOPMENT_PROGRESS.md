# SONORA: Development Progress

This file tracks the 12 development phases. It is updated at the end of every phase. A box is ticked only when the thing was actually done or run; anything not done stays unticked or is listed under "Not done".

**Last updated:** 2026-12-13, music sources approved (migration 2 being run; live checks pending).

## Summary

| # | Phase | Status |
| --- | --- | --- |
| 1 | Foundation, initialization and architecture | **Approved** (2026-12-12) |
| 2 | Design system, website and app shell (delivered as the complete premium website frontend) | **Approved** (2026-12-12) |
| 3 | **Real authentication and user profiles** (delivered scope; combines the plan's phases 3 and 4, see note below) | **Approved** (2026-12-13). Live-tested for sign-up, sign-in, profile, picture and sign-out. Email-link, reset and change-password flows are **not yet tested live** (carried forward, see the Phase 3 section) |
| 4 | (plan) Authentication and profiles | **Covered by Phase 3**, see the note under the table |
| 5 | Friends | **Approved** (2026-12-14). Basic and real, built inside the Rooms phase; blocking and privacy settings still to do; see [PHASE5_ROOMS_INVITATIONS.md](PHASE5_ROOMS_INVITATIONS.md). |
| 6 | Rooms and invitations | **Approved** (2026-12-14). Migrations 6 and 7 run live and confirmed present. In live use: a second account joined a room and was made a moderator (seen in the database). Friend requests and invitations between two accounts were not separately confirmed. |
| 6b | **Real-time listening engine** (your brief calls this "Phase 6"; see [PHASE6_LISTENING_ENGINE.md](PHASE6_LISTENING_ENGINE.md)) | **Approved** (2026-12-14), live as commits `aada9ed` and `2d0a12e` (the second fixed a phone-menu bug that left the next page unclickable). Migration 8 run live by you (columns and functions confirmed). Seen live in the database: a second account joined, a moderator role change, "started a song" lines, and 13 saved changes of the shared playback state. **Not confirmed live:** the second account hearing the music in step, the queue reaching the second account, likes and playlists after a refresh, and a real reconnect. |
| 7b | **Real-time voice chat** (your brief calls this "Phase 7"; see [PHASE7_VOICE_CHAT.md](PHASE7_VOICE_CHAT.md)) | **Approved** (2026-12-14), after a live two-person test backed by Supabase logs. Peer-to-peer WebRTC audio with Supabase signaling, a floating voice panel with real-audio visuals, microphone controls. 218 new tests, plus a real-WebRTC check in a browser with synthetic microphones. Migration 9 run live; first version committed (e5c7322) and published. **Addition built, not yet committed: the room video and voice keep going while you move around the app (floating video window, voice built into the room page, 51 more tests).** **Not tested with two real people on two devices, on a real iPhone, or with a TURN relay** (see the report). |
| 8b | **Real-time screen sharing** (your brief calls this "Phase 8"; see [PHASE8_SCREEN_SHARING.md](PHASE8_SCREEN_SHARING.md)) | **Approved** (2026-12-14), after a live two-person test backed by Supabase logs. One presenter per room shares a screen, window or tab through the browser's own picker; up to 6 members watch, peer to peer; separate from voice and music. Migration 10 run live; published (0c1fe4c). A small follow-up (the Screen card re-checks by itself) is built, not yet published. 191 more tests (1,687 in all), checked with real WebRTC video in a browser. **Not tested on a real phone or with a TURN relay** (see the report). |
| 9b | **Real-time messaging, direct messages and media sharing** (your brief calls this "Phase 9"; see [PHASE9_MESSAGING.md](PHASE9_MESSAGING.md)) | **Approved** (2026-12-14), published as `114d809`. Room chat, private messages between friends, files in a private bucket, reactions, replies, edits, pins, @mentions, real notifications, search. Migration 11 and the `chat-media` bucket run live by you and read back from the dashboard. Seen live in the database: 2 messages from your account in one room, 2 room-message notifications for two other members, your read position. **Not confirmed live: a second account sending or receiving, private messages, file uploads against real Storage, reactions, replies, edits, pins** (the report is exact about this). 330 more tests, plus real-browser checks against an in-page fake server and the live project. |
| 9c | **Emoji, stickers and GIFs in chat** (your request on 2026-12-14; see [PHASE9_MESSAGING.md](PHASE9_MESSAGING.md) section 11) | **Approved** (2026-12-14), published as `17bf0c4`. Emoji picker with search and recents, 20 stickers drawn by SONORA, GIF search through GIPHY. Migration 12 (`20261214240000_stickers_gifs.sql`) run live by you and read back from the dashboard. Seen live: an emoji-only message sent from the picker. **No sticker or GIF sent yet; GIFs need a free `GIPHY_API_KEY` (not set).** 2,094 of 2,095 tests pass (the one failure is an older queue-order test that fails now and then on equal timestamps, not caused by this work). |
| 10a | **Phase 10, step A: privacy, blocks, follow and public profiles** (see [PHASE10_PLAN.md](PHASE10_PLAN.md) and [PHASE10A_SOCIAL_FOUNDATIONS.md](PHASE10A_SOCIAL_FOUNDATIONS.md)) | **Approved** (2026-12-15, with 10B to 10D), published as `55fe512`. Built 2026-12-14. Real privacy settings, blocking, follow/unfollow, a profile page for everyone (`/u/name`), cover pictures. Migration 13 (`20261214250000_social_foundations.sql`) **run on the live project by you (2026-12-14) and read back from the dashboard**; published. Seen live: your profile loads through the real function, Privacy shows the saved default, a real second account shows only the limited card. 137 more tests (2,232 in all), checked in a real browser with made-up people and against the live project's "not available yet" state. **Not tested with two real accounts or against real Storage (approved without that test).** The feed, statistics, achievements, discovery and notifications are later steps (10B to 10F). |
| 10b | **Phase 10, step B: the listening record and Insights** (see [PHASE10B_LISTENING_RECORD.md](PHASE10B_LISTENING_RECORD.md)) | **Approved** (2026-12-15, with 10A, 10C and 10D), published as `80e5d90`. A server-checked record of real listening time (heartbeat every 30 seconds, only real elapsed time between two good heartbeats, one session at a time, verified YouTube time kept apart from Spotify time reported by the player), and an Insights page with totals, trend, streaks, daily chart, songs, genres, companions and ranges. Migration 14 (`20261214260000_listening_record.sql`) **run on the live project by you (2026-12-15) and read back from the dashboard**; published. 116 more tests (2,348 in all), checked in a real browser with made-up numbers and against the live project's "not available yet" state. **The heartbeat has never run in a real browser against a real room; that is untested (approved without that test).** Nothing before the migration runs can be counted. |
| 10c | **Phase 10, step C: achievements** (see [PHASE10C_ACHIEVEMENTS.md](PHASE10C_ACHIEVEMENTS.md)) | **Approved** (2026-12-15, with 10A, 10B and 10D), published as `93481fd`. Eight achievements decided only by the database from real records (First Listen, Social Butterfly, Room Explorer, Night Owl, Music Companion, Room Creator, Voice Pioneer, Community Star), unlocked once at the moment the real thing happens, with progress, an Achievements page, an animated reveal, a badge showcase on profiles with its own privacy switch, and voice time counted for Voice Pioneer. Migration 15 (`20261214270000_achievements.sql`) **run on the live project by you and read back from the dashboard (2026-12-15)**; published. 95 more tests (2,443 in all), checked in a real browser with made-up achievements and against the live project's "not available yet" state. **Never run with a real unlock: untested for real (approved without that test).** The bell entry for an unlock moves to step 10F. |
| 10d | **Phase 10, step D: the social feed** (see [PHASE10D_SOCIAL_FEED.md](PHASE10D_SOCIAL_FEED.md)) | **Approved** (2026-12-15, with 10A to 10C), published as `a3d512f`. A Feed page of what you, your friends and the people you follow really did in public rooms (opened, joined, listened in, unlocked an achievement, followed), recorded by the database at the moment it happened, filtered by a fifth privacy choice, blocks and the room's present state on every read; filters, endless scrolling, reactions, removing your own items, a "Listening now" card, live "new activity" notice, a real Home block replacing the sample list; Community Star also counts feed reactions. Migration 16 (`20261214280000_social_feed.sql`) **run on the live project by you and read back from the dashboard (2026-12-15)**; published. 132 more tests (2,575 in all), checked in a real browser with made-up people and against the live project's "not available yet" state. **Never run with a real item: untested for real (approved without that test).** Reaction and follow notifications move to step 10F. |
| 10e | **Phase 10, step E: discovery and communities** (see [PHASE10E_DISCOVERY.md](PHASE10E_DISCOVERY.md)) | **Approved** (2026-12-15), published as `485adcc`. Built 2026-12-15. Room tags; a richer public-room list (search by name, description or tag; filters by source, category and tag; sorts Newest, Popular, Trending, Listening now; each card shows moderators, who is listening now, who joined today and which of your friends are in); room reporting that the host and moderators read without the reporter; a People page with explained suggestions (friends in common, shared genres, a shared room, shared artists, follows you) and a search, only for people who chose to be found and never anyone blocked. Migration 17 (`20261214290000_discovery.sql`) **run on the live project by you and read back from the dashboard (2026-12-15)**; published. **Never run for real: untested for real (approved without that test).** Reporting notifications move to step 10F. |
| 10f | **Phase 10, step F: notifications, polish and the final regression** (see [PHASE10F_NOTIFICATIONS.md](PHASE10F_NOTIFICATIONS.md) and the whole-phase [PHASE10_FINAL_REPORT.md](PHASE10_FINAL_REPORT.md)) | **Approved** (2026-12-15, "Approve 10F", without a reported real test). Built 2026-12-15, committed as `7c75475` and pushed. Migration 18 run on the live project by you and read back from the dashboard (2026-12-15).** New bell lines (new follower, achievement, feed reaction, room report with no reporter named, room join, opt-in room suggestion) with their own switches under Settings, Notifications; rolled into one line each, a daily cap on suggestions, nothing about yourself or between blocked people, lines removed when they stop being true. Migration 18 (`20261214300000_notifications.sql`) is live; the code is not. **No real notification has ever been made by a second account.** This closes Phase 10 (Phase 11 not started). |
| 11a | **Phase 11, step A: security hardening** (see [PHASE11A_SECURITY.md](PHASE11A_SECURITY.md); audit and plan in [PHASE11_AUDIT_AND_PLAN.md](PHASE11_AUDIT_AND_PLAN.md)) | **Approved** (2026-12-15). Built 2026-12-15, committed as `40b4501`, pushed and live. Migration 19 run on the live project by you and read back from the dashboard (2026-12-15): `private` schema with 10 functions, `api_take` present, `private` not exposed by the Data API, Security Advisor warnings 119 to 110.** A cross-user attack test over the whole database (every function a signed-in person can call, with a stranger's private ids: no leak, no change); ten membership helper functions closed to browsers (policies use private copies); search, library, save, GIF, voice and friend-request limits counted in the database instead of server memory; the Spotify cookie encrypted (optional secret `SONORA_COOKIE_SECRET`); the unused Supabase-secret, LiveKit and music-provider settings removed; a truthful `/status` page; a Content-Security-Policy in report-only mode with a report route. Migration 19 (`20261214310000_security_hardening.sql`) is live; the code is not. **You reported that rooms and chat still load after the migration (2026-12-15); I could not see it myself (the Browser pane is signed out).** |
| 11b | **Phase 11, step B: database performance** (see [PHASE11B_DATABASE_PERFORMANCE.md](PHASE11B_DATABASE_PERFORMANCE.md)) | **Approved** (2026-12-15). Built 2026-12-15, committed as `755f533` and pushed. Migration 20 run on the live project by you and read back from the dashboard (2026-12-15): the three new indexes present, the old one gone, 227 functions, unindexed-foreign-key suggestions 12 to 10.** Every hot function timed on generated data (3,000 and 10,000 people, up to 1.4 million messages) with the query plans read; four costs that grew with the whole database now grow with the person's own data: message search (842 to 3.5 ms at 10,000 people), the unread counts on every page (109 to 1.4 ms), people suggestions (859 to 97 ms), public room browsing (95 to 10 ms) and deleting an account (244 to 29 ms, three missing indexes). Same answers (1,100+ before/after comparisons); unread counts stop at 100. Migration 20 (`20261214320000_query_performance.sql`) is live; the measuring tool and tests are not committed. **You reported that the live site works well after the migration (2026-12-15); I could not see it myself (the Browser pane is signed out).** `npm run perf:db` re-measures. |
| 11c | **Phase 11, step C: frontend and real-time efficiency** (see [PHASE11C_FRONTEND_REALTIME.md](PHASE11C_FRONTEND_REALTIME.md)) | **Approved (2026-12-15). Built 2026-12-15, committed as `5d7dfc0`, pushed and live. App code only: no migration, no setting, no new dependency.** One live connection and one token per tab instead of one per page, chat, voice, screen and heartbeat (real browser: 1 socket and 1 token for a cold start and for moving around, was +1 socket and +2 tokens per page; room tab with voice and screen in the stand-in test: 7 sockets and 18 tokens to 1 and 1). The room part of the app is fetched only near rooms (97 KB less on every other page); six images load lazily. 54 new tests (2,873 in all), 61 deliberate breaks, and a real-browser check that found and fixed a 3-socket bug on the room page. Two-person live tests, voice/screen between real browsers and a phone are still untested. |
| 11d | **Phase 11, step D: reliability and observability** (see [PHASE11D_RELIABILITY.md](PHASE11D_RELIABILITY.md)) | **Approved (2026-12-15). Built 2026-12-15, committed as `82abb68`, pushed and live (`/api/health/ready` answers ready). App code only: no migration, no setting, no new dependency, no service.** A safe structured logger (codes, counts and states only; secrets, emails, ids and typed sentences are cut out), one `reportError` (server: a log line; browser: a scrubbed report to a new route, capped at 10 per page), an attach point for a monitoring service (nothing attached), counts and states of the live connection, voice and screen on every report, error boundaries around voice, screen, chat, the video window, the player and the room's live part plus an in-shell error page (the sidebar, music and calls stay), unexpected failures logged where they were swallowed, and `GET /api/health/ready` (database and sign-in really answer; ready or degraded, nothing else). 73 new tests (2,946 in all), about 90 deliberate breaks, four real faults found and fixed (one only visible in the real browser). Degraded answer against a really broken Supabase and forced failures of each real mount point are not tested. |
| 11f | **Phase 11, step F: accessibility, tests and readiness** (see [PHASE11F_ACCESSIBILITY_TESTS_READINESS.md](PHASE11F_ACCESSIBILITY_TESTS_READINESS.md), [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md) and the whole-phase [PHASE11_FINAL_REPORT.md](PHASE11_FINAL_REPORT.md)) | **Approved (2026-12-15). Built 2026-12-15, committed as `8b28d79`, pushed and live. No migration.** Accessibility audit of every main page in your real browser (both themes): field and switch edges raised to 3:1, heading levels, 24-pixel targets, one light-theme label; a Playwright browser suite (86 tests, public side, desktop and phone size; one new dev-only package, with your OK); two flaky database tests made exact; backup and recovery plan (no backup exists, no restore rehearsed); migration checklist, notes for all 20, rehearsed rollbacks for 19 and 20; environment checklist; the readiness verdict. **11E (load tests) not done.** 2,955 tests + 86 browser tests. |
| 12 | **Phase 12: production deployment, final QA and official launch** (see [PHASE12_AUDIT_AND_PLAN.md](PHASE12_AUDIT_AND_PLAN.md)) | **Step 1 (the launch audit) done 2026-12-15. Step 12A (foundations: a build that refuses wrong settings, GitHub checks, release rules, search and sharing files with indexing still off, honest wording) built and tested 2026-12-15, **approved 2026-12-15** (not committed); see [PHASE12A_FOUNDATIONS.md](PHASE12A_FOUNDATIONS.md). **Step 12B (trust: six draft legal pages, account deletion and data download, reporting people and messages, a moderation routine; migration 21 written, NOT yet run) built and tested 2026-12-15, waiting for your approval;** see [PHASE12B_TRUST.md](PHASE12B_TRUST.md). **12B approved 2026-12-15** (not committed). **Step 12C (test project and live tests): you chose D on 2026-12-16 (no test project for now), so the live parts are unproven.** Supabase's Free plan allows only 2 active projects and you have 2, so the test project cannot be made without upgrading or pausing one; the guard, runner, pre-flight, one-paste setup, two browser specs and the guides are built and tested offline, the live specs have never run; see [PHASE12C_TEST_SETUP.md](PHASE12C_TEST_SETUP.md). **Step 12D (performance and compatibility: lab page speed with budgets, page weight, live and database timings, Firefox and WebKit; no product code changed) measured and tested 2026-12-16, waiting for your approval;** see [PHASE12D_PERFORMANCE_COMPATIBILITY.md](PHASE12D_PERFORMANCE_COMPATIBILITY.md). **12D approved 2026-12-16** (not committed). **Step 12E (the landing page: honest copy, FAQ, "what to expect today", trust section, illustrations labelled, an owner's launch switch; no real screenshots because there is no test project) built and tested 2026-12-16, waiting for your approval;** see [PHASE12E_LANDING.md](PHASE12E_LANDING.md). **12E approved 2026-12-16** (not committed). **Step 12F (the launch pack and the Step 13 approval package: decision page, 17-blocker checklist, deployment runbook, monitoring guide, release summary, `npm run launch:check`; version `0.12.0-rc.1`) written and tested 2026-12-16; waiting for your decision, nothing deployed;** see [PHASE12F_LAUNCH_PACK.md](PHASE12F_LAUNCH_PACK.md) and [DEPLOYMENT_APPROVAL.md](DEPLOYMENT_APPROVAL.md). **Phase 12 is complete as far as it can go without a deploy decision, a test project and the owner's dashboard actions.** Read-only look at the repository, your Supabase, Vercel and GitHub dashboards and the live site. New findings: functions in Washington but database in Seoul (readiness about 1.0 s against 0.13 s), no privacy policy / terms / account deletion / support contact (YouTube requires a privacy policy), production and development share one Supabase project, invented sample content and untrue footer copy still on screen, provider limits (YouTube about 100 searches a day; Spotify development mode may now be 5 users), no CI or branch protection and two-step sign-in off on Vercel. **Ten decisions for you** in section 10. 11E (load tests) is folded into 12C. |
| 7 | Chat and sharing | **Built under your own Phase 9 brief** (row 9b above) |
| 8 | Voice chat | Not started |
| 9 | Screen sharing | **Built under your own Phase 8 brief** (row 8b above) |
| 10 | Licensed music and synchronized playback | Not started |
| 11 | Playlists, notifications and preferences | Not started |
| 12 | Hardening and launch | Not started |

**Numbering note.** The original plan listed Phase 3 as "Database, migrations and access rules" and Phase 4 as "Authentication and profiles". Your Phase 3 brief asked for real authentication and profiles together, so Phase 3 delivered both, plus only the part of the database they need (the `profiles` table and the `avatars` bucket). The other tables and their rules arrive with the feature that uses them (friends, rooms, chat, and so on). The next phase you brief is therefore **not** the plan's old Phase 4; `PROJECT_PLAN.md` still shows the original numbering and has not been renumbered.

Status values: **Not started**, **In progress**, **Complete, waiting for your approval**, **Approved**.
A phase becomes **Approved** only when you say so. The next phase does not begin before that.

## How each phase is closed

1. All tasks ticked or moved to "Not done" with a reason.
2. Lint, type check, unit tests and a production build run, with results written down here.
3. The app is started and the new work is checked in a browser.
4. Report delivered: files created, files modified, features completed, features not completed, known issues, how to test.
5. This file updated. You approve.

---

## Phase 1: Foundation, initialization and architecture

**Status:** Approved by Afnan on 2026-12-12. (Phase 2 followed; see below.)

### Tasks

- [x] Inspected the folder first. It held only my own Phase 0 placeholder files; no Git repository, no lockfile. The old placeholders were replaced, nothing of yours was overwritten.
- [x] Next.js 16.5.1 (App Router) with React 19.3, strict TypeScript, Tailwind CSS 4, ESLint, npm.
- [x] Import alias `@/*`, responsive viewport, theme colour, `noindex` until launch.
- [x] Environment handling: schema, public and server-only files, `.env.example`, Git ignore rules.
- [x] Site configuration (`src/config/site.ts`) and design tokens (`src/app/globals.css`).
- [x] Error page, global error page, not-found page and loading page.
- [x] Foundation status page at `/`, and `GET /api/health`.
- [x] Project structure from the brief created. Folders with no files yet are left empty and are not tracked by Git (see Known issues).
- [x] Six design documents written (`docs/`).
- [x] Music foundation: provider-independent types, provider contract, default-deny rights check, synchronized playback model, empty provider registry.
- [x] LiveKit foundation: naming rules, role-based permission model, strict token request schema. No SDK, no tokens.
- [x] Shared building blocks: validation helpers, `ActionResult` type, `cn()`.
- [x] Baseline security headers.
- [x] Supabase key naming reviewed. Names changed from the brief (see below).
- [x] Git repository initialised on `main`; first local commit made. Nothing pushed, no GitHub repository created.

### Testing (what was actually run)

| Check | Result |
| --- | --- |
| `npm run lint` (ESLint) | Passed, exit code 0, no warnings |
| `npm run typecheck` (`tsc --noEmit`) | Passed, exit code 0. Also passes with no `.next` folder (a fresh clone). |
| `npm test` (Vitest) | **96 tests in 6 files, all passed** |
| `npm run build` (production) | Passed, exit code 0, no warnings. 4 routes, all prerendered as static: `/`, `/_not-found`, `/api/health`, `/icon.svg` |
| `npm audit` | 0 known vulnerabilities |
| Clean-room check: files exactly as staged for Git exported to a new folder, then `npm ci`, lint, typecheck, tests, build | All passed (55 files; `npm ci`, lint, typecheck, 96 tests, build; every exit code 0) |
| `npm run dev` starts | Yes, on port 3300; page loads, no console errors |
| `npm start` (production) starts | Yes, on port 3301; page loads, no console errors |
| Response headers on `/` | `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy` present; no `X-Powered-By` |
| `GET /api/health` | `200`, `{"status":"ok","app":"SONORA"}` |
| Unknown URL | `404` with the not-found page |
| Mobile width (375 px) | Page lays out correctly, no horizontal scrolling |
| Error page | Checked with a temporary page that crashed on click: the fallback appeared and "Try again" recovered the page. The temporary page was deleted and the project rebuilt without it. |
| Secrets in the browser | No secret variable name appears in the browser JavaScript or in the served page. No real `.env` file exists. |
| Test strength check | Deliberately broke safety rules (treating unknown music rights as granted, ignoring the unknown territory rule, allowing LiveKit data messages and the camera) and confirmed tests failed each time. This found a weak test, which was fixed; code was restored and verified identical. |
| Animation fallback | With JavaScript on, the entrance animation ends fully visible. The rule that shows content when JavaScript is off is present in the served page. **Not tested with JavaScript actually disabled.** |

### Not done or not verified

- Supabase and LiveKit are **not installed** and **not connected**. There is no database, no accounts, no rooms, no voice, no screen sharing and no music. This is by design for Phase 1.
- No music provider is chosen. `musicProviders` is empty, so SONORA cannot play any music.
- `global-error.tsx` was **not exercised** (it only appears if the root layout itself fails). `loading.tsx` was **not seen** in a browser (the status page is static, so it never loads slowly).
- No end-to-end browser tests, no accessibility audit tool, no performance audit (Lighthouse) were run.
- Tested in the built-in browser pane only, not in Safari, Firefox or on a real phone.
- Supabase key names and LiveKit grant details came from web search summaries. The documentation sites themselves could not be opened from this environment. Re-verify them at the start of Phases 3 and 8.
- No Content-Security-Policy yet (needs addresses that are not known until later phases).
- No rate limiting, no monitoring.
- Not pushed anywhere; no GitHub repository.

### Known issues and notes

- **Empty folders are untracked.** `features/*`, `hooks`, `lib/supabase`, `public/*`, `tests/e2e`, `supabase/migrations`, and the `(auth)`, `(app)` route groups exist on your disk but contain no files, and Git does not store empty folders. A fresh clone will not show them until files are added. I chose this over adding placeholder files, following your instruction not to create unnecessary empty files.
- **`AGENTS.md`** is a short note that Next.js writes by itself every time `next dev` runs, pointing AI tools at the documentation bundled with Next.js. It is committed so the working tree stays clean. It can be switched off in `next.config.ts` if you do not want it.
- **npm warning about `fsevents`:** an install script that is not covered by npm's new allow-list. It comes in through the test tooling and is not needed (its compiled file ships in the package). Nothing was approved by hand.
- **`motion` instead of `framer-motion`:** same library, current package name. Imports use `motion/react`.
- **Version choices:** ESLint 9 (what npm resolved with `eslint-config-next`), TypeScript 6, Vitest 5 (needs Node 22.12 or newer, so `engines` says so).
- **Cache Components are on** (a starter default). Pages that read cookies must wrap that part in `<Suspense>` from Phase 4.
- **Preview servers:** I added two entries (`sonora` on port 3300 and `sonora-production` on port 3301) to the preview launch file in the folder this session started from (`Claude Code/Autovéra project setup/.claude/launch.json`). The existing AUTOVÉRA entries are unchanged. Both servers are stopped.
- Proposed numbers (rate limits, token lifetime, drift thresholds, upload sizes, field lengths) are starting points, not measured values.

### Decisions needing you (none block Phase 2)

- Which music provider to pursue, and whether version 1 may launch without music.
- Minimum user age and privacy policy.
- Whether profiles are searchable by everyone or only by exact username.
- Whether to keep `AGENTS.md`.

### Completion

- [x] All Phase 1 tasks done or listed under "Not done"
- [x] Tests run and recorded above
- [x] Report delivered
- [x] **Approved by you** (2026-12-12)

---

## Phase 2: Design system, website and app shell

**Status:** Approved by Afnan on 2026-12-12. Depends on: Phase 1 (approved). Scope as briefed: the complete premium website frontend, "Arctic Glass x Liquid Chrome", in a dark theme (Arctic Night) and a light theme (Arctic Pearl). Nothing was committed, pushed or deployed.

**What this phase is, and is not.** It is the whole interface: 11 pages, a design system, two themes, a 3D hero and demo interactions. Everything you see is *demonstration content* (made-up people, rooms, tracks and covers, all labelled as demo). There are no real accounts, database, audio, voice, screen sharing or streaming, and no secrets or outside services are used.

### Tasks

- [x] Read the Phase 1 documents and inspected the repository first; Phase 1 architecture kept (feature folders, dependency direction, validation, security headers, Cache Components). No Phase 1 file or document was deleted.
- [x] Design tokens for both themes (exact brief colours; see "Deviations" below), Instrument Serif headlines and Manrope body text
- [x] Theme system: toggle in every header, "system" option, saved on this device, applied before first paint (no flash)
- [x] Reusable UI kit (button, icon button, glass card, badge, avatar and avatar group, switch, radio group, text field, search bar, filter chips, tabs, modal, drawer, slider, skeleton, empty state, toast) and shared components (music card, track row, playlist card, room card, friend row and card, chat panel, participant list, screen-share panel, music player, theme preview)
- [x] 3D scenes with React Three Fiber and Drei: procedural chrome headphones on a reflective platform (landing), liquid chrome ribbons (sign-up), headphones (sign-in); lazy loaded; static poster fallback
- [x] Landing page `/`: header, hero, feature strip, rooms/music/community sections, showcase, how it works, final call to action, footer
- [x] Sign in `/login` and sign up `/signup` (validation, show/hide password, social buttons shown as "Coming soon")
- [x] App shell for the signed-in pages: sidebar, top bar, notifications menu, persistent demo music player, mobile tab bar and menu
- [x] `/dashboard`, `/discover`, `/rooms`, `/rooms/[roomId]`, `/friends`, `/library`, `/profile`, `/settings`
- [x] Demo interactions (see list below)
- [x] Restyled 404, error and loading screens, plus an in-app "not found" page; updated the `/status` page (Phase 1's page, moved from `/`)
- [x] Unit tests for the new logic (theme, player, search and filters, formatting, artwork helpers, demo-data consistency, forms)
- [x] This file updated

### Routes

`/`, `/login`, `/signup`, `/dashboard`, `/discover` (also `?q=`), `/rooms`, `/rooms/[roomId]` (11 prebuilt ids including `your-room`), `/friends`, `/library`, `/profile`, `/settings`, plus Phase 1's `/status` and `/api/health`.

### Demo interactions (all work in the browser, none touch a server)

Theme toggle and Settings theme previews; search on the dashboard, discover, rooms, friends and library; category and tab filters; Create Room modal (validated, saves a draft on this device and opens `/rooms/your-room`); join a room; demo player (play, pause, next, previous, seek, volume, shuffle, repeat, like) that makes no sound; room chat and emoji reactions with floating emojis and counters; microphone and "room audio" demo toggles; a drawn mock screen-share panel (nothing is captured); copy invite link; friends (accept or decline requests, add friend, invite, join, remove); library tabs and follow toggles; profile editing; settings switches and radio groups, saved on this device.

### Testing (what was actually run)

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passes, no errors |
| `npm run lint` | Passes, no warnings |
| `npm test` | 13 files, **161 tests pass** (Phase 1 had 96; 65 added) |
| `npm run build` | Passes; 27 static pages generated; every route listed above prerenders (`/rooms/[roomId]` is a partial prerender with 11 ids) |
| `npm audit` | 0 vulnerabilities after adding the 3D packages |
| Production server (`npm start`, port 3301) | Every route returns 200; unknown URLs outside the app return a real 404 with the styled page; unknown rooms show the in-app not-found page; security headers present; no `x-powered-by`; no horizontal overflow at 375 px on sign-in, sign-up, status and 404 |
| Browser, dark and light, every route | Rendered and inspected; no horizontal scrolling at 375 px on any signed-in page, landing, sign-in or sign-up |
| Theme | Toggle works in all headers; choice survives reload; "use my device's theme" switch works; Settings radios work |
| Interactions | Rooms (pause/play, mic, reactions, chat, people tab, screen-share demo, invite copy, leave), Create Room validation and draft, friends (accept, add, remove, counts), sign-up and sign-in validation and focus on first error, notifications, settings and profile save and persistence, search and filters, library tabs |
| Counts re-checked after fixes | Friends "Online (8)" shows 8 people; Rooms "Friends" tab shows exactly the 3 rooms with a friend inside; Library "Liked songs (4)" shows 4 |
| Mobile (375 x 812) | Tab bar, compact player, menu drawer (opens, Escape closes, focus returns to the menu button), sign-in, sign-up, settings, rooms, dashboard checked |
| 3D fallbacks | No WebGL (simulated): poster stays, page complete. Reduced motion (simulated): scene draws once then stops (0 draw calls per second, against about 880 normally). Phone width: scene loads, no overflow |
| Keyboard | Skip link is the first Tab stop and moves to main content; controls show a 2 px focus ring in both themes; Escape closes dialogs and the drawer |
| Contrast | Every visible text element on 8 signed-in routes in both themes measured in the browser against its real background, including each colour stop of gradients (about 1,200 elements). Findings fixed (see Deviations); remaining flags are text on cover artwork (always light on dark art, checked by eye) |
| Console | No errors on the pages tested. One library warning: `THREE.Clock is deprecated` (comes from the 3D library, harmless) |

### Deviations from the brief colours (for WCAG AA text contrast)

The brief colours are used everywhere except where they cannot meet 4.5:1 for normal text. Backgrounds, surfaces, borders, accents and highlights are exactly as briefed.

| Role | Brief | Used | Why |
| --- | --- | --- | --- |
| Light, secondary text | `#647D8C` (4.0:1) | `#4B6676` (5.6:1) | Fails AA on Arctic Pearl |
| Light, muted text | `#8499A5` (2.7:1) | `#546D7D` (4.7:1 on the darkest panel) | Fails AA |
| Light, accent for text and buttons | `#477F9B` | `#3A6F88` text; button gradient `#417C97` to `#346680` | White button text needs 4.5:1 |
| Light, warning text | `#A8782E` | `#876020` | Warning text on pearl panels |
| Light, danger text | `#C45362` | `#B0404F` | Danger text on pearl panels |
| Dark, muted text | `#718A98` (3.8:1 on raised panels) | `#8CA4B1` | Raised panels and the player bar |

### Not done or not verified

- **No accent-colour picker** in Settings (not in the brief's required list; the Appearance tab offers the two themes and "system").
- **No real accounts, audio, voice, screen share, streaming, notifications delivery or uploads.** Sign-in just validates the form and opens the dashboard.
- Google and Apple sign-in buttons are shown disabled as "Coming soon" (no brand logos used).
- Opening a playlist, album or artist, and "New playlist", say "coming soon" in a toast.
- An unknown room address (for example `/rooms/nope`) shows a styled "Page not found" page inside the app, but the server answers with status 200 (a "soft 404") because that page streams inside a loading boundary. Addresses outside the app (for example `/does-not-exist`) give a real 404. The site is marked `noindex`, so search engines are not affected. Real rooms in Phase 6 will come from the database and can be handled properly there.
- Tested only in the in-app browser (Chromium). Safari, Firefox and a real phone were not tested. No screen reader was run; labels, roles and focus behaviour were checked by inspection.
- 3D performance was not measured on a real low-end phone.
- Contrast was measured on rendered pages in the browser, not with a separate accessibility tool.
- The landing page header shows a small demo-profile avatar next to "Sign in", following the reference design. It is labelled as a demo profile.

### Known issues and notes

- In development only, the Next.js round "N" badge overlaps the mobile tab bar. It does not exist in production.
- The 3D library logs one deprecation warning (above) until it is updated.
- Previously visited pages are kept alive in the background by Cache Components, so a page you left may still be in memory (hidden). This is normal for the framework.
- `cn()` does not merge conflicting Tailwind classes. Rule used in this phase: to hide a built-in-display component on small screens use `max-sm:hidden` (not `hidden sm:inline-flex`).
- New packages: `three`, `@react-three/fiber`, `@react-three/drei` (and `@types/three` for development).

### Decisions needing you

- Whether to add an accent-colour picker later (Phase 11 preferences would be a natural place).
- Approve the light-theme text colour deviations above, or tell me which brief colours you want kept even if they fail AA.
- Whether the landing header should keep the demo-profile avatar, or show only "Sign in" and "Get started" until real accounts exist.

### Completion

- [x] All Phase 2 tasks done or listed under "Not done"
- [x] Tests run and recorded above
- [x] Report delivered
- [x] **Approved by you** (2026-12-12)

---

## Phase 3: Real authentication and user profiles (delivered; covers plan phases 3 and 4)

**Status:** Built. The migration was run on your Supabase project and the first real account was tested live (details below). The email-link, password-reset and change-password flows are still untested live. **Approved by you on 2026-12-13.** Nothing is committed, pushed or deployed.

### Tasks

- [x] Inspected the repository first; kept the Phase 2 interface and design; followed the Phase 1 architecture
- [x] Installed `@supabase/ssr` and `@supabase/supabase-js` (`npm audit`: 0 vulnerabilities); dev-only `@electric-sql/pglite` for database tests
- [x] Server-side Supabase client, session refresh in `src/proxy.ts`, cookie rules, redirect-safety helpers (`src/lib/auth`, `src/lib/supabase`)
- [x] Pages: `/login`, `/signup`, `/forgot-password`, `/reset-password` (rewritten or new); routes `/auth/confirm` and `/auth/callback`
- [x] Server Actions: sign up, resend confirmation, sign in (with remember me), sign out (this device or all), request reset, set new password, change password
- [x] Route protection for `/dashboard /discover /rooms /rooms/[roomId] /friends /library /profile /settings` with `next` preserved; signed-in users bounced from login and signup
- [x] Migration `20261212190000_profiles_and_avatars.sql`: `profiles` table, new-account trigger (no duplicates), `updated_at` trigger, Row Level Security, privileges, backfill, `avatars` bucket and policies
- [x] Profile page (real name, username, bio, genres, interests, join date, email-confirmed badge), Edit Profile form, avatar upload with preview, progress, replace and remove
- [x] Settings: real Account section (email, confirmation status), Change password, Sign out and Sign out of all devices; appearance and saved preferences kept
- [x] Navigation, top bar, sidebar, landing header, dashboard greeting, demo room and friends screens use the real signed-in person where "you" appears
- [x] Docs: `SUPABASE_SETUP.md` (new), `.env.example`, README, `DATABASE_SCHEMA.md`, `SECURITY_PLAN.md`, `API_CONTRACTS.md`, `TECHNICAL_ARCHITECTURE.md`, this file
- [x] Migration run on the live project and checked (you ran it; verified from your screenshot and a read-only check from my side)
- [x] Site URL, Redirect URLs and email templates saved by you (not readable from here, so not independently verified)
- [x] Live test of sign-up, sign-in, profile, edit profile, picture upload and removal, protected-route redirects, sign-out (see below)
- [ ] Live test of the email confirmation link, password reset by email and password change (see "Not done or not verified")

### Testing: what was actually run

| Check | Result |
| --- | --- |
| `npm run lint` | Passed, no warnings |
| `npm run typecheck` | Passed |
| `npm test` (Vitest) | **273 tests in 18 files passed** (was 161 in 13 files). New: redirect safety, cookie policy, auth error mapping, profile helpers, same-origin check, and 37 database tests |
| `npm run build` (production, clean `.next`) | Passed. New routes appear: `/forgot-password`, `/reset-password`, `/auth/confirm`, `/auth/callback`, `/api/v1/profiles/me/avatar`; the proxy is recognised |
| `npm audit` | 0 vulnerabilities |
| Credentials scan | The supplied key and project address appear only in the Git-ignored `.env.local`; not in code, docs or the browser bundle; no secret-key marker in the browser bundle |

**Database tests (local simulation, not live).** `tests/db/` runs the **real migration file** in an embedded Postgres (PGlite) with a small stand-in for Supabase's `auth` and `storage` schemas. They prove, in that simulation: the migration can run twice; RLS is on; the trigger creates exactly one profile per account, with unique usernames for twelve people with the same name, and a safe fallback for hostile or empty names; every constraint (username, name, bio, tags, avatar path); a user can read and edit only their own row, cannot change `id` or timestamps, cannot create or delete anyone else's; signed-out visitors have no access; storage lets a user write only in their own folder and refuses other buckets. A deliberate check that breaking a grant makes a test fail was also done.

**Live checks against the real Supabase project (publishable key only, read-only or negative paths).**

- Project reachable; email sign-up enabled; **Confirm email is on**; only the email provider is enabled.
- Probing found that **the `profiles` table does not exist yet** (migration not run).
- Signed-out requests to all eight protected pages redirect to `/login?next=...`; public pages return 200; `/auth/confirm` and `/auth/callback` without a token redirect to the expired-link screen; a forged session cookie is rejected.
- In the browser: empty login submit shows field messages; an unknown email and made-up password produced SONORA's generic "do not match" message (a real round trip to Supabase); a password-reset request for an unknown address produced the neutral "if there is an account" message; opening `/reset-password` without a recovery session shows the expired panel and no form; sign-up with invalid inputs is stopped in the browser. Light theme and a 375 px phone width were looked at.
- **No account was created** during testing.

**Live checks with a real account (you signed up and signed in; I watched the app, the server log and the network).**

| What | Result |
| --- | --- |
| Migration on the live project | `profiles` table exists with 3 RLS policies; a signed-out visitor is refused ("permission denied"); the `avatars` bucket exists (public path answers "object not found", a made-up bucket answers "bucket not found") |
| Sign-up | Accepted twice (one with a mistyped address, which left an unconfirmed stray account for you to delete in the dashboard). The "check your email" screen showed. "Send again" was refused by Supabase's email limit and SONORA showed its plain-language message |
| Profile created by the database trigger | Yes: a profile with your sign-up name and a generated username (`@afnan_...`) existed at first sign-in. The suffix on the username suggests the clash handling ran, because the first sign-up used the same name (not independently confirmed) |
| Sign-in and session | Signing in with email and password worked; the session stayed valid across about twenty page loads and full reloads; a wrong password produced the generic "do not match" message |
| Signed-in pages | `/dashboard /discover /rooms /rooms/chill-vibes /friends /library /profile /settings` all opened (200). Profile and Settings show your real name, username, email and "Confirmed". Demo numbers are labelled Demo |
| Signed-in visitors on `/login`, `/signup` | Redirected to `/dashboard` |
| Edit profile | Saved a bio, a genre and an interest, they showed on the profile and survived a full reload; then restored to empty |
| Picture upload | An 800 x 600 PNG (about 450 KB) was stored as a 512 x 512 WebP of about 4.5 KB in your own folder of the `avatars` bucket and was served publicly |
| Picture removal | Profile returned to the initial-letter avatar and Storage answered "object not found" for the file. Note: the old address kept answering from Supabase's cache for a while (see known issues) |
| Sign-out | Ended the session; all four protected pages then redirected to `/login?next=<page>`; the landing page shows "Sign in" |
| Cleanup | The test bio, genre, interest and picture were removed again |

### Not done or not verified

**Not verified against live Supabase** (none of these has been performed, so none is reported as passing):

- the confirmation link working end to end. The email arrived and the account is confirmed, but the link landed on SONORA's "link expired" screen (server log: a sign-in from `/login?error=link_expired`). The likely cause is a default-style link (PKCE) opened in a different browser than the one used to sign up, which confirms the address on Supabase but cannot finish a sign-in. Check that the "Confirm sign up" template saved with the `/auth/confirm?token_hash=` link. Not retried because of the 2 emails per hour limit
- `/auth/confirm` with a real token
- the reset email arriving, the reset link, setting a new password, changing the password in Settings (these would use the same email limit)
- remember me on and off (cookie lifetime), sign out of all devices, sign-out in a second tab
- a sign-in that returns to the page you were sent from (`next`), which needs a password to be typed
- the live Row Level Security rules between two real, confirmed accounts (only one confirmed account exists; the rules are verified only in the simulation, plus the signed-out refusal above)
- a "username already taken" message live

**Not built (by design, stated on screen where visible):** changing the account email; account deletion (Settings shows "coming soon", disabled); multi-factor; Google and Apple sign-in (buttons are disabled placeholders); SONORA's own rate limiting (Supabase's limits only); server-side re-encoding of avatars; friends, rooms, real-time, LiveKit, voice, music sync, screen sharing and persistent chat (all untouched, as the brief required).

### Known issues and notes

- Supabase's built-in email service sends **2 emails per hour** for the whole project and only to members of your Supabase organisation. Testing sign-up for real needs your own address in that organisation or a custom SMTP provider.
- The `profiles` select policy is own-row only. Friends and room members will see each other's names only after later migrations widen it.
- The client insert policy on `profiles` deviates from the Phase 1 draft ("no client insert"), as the brief requested; it also repairs an account missing a profile.
- Some email scanners open links before the person does and use up the one-time token; the expired-link screen then offers a new one.
- **A removed or replaced picture can stay visible at its old exact address for a while.** Supabase caches public files for up to a year; the file itself is deleted (checked), and a new picture always gets a new random address, so only someone who already has the old address could still see it. Fixing this means signed or short-lived pictures; decide before launch.
- The same sign-up name gets a different username each time (for example `@afnan_74923a`), so the first person with a name does not necessarily get the plain one. You can change it in Edit profile.
- Development only: Next.js printed a red "`Date.now()` while prerendering" error on every signed-in page. It came from the Supabase library reading the clock, not from broken pages. Fixed by one line in `src/lib/supabase/server.ts` (`await io()`); confirmed gone in the development log and the production build still passes.
- The mistyped-address sign-up left an unconfirmed account in your Supabase Users list; delete it there if it is not yours.
- `src/hooks/use-demo-profile.ts` was removed (nothing needs it now). Demo content that remains is labelled "Demo".

### Decisions needing you

- Run the migration, set the redirect URLs and email templates (`SUPABASE_SETUP.md` sections 2, 4 and 5).
- Tell me whether I may create a test account for live testing, and with which mailbox. Alternatively, create a confirmed test user in the dashboard and give me its sign-in details in this chat (they would stay out of the repository).
- Choose when to add a custom email sender (SMTP) and where to host production (the production address is left blank on purpose).

### Completion

- [x] All Phase 3 code tasks done or listed under "Not done"
- [x] Local tests run and recorded above
- [x] Core live flows tested (sign-up, sign-in, profile, picture, sign-out)
- [ ] Email-link, reset and change-password flows tested live
- [x] Report delivered
- [x] **Approved by you** (2026-12-13)

### Open items carried forward (approval does not close these)

- Test the confirmation link, password reset by email and password change live once the Supabase email limit allows (2 per hour on the built-in sender), and check that the "Confirm sign up" template saved with the `/auth/confirm?token_hash=` link
- Delete the unconfirmed account made with the mistyped address (Supabase: Authentication, Users)
- Add a custom email sender (SMTP) before real users, and set the production Site URL and Redirect URLs when a real address exists
- Decide how removed pictures should behave given Supabase's public-file cache
- Not built: email change, account deletion, SONORA's own rate limiting, server-side picture re-encoding, multi-factor, social sign-in

---

## Music sources (SONORA Music, Spotify, YouTube): approved 2026-12-13 (live checks pending)

**Status:** **Approved** by the owner on 2026-12-13 (approval is for the build as delivered; the live checks below are still to be done), **not committed**. Research is in [MUSIC_SOURCES.md](MUSIC_SOURCES.md) (rules checked 2026-12-13). Built with minimal real rooms: create, join by invite link or code, members, a shared queue, shared playback state for YouTube rooms, live updates, a Spotify sign-in (PKCE, no secret) with a listen-on-your-own-account panel, and a YouTube panel with an opt-in follow-the-host. SONORA Music shows "coming soon". Automated tests, lint, type-check and the production build pass. **Migration 2 was run on the live project on 2026-12-13 (tables confirmed, signed-out access refused), and a signed-in YouTube room test was run live with one account in two tabs (Realtime, queue, host controls, follow-the-host all worked; details in MUSIC_SOURCES.md section 9). Spotify sign-in, token refresh and track lookup also worked live; **the Spotify web player also started, played a track and paused/resumed in the owner's own Chrome (the Browser pane cannot run it: no protected-media support); the harmless `authentication_error` that Spotify's player can report at start-up is no longer shown unless the player really fails to start (see docs/MUSIC_SOURCES.md). Not yet tested live: two separate accounts (RLS), production build, other browsers.** (see MUSIC_SOURCES.md section 9).

---

## Music discovery and personal library: Phase A (real search), built 2026-12-13

**Status:** **Approved by Afnan on 2026-12-13**, not committed. The full brief was split into phases A to G (see [MUSIC_DISCOVERY.md](MUSIC_DISCOVERY.md)); only Phase A is built. Discover is now a real search over Spotify, YouTube and SONORA ("coming soon"). Automated tests (534), lint, type-check pass. Spotify search was tested live; **YouTube search and chart are not tested live because no YouTube API key exists yet.** Liked songs, playlists, the persistent player, artist/album pages and room integration are **not built**.

---

## Music discovery and personal library: Phase B (liked songs, Library, recently played), built 2026-12-13

**Status:** **Approved by Afnan on 2026-12-13**, not committed. Needs you to run **migration 3** (`supabase/migrations/20261213190000_liked_and_recent_tracks.sql`, steps in [SUPABASE_SETUP.md](SUPABASE_SETUP.md) 2c). Design, rules and results are in [MUSIC_DISCOVERY.md](MUSIC_DISCOVERY.md) section 8. 607 automated tests (29 of them database tests for the new tables), lint, type-check and the production build pass. The Library screen and the live Spotify/YouTube detail lookups were checked live; **saving and reading real likes and plays on your Supabase project is not tested live until migration 3 is run.** Playlists, albums, artists, the persistent player and room integration are not built.


---

## Music discovery and personal library: Phase C (playlists), built 2026-12-13

**Status:** **Built, waiting for your approval, not committed.** Needs you to run **migration 4** (`supabase/migrations/20261213210000_playlists.sql`, steps in [SUPABASE_SETUP.md](SUPABASE_SETUP.md) 2d) **after migration 3**. Design, rules and results are in [MUSIC_DISCOVERY.md](MUSIC_DISCOVERY.md) section 9. 703 automated tests (57 of them database tests for the new tables and functions), lint, type-check and the production build pass. The screens and the add/reorder/remove/share flows were checked live in the browser against pretend data and real Spotify/YouTube details; **creating, reading and sharing real playlists on your Supabase project, and the two-account privacy checks on the live database, are not tested live until migrations 3 and 4 are run.** The persistent player, artist/album pages, saved albums, followed artists and room integration are not built.

---

## Music discovery and personal library: Phase D (SONORA's own player and queue), built 2026-12-13

**Status:** **Approved 2026-12-13, not committed.** No migration and nothing to run. Design, provider rules, tests and limits are in [MUSIC_DISCOVERY.md](MUSIC_DISCOVERY.md) section 10 and [SECURITY_PLAN.md](SECURITY_PLAN.md) 14f. 753 automated tests (50 new for the queue and player rules), lint, type-check and the production build pass. In your own Chrome, with your Spotify and YouTube, playing, pausing, seeking, the queue, switching between Spotify and YouTube, songs ending and moving on, the queue panel and Recently played were checked live; the phone layout was checked at 375 px in the built-in browser. Not tested live: Spotify when not connected, a non-Premium account, keyboard-only and screen-reader use, touch devices, two accounts. Open policy questions (Spotify's like rule, YouTube's terms link and Made-for-Kids handling) are listed in section 10. (Artist/album pages, saved albums and followed artists were built next, in Phase E below; room integration is not built.)

---

## Music discovery and personal library: Phase E (artist and album pages, saved albums, followed artists), built 2026-12-13

**Status:** **Approved 2026-12-13, not committed.** Needs you to run **migration 5** (`supabase/migrations/20261213230000_saved_albums_followed_artists.sql`, steps in [SUPABASE_SETUP.md](SUPABASE_SETUP.md) 2e); migrations 3 and 4 are still waiting too. Design, provider rules, tests and limits are in [MUSIC_DISCOVERY.md](MUSIC_DISCOVERY.md) section 11 and [SECURITY_PLAN.md](SECURITY_PLAN.md) 14g. 854 automated tests (101 new: 36 for the database tables, 65 for the code), lint, type-check and the production build pass. In your own Chrome, with your real Spotify, the album page (real cover, artists, date, 14 songs with lengths), Play from an album, the artist page (picture, honest "no biography" note, albums and "Show more"), the Save and Follow failure messages and the Library Albums tab were checked live. **Saving and following for real (migration 5 not run), two accounts on the live database, the phone layout of the new pages and the not-connected states are not tested live.** Spotify provides no artist biography or popular songs to apps, so none are shown or invented. Room integration was built next, in Phase F below.

---

## Music discovery and personal library: Phase F (listening-room integration), built 2026-12-13

**Status:** **Approved 2026-12-13, not committed.** **No migration and nothing for you to run.** Songs can be added to a room's queue from any song's "…" menu ("Add to a room"), a whole album can be added from its page, and each room has "Find songs" (a search limited to the room's own source). YouTube queue rows now show real titles and thumbnails, read live and never saved; every row says which provider and who added it. Design, provider rules, tests and limits are in [MUSIC_DISCOVERY.md](MUSIC_DISCOVERY.md) section 12 and [SECURITY_PLAN.md](SECURITY_PLAN.md) 14h. 877 automated tests (23 new), lint, type-check and the production build pass. In your own Chrome, with your real Spotify and YouTube, I made two private test rooms (both deleted afterwards; your room "Afnan" was not touched) and checked: Find songs for both providers, Add, the room picker (including the "cannot take this" list), a whole album into a Spotify room (13 added, 1 already there, **15 songs in exact album order**), YouTube titles and thumbnails in the queue, and "In the room" for the host's current video. **Not tested live: a second member in a room, the phone layout of the new dialogs, Find songs when Spotify is not connected or YouTube's allowance is used up, a video that cannot be embedded, a full queue from the screen.** Spotify rooms still share the queue, not the sound; rooms have no chat, so "share a song with a room" is the same as adding it to the queue. Phase G (hardening and final report) followed, below.

---

## Music discovery and personal library: Phase G (hardening, signed-out checks, final report), done 2026-12-13

**Status:** **Done, waiting for your approval, not committed.** **No migration.** Every API route, page and Server Action was audited for a sign-in check; one gap was found and fixed (`/playlists` was missing from the protected pages, now listed). A new test file (`tests/unit/route-protection.test.ts`, 84 tests) fails, naming the file, if a future page area, API route or Server Action is added without its check; it was shown to fail when the gap is put back. **Tried signed out, live, against the running server:** 15 protected pages (all sent to the login page), 22 read endpoints plus search for Spotify and YouTube (403 for a stranger, 401 same-site without a login), 3 write requests (403 / 401), and the 2 public routes (200, nothing personal). Scans: no secrets in source, YouTube key only in a header, one fixed-text `dangerouslySetInnerHTML`, all new-tab links safe, `npm audit` 0 vulnerabilities. **Live database check:** your signed-in session read liked songs, recently played, playlists, saved albums and followed artists with no error, so migrations 3, 4 and 5 appear to be applied (inferred, not seen in the SQL Editor). **961 automated tests in 41 files** (84 new), type-check, lint and the production build pass. **NOT done: the live two-account test** (it needs a second account that only you can create); the privacy rules are proven by the database tests, and [MUSIC_DISCOVERY.md](MUSIC_DISCOVERY.md) section 13 has a step-by-step script for you. The brief's 14-point final report is section 14 of that document. Open: no Content-Security-Policy, production headers unchecked, Spotify and YouTube policy questions, phone/keyboard/screen-reader checks of the newest screens.

---

## Phase 4: Authentication and profiles (plan numbering)

**Status:** Delivered inside Phase 3 above. Remaining items from the original Phase 4 list: account deletion, auth rate limits of our own, and the live tests marked above. They stay open there.

---

## Phase 5: Friends

**Status:** **Approved** (2026-12-14). Built basic and real inside the Rooms and invitations work. Details and results: [PHASE5_ROOMS_INVITATIONS.md](PHASE5_ROOMS_INVITATIONS.md).

- [x] Tasks: friend requests (by username); friend list; unfriend
- [ ] Not built: blocking; privacy settings (later)
- [x] Testing: duplicate and reverse requests, limits, access rules (21 database tests)
- [ ] Completion: approved by you; live two-account test

## Phase 6: Rooms and invitations

**Status:** **Approved** (2026-12-14). Migrations 6 and 7 have since been run live and confirmed present. Details and results: [PHASE5_ROOMS_INVITATIONS.md](PHASE5_ROOMS_INVITATIONS.md).

- [x] Tasks: create, join, leave, close and delete rooms; public and private; host, moderator, member roles; invite links and direct invites; member management; discovery; activity list; cover pictures; live updates and online dots
- [x] Testing: role permission matrix, invitation expiry, revocation and limits, capacity (92 + 7 database tests, 26 unit tests); lint, types and build clean
- [ ] Not built: banning
- [ ] Completion: approved by you; live two-account test

## Phase 7: Chat and sharing

**Status:** Not started. Depends on: Phase 6.

- [ ] Tasks: real-time messages; reactions; image, GIF and file uploads; moderation tools
- [ ] Testing: only members receive messages; upload type and size limits; text rendered safely
- [ ] Completion: report delivered; this file updated; approved by you

## Phase 8: Voice chat

**Status:** Not started. Depends on: Phase 6. Needs: a LiveKit project from you.

- [ ] Tasks: install LiveKit SDKs; token endpoint; voice in rooms; device selection; reconnection; mute controls
- [ ] Testing: tokens only for members; extra request fields rejected; removal ends the connection; LiveKit grant names re-verified against the SDK
- [ ] Completion: report delivered; this file updated; approved by you

## Phase 9: Screen sharing

**Status:** Not started. Depends on: Phase 8.

- [ ] Tasks: share and stop controls; permissions; "is sharing" indicators; host controls
- [ ] Testing: members blocked from sharing cannot share; indicator and stop work; no recording
- [ ] Completion: report delivered; this file updated; approved by you

## Phase 10: Licensed music and synchronized playback

**Status:** Not started. Depends on: Phases 3, 6 and 7. **Needs a signed music licence from you.**

- [ ] Tasks: provider adapter; rights check wired in before any playback; synchronized player; host and co-host controls; clock offset; drift correction
- [ ] Testing: licensed test assets only; two or more browsers stay in sync; denied rights block playback
- [ ] Completion: report delivered; this file updated; licence terms recorded; approved by you

## Phase 11: Playlists, notifications and preferences

**Status:** Not started. Depends on: Phases 5, 6 and 10.

- [ ] Tasks: collaborative playlists; notification centre; user preferences
- [ ] Testing: users only see their own notifications; collaborator permissions
- [ ] Completion: report delivered; this file updated; approved by you

## Phase 12: Hardening and launch

**Status:** Not started. Depends on: all earlier phases.

- [ ] Tasks: security review; Content-Security-Policy; rate limiting; accessibility audit; performance work; monitoring; end-to-end tests; deployment; launch checklist; remove `noindex`
- [ ] Testing: full test suite; end-to-end tests; dependency audit; manual security pass
- [ ] Completion: report delivered; this file updated; approved by you
