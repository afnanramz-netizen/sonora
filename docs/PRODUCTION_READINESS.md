# SONORA: production readiness

**Written 2026-12-15, at the end of Phase 11 (steps A, B, C, D and F; step E, load testing, has not been done).** This is the honest answer to "is SONORA ready for real users?". It is based on what was **measured or tested**, and it says where nothing was. It claims nothing it cannot back.

## 1. The answer

| Use | Verdict | Why |
| --- | --- | --- |
| **A portfolio demo, shown to you and a few friends you invite one or two at a time** | **Yes, with the known limits in section 3** | The accounts, rooms, chat, friends, feed, notifications and library work and were checked in your real browser; the security rules were attack-tested; failures are now visible. |
| **A closed beta with tens of people** | **Not yet.** Five things stand in the way (section 2, "blockers") | Sign-up emails stop after two an hour, there is no backup of anyone's data, capacity has never been measured, voice and screen sharing may not connect on strict networks, and nobody is told when something breaks. |
| **An open public launch** | **No** | Everything above, plus: the browser-security policy is not enforced, bots can create accounts, the legal pages are unreviewed drafts, and the process for abuse reports depends on one person looking each day. |

Nothing in this document says SONORA is "production ready". It says what was done, what the evidence is, and what is left, so that you decide with the facts.

## 2. Blockers for a closed beta (in the order they will hurt)

| # | Blocker | Why it matters | Who | What to do |
| --- | --- | --- | --- | --- |
| 1 | **Sign-up and reset emails: 2 per hour for the whole project** (H1) | The third friend who signs up in an hour gets no email, and nobody is told why. | **You** | Set up your own email sender (SMTP: Resend, Brevo, and so on) in Supabase, Authentication ([ENVIRONMENT_CHECKLIST.md](ENVIRONMENT_CHECKLIST.md), section 2). I cannot create the account or the keys. |
| 2 | **No backups** (C1) | One mistaken delete or bad migration loses everyone's data for good. | **You** (decision and cost) | Pro plan, or the weekly manual export in [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md). **Take the first export before the next migration.** |
| 3 | **Capacity has never been measured** (H5) | Any "it supports N people" would be a guess. Free plan ceilings (200 live connections, small database) are documented, not tested. | **You, then me** | Create the second, free Supabase project, then Step 11E. |
| 4 | **Voice and screen sharing may not connect on strict networks** | Without a TURN relay, some offices, schools and mobile carriers cannot connect. I cannot see whether `VOICE_TURN_*` is set in Vercel. | **You** | Set up a TURN service and its three settings, or accept that voice is "works for most" (voice and screen sharing are also **not** tested between real browsers on different networks). |
| 5 | **Nobody is alerted when something breaks** (H2) | Failures are now in the host's log with codes and counts, but nothing watches them. | **You** | Point an uptime monitor at `/api/health/ready`, and decide on a monitoring service (the integration point exists; nothing is attached). |

Also before a beta: **the two-account live test of Phase 10** (friend requests, invitations, feed, notifications between two real accounts) was never done by a person. Everything in those areas is tested by the database tests and by checks in your own account, not by two people.

## 3. What a demo with friends will run into (known, not hidden)

- The 2-emails-an-hour limit (blocker 1).
- **YouTube search is shared:** about 100 searches a day for the whole app; it then says so and resumes the next day.
- **Spotify** works only for people you add by their Spotify email in the Spotify dashboard (development mode); everyone else still has YouTube rooms, chat, friends and the rest.
- **GIF search** is about 100 searches an hour for the whole app (a beta key).
- The Home page still shows **sample content** in a few cards (marked "demo").
- **The Free Supabase project is paused after a period without use** (a platform rule; I did not verify the length on your dashboard).
- Unread counts stop at 100 per room or conversation ("99+" on screen).
- The site asks search engines not to list it.

## 4. Every finding of the Phase 11 audit, and where it stands

Legend: **Fixed** = changed in code or database and tested; **Mitigated** = reduced, something remains; **Open** = needs you or another step; **Accepted** = left on purpose, with the reason; evidence in the report named in the last column.

| ID | Finding (as audited) | Status | What was done and how it is known | Report |
| --- | --- | --- | --- | --- |
| C1 | No database backups (Free plan) | **Open: your decision** | Recovery plan and manual export routine written; **no backup exists; no restore has ever been rehearsed**. | [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md) |
| H1 | Email: 2 an hour for the whole project | **Open: your action** | Documented with the exact setting. Nothing in the code can fix it. | [ENVIRONMENT_CHECKLIST.md](ENVIRONMENT_CHECKLIST.md) |
| H2 | No error monitoring or structured logging | **Mitigated** | A secret-free logger, one `reportError`, error reports from browsers, counts and states of the live parts on every report, and the readiness check. No service attached, nothing alerts. Verified in your real browser with two stand-in crash pages (since deleted) and a real readiness answer from your project. | [PHASE11D_RELIABILITY.md](PHASE11D_RELIABILITY.md) |
| H3 | Live connections multiply (4+ per tab, 200 allowed) | **Fixed (per tab)** | One shared connection and one token per tab: measured in your real browser 1 socket and 1 token for a cold start and for moving around (was +1 and +2 per page); in the test stand-in a room tab went from 7 sockets and 18 token requests to 1 and 1. A real-browser check found and fixed a 3-socket bug. **The resulting capacity is not measured.** | [PHASE11C_FRONTEND_REALTIME.md](PHASE11C_FRONTEND_REALTIME.md) |
| H4 | "Slow down" limits counted in each server's memory | **Fixed** | A database-backed per-person limiter (`api_take`) in front of the old one; fails open to the old limit if the database hiccups. Tested. **Not tested with real concurrent people.** | [PHASE11A_SECURITY.md](PHASE11A_SECURITY.md) |
| H5 | No measured capacity | **Open: Step 11E** | The database was measured in an embedded Postgres at 3,000 and 10,000 people (relative numbers, one connection). **No test against Supabase, Realtime or Vercel; no capacity statement is made.** | [PHASE11B_DATABASE_PERFORMANCE.md](PHASE11B_DATABASE_PERFORMANCE.md) |
| M1 | No Content-Security-Policy | **Mitigated** | Sent in report-only mode (blocks nothing). **Not enforced; no real violation report from the live site has been read.** Enforcing is Phase 12; paste `csp_violation` lines from the Vercel log and I will tighten it. | [PHASE11A_SECURITY.md](PHASE11A_SECURITY.md) |
| M2 | Ten membership helpers callable by any signed-in person | **Fixed** | Policies call private copies; public ones closed. An attack test loads all migrations and plays a stranger against a victim's private data (none leaked). Rollback rehearsed. | [PHASE11A_SECURITY.md](PHASE11A_SECURITY.md) |
| M3 | Spotify tokens readable in a cookie | **Fixed in code; your action** | Encrypted (AES-256-GCM) once `SONORA_COOKIE_SECRET` is set. **I do not know whether you set it.** | [PHASE11A_SECURITY.md](PHASE11A_SECURITY.md) |
| M4 | Realtime "public access to channels" is on | **Open: your action** | Every channel join the app makes asks for a private channel (a test proves it), so switching the public path off should be safe; you flip it and check live updates. | [ENVIRONMENT_CHECKLIST.md](ENVIRONMENT_CHECKLIST.md) |
| M5 | CAPTCHA and leaked-password protection off | **Open: your decision** | Documented. Not built (needs a Turnstile key and secret from you). | [ENVIRONMENT_CHECKLIST.md](ENVIRONMENT_CHECKLIST.md) |
| M6 | `/status` page said untrue things | **Fixed** | Rewritten to what works and what does not, including "not load tested". | [PHASE11A_SECURITY.md](PHASE11A_SECURITY.md) |
| M7 | No browser-level tests | **Mitigated** | A Playwright suite (Chromium; desktop and phone size; **86 tests**) for everything a visitor can open without signing in: the accessibility audit in both themes, keyboard use, dialogs, reduced motion, responsive layouts from 320 to 1920 pixels, protected pages, headers, the public routes. **Signed-in pages and real WebRTC between two browsers are not covered** (that needs test accounts on the test project). Since Phase 12D the same tests also run in Firefox and WebKit (`npm run e2e:cross`; the suite is now 178 tests in Chromium, 89 more each in Firefox and WebKit) and a lab page-speed check with budgets exists (`npm run perf:lab`). | [PHASE11F_ACCESSIBILITY_TESTS_READINESS.md](PHASE11F_ACCESSIBILITY_TESTS_READINESS.md) |
| M8 | Images not optimised | **Fixed** | Lazy loading and async decoding added; covers and avatars were already shrunk in the browser (to 1280 x 720 and 256 pixels, WebP) before upload. | [PHASE11C_FRONTEND_REALTIME.md](PHASE11C_FRONTEND_REALTIME.md) |
| M9 | Shallow health check | **Fixed** | `/api/health/ready`: database and sign-in service really answer; "ready" or "degraded" and nothing else; one real check per 10 seconds. Verified against your real project. | [PHASE11D_RELIABILITY.md](PHASE11D_RELIABILITY.md) |
| M10 | Migrations only go forward | **Mitigated** | A checklist, notes for all 20, and **rehearsed rollbacks for migrations 19 and 20**. The other 18 are notes only (undoing most destroys data: restore from a backup, which does not exist yet). No staging project to rehearse on. | [MIGRATION_ROLLBACK.md](MIGRATION_ROLLBACK.md) |
| M11 | 12 unindexed foreign keys | **Fixed where measured** | Plans read on generated data; three indexes added where the plan showed the cost (deleting an account 244 to 29 ms at 10,000 people); nine left alone because each costs under 5 ms. | [PHASE11B_DATABASE_PERFORMANCE.md](PHASE11B_DATABASE_PERFORMANCE.md) |
| L1 | Dead secrets and config | **Fixed** | Removed; a test forbids the secret key in the app. | [PHASE11A_SECURITY.md](PHASE11A_SECURITY.md) |
| L2 | "Unused index" suggestions | **Accepted** | Unused only because tables are nearly empty. Not dropped. | [PHASE11B_DATABASE_PERFORMANCE.md](PHASE11B_DATABASE_PERFORMANCE.md) |
| L3 | Outdated major versions | **Accepted** | Not a bug; not a time for major jumps. 0 known vulnerabilities (`npm audit`). | this file |
| L4 | Public clock route unthrottled | **Accepted** | Returns only the time. | this file |
| L5 | Free projects are paused when unused | **Documented** | A platform rule; not verified on your dashboard. | [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md) |
| L6 | Sample content on Home | **Accepted** | Still sample, still marked. | this file |
| L7 | A flaky database test | **Fixed** | Two timing-dependent tests (queue order; feed ties) now use exact values; run many times without a failure, and still catch a wrong tie-break or sort key. | [PHASE11F_ACCESSIBILITY_TESTS_READINESS.md](PHASE11F_ACCESSIBILITY_TESTS_READINESS.md) |

## 5. Things found along the way (not in the audit)

All fixed unless said otherwise; each was found by running the real thing, not by reading.

- **Phase 11C:** opening a room made **three** sockets instead of one (the room page's settings did not say who was signed in). Found only in the real browser.
- **Phase 11D:** every error message was being replaced by `[text]` in the log (found only in the real browser); a field could overwrite a log line's time; counts were dropped from log lines; ids were treated as secrets.
- **Phase 11F:** the edges of text fields, search boxes, the message box, switches and checkboxes were **1.3 to 1.9 to one** against what is behind them (the rule is 3 to 1), so a field's boundary was hard to see; three pages jumped from a page title straight to a third-level heading; some links and small buttons were only 16 to 20 pixels tall; one eyebrow label was 4.1 to one in the light theme (4.5 needed); the readiness log wrote which part failed as a list that the logger cut down to `[text]`, and its 3-second timeout cried wolf twice on a busy machine (now 5 seconds).

## 6. What was **not** assessed

- **Capacity and load** (Step 11E): nothing was run against Supabase's real Realtime, a real second project, or Vercel under load.
- **Two real people at once**, live updates between two accounts, voice or screen sharing between two browsers on different networks, and any **phone** or tablet. (Layouts were tested at phone size in a desktop browser.)
- **Screen readers.** The accessibility work is code and automated checks (names, labels, contrast, focus, keyboard, reduced motion) plus keyboard use in a real browser; **nobody used VoiceOver or another screen reader on it.** Text drawn over pictures (cover art with titles) is set aside by the automated check and was only looked at.
- **Signed-in pages in the browser suite.** The accessibility audit was run by hand on the signed-in pages in your real browser (clean at the end); the automated suite covers only the public side.
- **Email deliverability**, the **Spotify and YouTube dashboards**, and every **Vercel and Supabase dashboard setting** I could not read (see the checklist).
- **A restore.** No backup exists to restore from.
- **Legal and policy:** since Phase 12B there are **draft** Privacy, Terms, Community Guidelines, Cookies, Copyright and Contact pages, "Delete account" and "Download my data" (all **waiting for migration 21 and a live test**), and reports for people and messages. The pages are drafts with marked gaps (who operates SONORA, which country, a support address, a minimum age) and need a review by someone qualified for your country before any launch.
- **Abuse at scale:** reports of rooms, people and messages exist, with a written routine ([MODERATION.md](MODERATION.md)); nobody is notified when one arrives, and the person to read them is you.

## 7. Evidence at the end of Phase 11

| | |
| --- | --- |
| Type check, lint, production build | Clean (zero warnings) |
| Automated tests (Node and embedded Postgres) | **2,955 tests in 119 files, all passing** (four consecutive full runs without a failure) |
| Browser tests (Chromium, desktop and phone) | **86 tests (43 at desktop size, 43 at phone size), all passing**; public side only |
| Deliberate-break checks across Phase 11 | More than 200 in 11B to 11D alone (67 on migration 20, 61 on the live connection, about 100 on the logging code), plus those of 11A and 11F; each survivor was a gap in a test and was closed, or removed as dead code, or documented as equivalent |
| `npm audit` | 0 known vulnerabilities |
| Real checks in your browser | Live connection (sockets and tokens), a real room, error pages and boundaries, the readiness answer, the accessibility audit on every main page |
| What the live site shows today | Everything described here is published (latest commit `8b28d79`, 2026-12-15) |

## Update after Phase 12 (2026-12-16)

The verdict table at the top still stands: **a few invited friends, yes; a closed beta, not yet; an open launch, no.** What Phase 12 changed: the build refuses wrong settings; the legal pages, account deletion, data download and reporting exist (**as drafts and never run on a live project**); the landing page is honest; the speed and browsers were measured (signed out only); and the launch is now a written, checkable list. What it did **not** change: no backups, the sign-up email sender (which, for people outside your team, **does not deliver at all** on Supabase's built-in service), the live proof of anything signed-in, capacity, and a person reading reports. The decision page is [DEPLOYMENT_APPROVAL.md](DEPLOYMENT_APPROVAL.md); the 17 blockers are in [LAUNCH_CHECKLIST.md](LAUNCH_CHECKLIST.md).

