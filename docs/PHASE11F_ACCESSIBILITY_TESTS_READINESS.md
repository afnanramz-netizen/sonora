# SONORA Phase 11F: accessibility, tests and readiness

**Status:** **Approved by you on 2026-12-15** ("Yes, approve 11F", after looking at the live site). Built 2026-12-15. **Committed as `8b28d79` and pushed to `main` on 2026-12-15 (you said "Commit and push"); the deploy is live (the new field-edge colour is in the served stylesheet), the pages answer normally and `/api/health/ready` says ready.** No migration is needed. One new development-only package was installed with your OK (`@playwright/test`; it never ships to the live site) and Playwright's own Chromium was downloaded into your Mac's cache folder (102 MB, from Microsoft's download servers). Last of the Phase 11 steps that were built; **11E (load tests) was not done** and is the one thing standing between this document and a measured capacity.

## 1. The short version

| Part | What was done | Result |
| --- | --- | --- |
| **Accessibility review** | An automated audit that runs inside a page (names, labels, alt text, ids, headings, landmarks, click-target size, text contrast, the edge of every field and switch, motion), run on **every main page of your real signed-in site and every public page, in the dark and the light theme**, plus keyboard use in a real browser. | **Found and fixed:** field and switch edges at 1.3 to 1.9 to one (3 to one needed), three pages that skipped a heading level, about ten links and small buttons shorter than 24 pixels, one light-theme label at 4.1 to one. Everything else was already clean. |
| **Browser tests** | A Playwright suite (Chromium; desktop and phone size) for everything a visitor can open without signing in. | **86 tests, all passing**, ten consecutive runs without a failure. |
| **Two flaky database tests** | Made exact instead of depending on timing. | Run 12 times without a failure; still catch a wrong tie-break and a wrong sort key. |
| **Backups and recovery** | A written plan, the manual export routine, a recovery table. | **No backup exists; no restore has been rehearsed.** |
| **Migration rollback** | A checklist, notes for all 20 migrations, and **rollback scripts for migrations 19 and 20, rehearsed in the test database**. | 9 new tests; 13 deliberate breaks of the scripts, all caught. |
| **Environment checklist** | Every setting the live site depends on, in the code and in the dashboards, and what I saw there. | One page. |
| **`PRODUCTION_READINESS.md`** and the **final Phase 11 report** | Every finding of the audit with its final status and evidence; blockers for a beta; what was not assessed. | Honest, not flattering. |

## 2. The accessibility review

**What it can and cannot judge.** The audit script (`tests/e2e/support/audit-in-page.js`) checks what a script can check honestly, and counts what it had to set aside (text over pictures, text that is gradient-clipped), so "no problems" never means more than it says. It cannot judge whether a label is helpful, the reading order, or anything drawn on a canvas. **Nobody used a screen reader on SONORA.**

**Pages audited in your real browser (signed in, dark and light theme, final build):** Home, Rooms, a real room, Friends, Feed, People, Library, Discover, Messages, Settings, Profile. **Public pages** (in both the browser tool and the automated suite): Home (landing), Sign in, Sign up, Forgot password, Status.

**What was already good** (and is now pinned by tests): every button, link and field has a name; no picture lacks alt text; no repeated ids; one `main` on each page; a "Skip to main content" link as the first stop; a visible focus ring on every stop (2-pixel outline); dialogs are the browser's own (focus goes in, Tab stays inside, Escape closes and focus returns to the button that opened it); tabs move with the arrow keys; switches are real buttons with `aria-checked`; form errors are announced (`role="alert"`) and tied to their field (`aria-invalid`, `aria-describedby`); toasts are polite status regions; "reduce motion" is honoured both in CSS (animations cut to nothing, smooth scrolling off) and in the animation code; the colour pairs of both themes were already designed to 4.5 to one for text (checked by calculation: the lowest text pair is 4.53 to one; the focus ring is 5.4 to one or more on every surface).

**What was wrong, and what changed:**

| Finding | Where | Change |
| --- | --- | --- |
| **The edge of a text field, search box, message box, switch (off), checkbox and radio dot was 1.3 to 1.9 to one** against what is behind it. WCAG asks for 3 to one for the boundary of a control. | Every field in the app | A new colour for control edges (`--control-edge`, brighter in the dark theme, darker in the light theme: at least 3.4 to one on every surface they sit on), applied to fields, search boxes, the composer, the queue and invite inputs, switches, checkboxes and radio dots. Cards and decoration keep their soft edges. |
| Three pages (Friends, Feed, Library) went from the page title straight to a third-level heading | The empty-state card | Its title is now a second-level heading by default (a `headingLevel` option keeps level 3 where it sits under a section heading). |
| About ten links and small buttons were 16 to 20 pixels tall (24 asked for) | "See all" and section links, "Watch on my own", "Play for everyone", "Watch on YouTube", "Add your genres", "Clear all", "Check again" | A 24-pixel minimum height. |
| The label "SONORA" on the status page was **4.1 to one** in the light theme (4.5 needed) | `/status` | Uses the darker accent text colour. |
| Pictures in lists loaded eagerly | Avatars, search results, queue rows | `loading="lazy"` and `decoding="async"` (also 11C). |

Not changed on purpose: the first focus inside a dialog lands on its "Close" button, not on the first field (an improvement for forms, not a barrier); the hero paragraph's colour (an early low reading was a half-faded colour, not a real problem; I reverted my change).

## 3. The browser tests (`npm run e2e`)

Run `npm run build` first; the suite starts the built app on a spare port (3402), opens it in Chromium at **1280 x 800 and 390 x 844 (phone)**, and **never signs in, never writes anything, and only talks to that local copy.** 43 tests × 2 sizes = **86**:

- **Public pages** (`/`, `/login`, `/signup`, `/forgot-password`, `/status`): load with status 200, a title, a language, one `main` and **no console errors, page errors or failed requests**; the accessibility audit clean in the dark theme, and in the light theme; **nothing sideways at 320, 390, 768, 1280 and 1920 pixels**.
- **Keyboard:** the first Tab is the skip link and Enter moves into the page; the sign-in form is completable by keyboard alone, every stop shows a focus indicator; an empty submit marks the field invalid and shows a `role="alert"` message tied to it; the password can be shown and hidden by keyboard and the button says which; a dialog traps focus, closes with Escape and gives focus back.
- **Reduced motion:** with "reduce motion" on, no endless animation keeps running; with it off the same page does animate (so the first test proves something).
- **Protection and public routes:** each of ten signed-in pages sends a visitor to sign in with a way back; `/api/health`, `/api/health/ready` (only "ready" or "degraded", never cached), the token route refusing a stranger, the error-report route ignoring a request from outside a SONORA page (204, empty), the security headers and the search-engine "noindex", and a clean 404 page.

**Flakiness, and what it taught.** The first versions failed now and then. Each cause was in the **test**, not the app, and is fixed: pages that are still streaming have two `main` elements for a moment; a theme change fades colours over half a second and the audit read them half-way (the audit now finishes fades first); entrance fades of the hero text were read half-way (the page audits run with "reduce motion" on, which is a stable state); a focus ring that fades in. After the fixes the suite passed **ten consecutive runs in a row** (both sizes, 86 of 86 each time), and again in the final run.

**Deliberate-break checks (browser suite):** 12 breaks of the app (field edge off, edge colours too faint in each theme, focus ring removed, reduced motion ignored, the status label colour back, a link back to 20 pixels, the skip link renamed, search engines allowed in, the dialog no longer modal, an invalid field not marked): **11 caught at once; 1 not** (a change I had made to the hero paragraph that turned out to be unnecessary; I reverted the change). A first attempt at this check reported everything as "survived" because of my own script (a pipeline hid the test result); I found it, stopped it, restored every file and checked each against its original before running it properly. Three of the "caught" were spot-checked to fail **for the right reason** (the keyboard test for the focus ring; the field-edge audit on three form pages for the edge).

**What the suite does not cover:** anything signed in (that needs test accounts, which belong on the test project of Step 11E, never on the real one), real WebRTC between two browsers, a real phone, Firefox and Safari (only Chromium is installed), and any visual appearance (no screenshots are compared).

## 4. The two flaky database tests

Both compared two things made "a moment apart" and expected them to be equal, so which came out first depended on how fast the machine was: the **queue order** test sorted songs by the time they were added (two added in the same instant tie), and the **feed tie-break** tests made two items whose scores were "equal" with two separate "now minus N" inserts. They now read the songs in the order they were added, and **set the two times exactly** (`pinTime`). Run 12 times in a row without a failure. Checked that they still mean something: flipping the feed's tie-break, ignoring the score, giving new songs a lower or equal sort key each fail them.

## 5. Recovery, rollback and environment

- **[BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md):** what there is to protect and where it lives, the Pro-or-manual decision, the weekly export step by step (database, accounts, files), a table of what to do for each kind of disaster, and the restore steps. **It says in plain words that no backup exists and no restore was rehearsed.**
- **[MIGRATION_ROLLBACK.md](MIGRATION_ROLLBACK.md):** a before-you-run checklist, what to do if one goes wrong, notes for all 20 migrations (what each added, whether it holds people's data, what undoing means), and the two rehearsed scripts in `supabase/rollbacks/`. **`tests/db/rollback-rehearsal.test.ts`** builds the database to the step before, records every function (full text and who may run it), index, policy and schema, applies the migration, applies the rollback, and requires the record to be identical; it also runs the rollback twice and migrates again (round trip), and proves each record can actually see the migration's changes (31 policies, ten functions and rights, three indexes). **13 deliberate breaks of the two scripts, all caught.** Embedded Postgres only: it does not prove Supabase accepts the scripts.
- **[ENVIRONMENT_CHECKLIST.md](ENVIRONMENT_CHECKLIST.md):** every environment variable (names only), the Supabase, Spotify, Google and Vercel settings, what each is for, and what I saw there on 2026-12-15.

## 6. Tests and results

- **Type check clean, lint clean (zero warnings), production build succeeds, `npm audit`: 0 vulnerabilities.**
- **2,955 automated tests in 119 files, all passing** (before this step: 2,946 in 118; 9 new in the rollback rehearsal); four consecutive full runs without a failure.
- **86 browser tests, all passing.**

## 7. What is implemented but NOT tested for real

- **Screen readers.** Not used.
- **Signed-in pages in the browser suite.** Audited by hand in your real browser (clean at the end); not automated.
- **The rollback scripts on Supabase**, a **restore from an export**, and the **export commands** (they need your database password, which I never see).
- **The `private` schema and the rollbacks together with a real, busy database.**
- **Browsers other than Chromium; a phone; a slow network.**
- **Everything under "Not assessed" in [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md).**

## 8. Files

New: `tests/e2e/` (`support/audit-in-page.js` and `.d.ts`, `public-pages.spec.ts`, `keyboard.spec.ts`, `reduced-motion.spec.ts`, `protection.spec.ts`), `playwright.config.ts`, `tests/db/rollback-rehearsal.test.ts`, `supabase/rollbacks/` (two scripts), `docs/` (this file, `BACKUP_AND_RECOVERY.md`, `MIGRATION_ROLLBACK.md`, `ENVIRONMENT_CHECKLIST.md`, `PRODUCTION_READINESS.md`, `PHASE11_FINAL_REPORT.md`). Changed: `package.json` and `package-lock.json` (Playwright, the `e2e` script), `globals.css` (the edge colour), the field components (text field, text area, search bar, tag input, switch, radio group, composer, chat search, conversation list, new-message dialog, composer picker, queue and invite panels, voice controls, insight controls), the empty state, section heading, the status page, five small buttons and links, the readiness check (5-second limit, the log field), and the two flaky tests. `npm run perf:db` and `npm run e2e` are the two commands to re-measure and re-check.

## 9. What I need from you

- Approve 11F, or tell me what to change.
- **To make it real:** there is no migration. Say **"Commit and push"**. The field-edge change is the only visible difference (fields have a brighter or darker outline); look at a form and a message box and tell me if you dislike it.
- The decisions that stay yours are listed in [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md), section 2.
