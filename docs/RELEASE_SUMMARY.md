# SONORA v0.12.0: release summary (release candidate 1)

Written 2026-12-16 (Phase 12F). **This is a release candidate, not a release.** `package.json` says `0.12.0-rc.1`; nothing is tagged, committed, pushed or deployed. The live site still runs the Phase 11 code (commit `5d24135`). If you approve and the blockers close ([LAUNCH_CHECKLIST.md](LAUNCH_CHECKLIST.md)), the release is cut by setting `0.12.0`, dating the changelog and tagging ([RELEASING.md](RELEASING.md) section 3). The full line-by-line list is [CHANGELOG.md](../CHANGELOG.md); the decision page is [DEPLOYMENT_APPROVAL.md](DEPLOYMENT_APPROVAL.md).

## What this release is

SONORA at the end of Phase 12: the product that already existed (accounts, listening rooms with YouTube and Spotify, shared queue, voice chat, screen sharing, messaging, friends, feed, insights, achievements, notifications) **plus what it needed to be put in front of other people honestly**: a build that refuses wrong settings, the pages and tools a service handling personal data needs, a landing page that says only what is true, and the documents to run it.

## New in this release (Phase 12, everything since commit `5d24135`)

| Area | What | Phase | Proven how |
| --- | --- | --- | --- |
| **Safety of deploying** | A **build check** that stops a production or preview build with a plain message when settings are missing or wrong, or when a preview would use the production database; GitHub checks (types, style, tests, build, browser tests, a dependency audit); release rules and a changelog | 12A | unit tests, 16 deliberate breaks, a rehearsal in a clean copy. **The GitHub checks have never run on GitHub** |
| **Search and sharing** | `robots.txt`, sitemap, page tags, a sharing picture, favicon, Apple icon, web manifest; **indexing stays off until one setting is added** | 12A | unit and browser tests |
| **Trust** | Six **draft** legal and help pages (Privacy, Terms, Community Guidelines, Cookies, Copyright and music, Contact); **Delete account**; **Download my data**; **Report a person** and **Report a message**; a moderation routine; **migration 21** | 12B | 45 database tests, 26 deliberate breaks, an attack test; **never run on a live project** |
| **Live testing set-up** | `npm run e2e:live` with a guard that refuses production, one-paste test-project setup, two browser specs, a manual checklist | 12C | the guard and the pipeline are tested; **the live specs have never run** (no test project: your choice D) |
| **Speed and browsers** | A lab page-speed run with budgets, a page-weight report, Firefox and WebKit browser runs, database timings for the new functions | 12D | measurements; **no signed-in page measured** |
| **Landing page** | Honest copy, a FAQ, "What to expect today" (the Build status list), a trust section, labelled illustrations, buttons that differ for members, and **an owner's switch** so the page never claims a feature before it has been seen working | 12E | 17 unit tests, 12 browser tests, 16 deliberate breaks |
| **Launch pack** | This summary, the approval package, the deployment guide, the launch checklist and `npm run launch:check` (reads the repository and, with `--live`, a deployed site's public answers) | 12F | 25 tests (22 for the checker, 3 for the read-back queries) and 15 deliberate breaks |

## What changed in the database

**One new migration: 21** (`20261215100000_account_trust.sql`): two report tables (no browser rights, Row Level Security on) and five functions (`report_user`, `report_message`, `export_my_data`, `my_storage_objects`, `delete_my_account`). It changes nothing that exists. A rehearsed rollback script is next to it. **Not run on any real project.** Migrations 1 to 20 are live.

## What changed in settings

| Setting | |
| --- | --- |
| **New, optional:** `SONORA_ALLOW_INDEXING` | exactly `true` lets search engines in; unset (today) hides the site |
| **Now checked at build time** | `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` must exist and be right for a production build; the address must equal `config/environments.json`; a secret key anywhere is refused |
| Everything else | unchanged ([ENVIRONMENT_CHECKLIST.md](ENVIRONMENT_CHECKLIST.md)) |

## Numbers

| | |
| --- | --- |
| Automated tests | **3,197** in 132 files, all passing on 2026-12-16 |
| Browser tests | **190** (Chromium, desktop and phone size), **280** more (Firefox, WebKit, WebKit at phone size) |
| Migrations | 21 (20 live) |
| `npm audit` | 0 vulnerabilities in shipped packages |

## Known limits (the honest list)

- **Not open to the public**: see [DEPLOYMENT_APPROVAL.md](DEPLOYMENT_APPROVAL.md) section 1. Seventeen blockers, none ticked.
- **Unproven on a live project:** Delete account, Download my data, Report (person and message); any two-person signed-in feature of Phases 10 to 12; capacity; signed-in speed; real phones; a restore.
- **Legal pages are drafts** with four facts missing (operator, country, support address, minimum age) and no review.
- **Sample content** remains in the signed-in app (labelled), and **no real screenshots** exist on the landing page.
- **Spotify** reaches only a small, listed group; **YouTube search is about 100 a day for the whole app**; **voice and screen sharing may not connect on strict networks**; **screen sharing cannot start from a phone**.
- **Direct conversations are deleted for both people** when either deletes their account.

## Upgrade notes (for you, if you approve)

Run migration 21 on the live project **before** the first day of use of the new features (the code works without it and says "not available yet"). Nothing else needs a database change. Settings to consider: see the checklist. A first production build **will print the environment check**: read it ([PRODUCTION_DEPLOYMENT.md](PRODUCTION_DEPLOYMENT.md) section 3).
