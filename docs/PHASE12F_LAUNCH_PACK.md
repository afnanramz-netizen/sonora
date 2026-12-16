# SONORA Phase 12F: the launch pack and the approval gate

**Status:** written and tested 2026-12-16, **waiting for your decision (section 4).** You approved 12E ("Approve, start 12F"). Nothing is committed (Phases 12A to 12F are uncommitted together, about 120 files), nothing is pushed, nothing is deployed, and I changed no dashboard setting. **I did not deploy and I am not asking you to approve a public launch.**

## 1. What is in the pack

| Document | What it is |
| --- | --- |
| **[DEPLOYMENT_APPROVAL.md](DEPLOYMENT_APPROVAL.md)** | **Step 13, the decision page.** Your ten items in order: readiness assessment, outstanding critical issues, hosting, domain, environment variables, Supabase, migration plan, test results, risks, costs; then the decision (section 11). Costs are list prices from the providers' pages on 2026-12-16 |
| **[LAUNCH_CHECKLIST.md](LAUNCH_CHECKLIST.md)** | 17 **blockers**, 14 recommended, 9 for the day, 6 for the first week. **Every box is unticked.** The ones a script can check are marked, and `launch:check` flags a box ticked against the facts |
| **[PRODUCTION_DEPLOYMENT.md](PRODUCTION_DEPLOYMENT.md)** | The runbook: three stages (ship the code hidden; switch on the new features; open the door), migration 21 with **read-back queries that a test runs against the real schema**, the settings step by step, the domain move in one sitting, rollback |
| **[POST_LAUNCH_MONITORING.md](POST_LAUNCH_MONITORING.md)** | A ten-minute daily routine for one person, setting up the uptime monitor, every log line the app writes and what it means, the plan limits, enforcing the browser-security policy, incidents and what to do if personal data may have been exposed |
| **[RELEASE_SUMMARY.md](RELEASE_SUMMARY.md)** | What `0.12.0-rc.1` contains, the database and settings changes, the honest list of limits |
| **`npm run launch:check`** | Reads the repository and, with `--live <address>`, asks a deployed site some public questions (GET and HEAD only). Reports what a script can know and lists what it cannot |

The version in `package.json` is now **`0.12.0-rc.1`** (a release candidate); nothing is tagged.

## 2. What the launch check says today

On the repository: **7 blockers fail** (legal facts missing, documents not reviewed, the owner's switch off, no dated changelog section, work not committed, the checklist 0 of 17), plus a note that no domain exists. **Against the live site** (read-only requests, run on 2026-12-16): the health and readiness checks pass, HTTPS and the four security headers pass, the site is hidden (noindex), `/status`, `/login`, `/signup` open and `/dashboard` sends a visitor to sign in; **`robots.txt`, the six legal pages, the sharing picture and the manifest answer 404, because the live site still runs the Phase 11 code.** That is the expected picture, and it is what the check will turn green on after Stage 1.

## 3. What was tested

| Check | Result |
| --- | --- |
| Types, style | clean |
| Unit and database tests | **3,197 tests in 132 files, all passing** (was 3,171 in 131; +26) |
| Browser tests (ordinary) | **190 passing**, unchanged |
| `npm audit` | 0 vulnerabilities |
| The checker | 22 tests: it reads the two switch files exactly as the code exports them, fails each blocker alone, passes only when everything is true, catches a ticked box the code contradicts, tells a hidden site from an open one, copes with a site that does not answer, **and only ever makes GET and HEAD requests and writes no file** |
| The deployment guide | its three read-back queries are run against the real schema by a test |
| **15 deliberate breaks** of the checker and the checklist | **all caught** (three were missed at first, so two tests were strengthened) |
| The checker against the real live site | ran; output above |

**Not tested, said plainly:** none of the guide's steps was run on a live project; the checker's `--expect public` form has only run against a pretend site; costs are list prices, **not your bill**; the deployment guide's rollback buttons are Vercel's and Supabase's, which I did not press.

## 4. The decision

Nothing is waiting except you. [DEPLOYMENT_APPROVAL.md](DEPLOYMENT_APPROVAL.md) section 11 offers four choices:

- **A. Ship the code, still hidden** (recommended first step): you say "commit", then merge a pull request so the checks run on GitHub, then "deploy". Cost **$0**. Nothing about what is unproven changes; the new features answer "not available yet" until migration 21.
- **B. Prepare for a real launch first**: pick blockers and an order; I do the code parts and stop at every dashboard.
- **C. Pause**: nothing committed.
- **D. Something else.**

**An open public launch needs all 17 blockers ticked and `launch:check` clean, and a separate "deploy" from you.** Today none is ticked, so the answer to "can SONORA launch?" is: **not yet, and here is exactly what stands in the way and what it costs** (about $26 a month for the smallest safe set; the cheapest real blockers are a database plan for backups and an email sender).
