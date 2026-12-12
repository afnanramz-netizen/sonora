# SONORA: Development Progress

This file tracks the 12 development phases. It is updated at the end of every phase. A box is ticked only when the thing was actually done or run; anything not done stays unticked or is listed under "Not done".

**Last updated:** 2026-12-12, end of Phase 1.

## Summary

| # | Phase | Status |
| --- | --- | --- |
| 1 | Foundation, initialization and architecture | **Approved** (2026-12-12) |
| 2 | Design system, website and app shell | Not started |
| 3 | Database, migrations and access rules | Not started |
| 4 | Authentication and profiles | Not started |
| 5 | Friends | Not started |
| 6 | Rooms and invitations | Not started |
| 7 | Chat and sharing | Not started |
| 8 | Voice chat | Not started |
| 9 | Screen sharing | Not started |
| 10 | Licensed music and synchronized playback | Not started |
| 11 | Playlists, notifications and preferences | Not started |
| 12 | Hardening and launch | Not started |

Status values: **Not started**, **In progress**, **Complete, waiting for your approval**, **Approved**.
A phase becomes **Approved** only when you say so. Phase 2 does not begin before that.

## How each phase is closed

1. All tasks ticked or moved to "Not done" with a reason.
2. Lint, type check, unit tests and a production build run, with results written down here.
3. The app is started and the new work is checked in a browser.
4. Report delivered: files created, files modified, features completed, features not completed, known issues, how to test.
5. This file updated. You approve.

---

## Phase 1: Foundation, initialization and architecture

**Status:** Approved by Afnan on 2026-12-12. Phase 2 has **not** been started; it waits for the Phase 2 brief.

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

**Status:** Not started. Depends on: Phase 1 (approved). Waiting for your Phase 2 brief (visual direction, reference screenshots, page list).

- [ ] Tasks: visual identity and tokens; marketing website; dashboard layout; listening-room layout; responsive behaviour; accessibility basics; demo data clearly labelled as demo
- [ ] Testing: lint, type check, unit tests, build; checked at phone, tablet and desktop widths; keyboard and screen-reader basics
- [ ] Completion: report delivered; this file updated; approved by you

## Phase 3: Database, migrations and access rules

**Status:** Not started. Depends on: Phase 1 approved. Needs: a Supabase project from you.

- [ ] Tasks: install Supabase tooling; migrations for the entities in `DATABASE_SCHEMA.md`; Row Level Security on every table; helper functions; storage buckets; seed data (fake only)
- [ ] Testing: database tests proving users cannot read or change each other's data; private rooms invisible to non-members; Supabase key names re-verified against live docs
- [ ] Completion: report delivered; this file updated; approved by you

## Phase 4: Authentication and profiles

**Status:** Not started. Depends on: Phase 3.

- [ ] Tasks: sign up, sign in, sign out; session refresh (`proxy.ts`); profile page and editing; avatar upload; account deletion
- [ ] Testing: server-side session verification; redirect safety; auth rate limits; unit tests
- [ ] Completion: report delivered; this file updated; approved by you

## Phase 5: Friends

**Status:** Not started. Depends on: Phase 4.

- [ ] Tasks: friend requests; friend list; unfriend; blocking; privacy settings
- [ ] Testing: duplicate and reverse requests; blocked users; access rules
- [ ] Completion: report delivered; this file updated; approved by you

## Phase 6: Rooms and invitations

**Status:** Not started. Depends on: Phases 4 and 5.

- [ ] Tasks: create, join, leave, end rooms; public and private; host and co-host roles; invite links and direct invites; member management
- [ ] Testing: role permission matrix; invitation expiry, revocation and limits; capacity and bans
- [ ] Completion: report delivered; this file updated; approved by you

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
