# SONORA: Development Progress

This file tracks the 12 development phases. It is updated at the end of every phase. A box is ticked only when the thing was actually done or run; anything not done stays unticked or is listed under "Not done".

**Last updated:** 2026-12-12, Phase 2 approved.

## Summary

| # | Phase | Status |
| --- | --- | --- |
| 1 | Foundation, initialization and architecture | **Approved** (2026-12-12) |
| 2 | Design system, website and app shell (delivered as the complete premium website frontend) | **Approved** (2026-12-12) |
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

## Phase 3: Database, migrations and access rules

**Status:** Not started. Depends on: Phase 2 approved (done). Waiting for your Phase 3 brief. Needs: a Supabase project from you.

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
