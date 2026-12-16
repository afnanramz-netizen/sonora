# SONORA

**Listen together. Stay connected.**

SONORA is a real-time social platform where friends meet in shared listening rooms: synchronized licensed music, voice chat, screen sharing and messaging.

> **Status: early access, not yet launched to the public.** Accounts, profiles, friends, listening rooms (YouTube and Spotify), voice chat, screen sharing, messaging, a social feed, listening insights and achievements are built and live for a small group of testers. The public launch is held back until the legal pages, account deletion, backups and the final tests of [Phase 12](docs/PHASE12_AUDIT_AND_PLAN.md) are done and approved. Some Home and landing-page cards are sample content and say so. See [docs/PRODUCTION_READINESS.md](docs/PRODUCTION_READINESS.md) for an honest list of what is and is not ready, and [docs/DEVELOPMENT_PROGRESS.md](docs/DEVELOPMENT_PROGRESS.md) for the history.

## Requirements

- Node.js 22.12 or newer
- npm

## Getting started

```bash
npm install
npm run dev
```

Then open <http://localhost:3000>. You will see the landing page. `/status` lists what is real and what is not yet built.

**Accounts need a Supabase project.** Copy `.env.example` to `.env.local` and fill in `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `NEXT_PUBLIC_APP_URL`, then follow [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md) (run the migration, set the redirect URLs and email templates). Without those values the site still runs, but sign-in is switched off and the signed-in pages stay closed. `.env.local` is ignored by Git. Never commit real keys.

**Music search needs two more things.** Spotify search works for a member who has connected their own Spotify account (see [docs/MUSIC_SOURCES.md](docs/MUSIC_SOURCES.md)). YouTube search needs a YouTube Data API key in `.env.local` as `YOUTUBE_API_KEY` (optional `YOUTUBE_REGION_CODE`); the steps are in [docs/MUSIC_DISCOVERY.md](docs/MUSIC_DISCOVERY.md). Without the key YouTube says it is not switched on; nothing else breaks.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the development server |
| `npm run build` | Creates a production build |
| `npm start` | Runs the production build (run `npm run build` first) |
| `npm run lint` | Checks code style and common mistakes (ESLint) |
| `npm run typecheck` | Checks TypeScript types without building |
| `npm test` | Runs the unit tests and the database-rule tests (Vitest; the database tests start an embedded Postgres, no setup needed) |
| `npm run test:watch` | Re-runs tests as you edit |
| `npm run e2e` | Browser tests with Playwright (run `npm run build` first; they start their own server on port 3402) |
| `npm run perf:db` | Database speed checks on an embedded Postgres |
| `npm run e2e:cross` | The browser tests again in Firefox and WebKit (Safari's engine); run `npm run build` first |
| `npm run perf:lab` | Lab page speed on the built app (phone and desktop), with budgets; run `npm run build` first |
| `npm run launch:check` | What the repository (and, with `--live <address>`, a deployed site) says about readiness: read-only |
| `npm run e2e:live` | Live browser tests on the separate TEST Supabase project (needs `.env.e2e.local`; refuses production) |

## Tech stack

Next.js (App Router, Turbopack) · React · TypeScript (strict) · Tailwind CSS · Motion · Three.js with React Three Fiber and Drei (landing page 3D) · Lucide icons · Zod · Vitest · Playwright (browser tests, development only).
Supabase for accounts, the database (with Row Level Security), file storage and Realtime. Hosting on Vercel. Music plays through each listener's own YouTube or Spotify player; voice and screen sharing go directly between browsers (WebRTC).

## Environments

Three places run SONORA: your computer, Vercel previews and production. The rules for which settings each one needs, and the check that stops a wrong production build, are in [docs/ENVIRONMENTS.md](docs/ENVIRONMENTS.md). Never point a copy at the production database for experiments.

## Project structure

| Folder | Purpose |
| --- | --- |
| `docs/` | Design documents and the progress log |
| `src/app/` | Routes (`(marketing)`, `(auth)`, `(app)` groups) and `api/` route handlers |
| `src/components/` | Shared interface pieces: `ui`, `layout`, `music`, `rooms`, `social`, `three` (3D) and more |
| `src/features/` | One folder per product area (auth, profiles, settings, rooms, live-rooms, room-session, voice, screen, messaging, discover, library, social feed, insights, achievements, notifications and more). The landing page and a few Home cards use sample content from `src/lib/mock-data` and say so. |
| `src/lib/` | Infrastructure: `supabase` (server client and session refresh), `auth`, `observability` (logging, error reports, health checks), `security`, `seo`, `music`, `voice`, `rooms`, `messaging`, `mock-data` (sample content only), `utils` and more |
| `src/config/` | Site settings, indexing switch and environment handling |
| `config/` | Build-time only (never part of the app): `environments.json` (which web and database addresses are production, both public) and `environment-check.ts` (the check that stops a wrong build) |
| `scripts/` | Small helper scripts (for example `make-icons.mjs`, which redraws the icon files) |
| `.github/` | The automatic checks that run on every change (see [docs/RELEASING.md](docs/RELEASING.md)) |
| `src/hooks/`, `src/types/` | Shared hooks and types |
| `supabase/` | Database migrations (`migrations/`) and seed data |
| `tests/unit/`, `tests/db/`, `tests/e2e/` | Unit tests; database tests that run every migration in an embedded Postgres; browser tests |
| `public/` | Static files: images and the web-app icons |

Folders without files yet are not tracked by Git (Git ignores empty folders). They appear when their first file is added.

## Documentation

| Document | Contents |
| --- | --- |
| [PROJECT_PLAN.md](docs/PROJECT_PLAN.md) | Vision, users, features, the 12 phases and their dependencies |
| [TECHNICAL_ARCHITECTURE.md](docs/TECHNICAL_ARCHITECTURE.md) | How the system fits together |
| [DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md) | **Proposed** database design |
| [API_CONTRACTS.md](docs/API_CONTRACTS.md) | **Proposed** API endpoints |
| [SECURITY_PLAN.md](docs/SECURITY_PLAN.md) | Security design and what is built so far |
| [SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md) | What to configure in the Supabase dashboard, and what has been checked |
| [DEVELOPMENT_PROGRESS.md](docs/DEVELOPMENT_PROGRESS.md) | Progress through the 12 phases |
| [PRODUCTION_READINESS.md](docs/PRODUCTION_READINESS.md) | **Is SONORA ready for real users?** Every audit finding, its status and the evidence |
| [PHASE11_FINAL_REPORT.md](docs/PHASE11_FINAL_REPORT.md) | Phase 11 (security, performance, hardening): what was done and how it was checked |
| [BACKUP_AND_RECOVERY.md](docs/BACKUP_AND_RECOVERY.md) | What to protect, the manual export routine, what to do if something goes wrong |
| [MIGRATION_ROLLBACK.md](docs/MIGRATION_ROLLBACK.md) | Checklist before a migration, rollback notes for all 20, rehearsed rollbacks |
| [ENVIRONMENT_CHECKLIST.md](docs/ENVIRONMENT_CHECKLIST.md) | Every setting the live site depends on (names only) |
| [PHASE12C_TEST_SETUP.md](docs/PHASE12C_TEST_SETUP.md) | Phase 12C: what is built for live testing, and what is blocked |
| [DEPLOYMENT_APPROVAL.md](docs/DEPLOYMENT_APPROVAL.md) | **The decision page**: readiness, blockers, hosting, domain, settings, Supabase, migration plan, tests, risks and costs |
| [LAUNCH_CHECKLIST.md](docs/LAUNCH_CHECKLIST.md) | Seventeen blockers and the day-of steps, each ticked by hand |
| [PRODUCTION_DEPLOYMENT.md](docs/PRODUCTION_DEPLOYMENT.md) | The deployment runbook and rollback |
| [POST_LAUNCH_MONITORING.md](docs/POST_LAUNCH_MONITORING.md) | What to watch after launch, and what to do |
| [RELEASE_SUMMARY.md](docs/RELEASE_SUMMARY.md) | What release 0.12.0-rc.1 contains |
| [PHASE12F_LAUNCH_PACK.md](docs/PHASE12F_LAUNCH_PACK.md) | Phase 12F: the launch pack and the approval gate |
| [PHASE12E_LANDING.md](docs/PHASE12E_LANDING.md) | Phase 12E: the honest landing page, its FAQ and the owner's launch switch |
| [PHASE12D_PERFORMANCE_COMPATIBILITY.md](docs/PHASE12D_PERFORMANCE_COMPATIBILITY.md) | Phase 12D: page speed, page weight, server and database timings, browsers |
| [COMPATIBILITY.md](docs/COMPATIBILITY.md) | Which browsers and devices SONORA needs, what was tested, what does not work |
| [TEST_PROJECT.md](docs/TEST_PROJECT.md) | The separate test Supabase project: why, what stands in the way, how to make it and run the live tests |
| [MANUAL_TEST_CHECKLIST.md](docs/MANUAL_TEST_CHECKLIST.md) | What only real people on real devices can check |
| [MODERATION.md](docs/MODERATION.md) | How the owner reads and acts on reports, and clears old ones |
| [PHASE12B_TRUST.md](docs/PHASE12B_TRUST.md) | Phase 12B: legal drafts, account deletion, data download, reporting |
| [ENVIRONMENTS.md](docs/ENVIRONMENTS.md) | Local, preview and production: what each uses, and the build check |
| [RELEASING.md](docs/RELEASING.md) | Versions, release tags, the changelog, the automatic checks and how to roll back |
| [PHASE12_AUDIT_AND_PLAN.md](docs/PHASE12_AUDIT_AND_PLAN.md) | The launch audit and the plan for Phase 12 |

## Music and licensing

SONORA does not host, download, store or rebroadcast music. Songs play through **each listener's own player**: YouTube's embedded player, or the Spotify Web Playback SDK on that listener's own Premium account. SONORA only coordinates the queue and, for YouTube, who is following whom. SONORA does not own or claim to own any music licence. SONORA's own licensed library ("SONORA Music") does not exist and is shown as "coming soon". The provider rules SONORA follows, and what has been tested, are in [docs/MUSIC_SOURCES.md](docs/MUSIC_SOURCES.md).
