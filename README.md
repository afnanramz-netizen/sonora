# SONORA

**Listen together. Stay connected.**

SONORA is a real-time social platform where friends meet in shared listening rooms: synchronized licensed music, voice chat, screen sharing and messaging.

> **Status: Phase 3 (real accounts and profiles) approved on 2026-12-13; live-tested for sign-up, sign-in, profile, picture and sign-out.** Email-link, reset and change-password flows are still untested live. The interface exists in a dark (Arctic Night) and a light (Arctic Pearl) theme. **Accounts and profiles are real** (sign up with email confirmation, sign in, password reset, protected pages, editable profile with a picture), backed by Supabase once you finish [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md). **Real rooms with a shared queue are built (waiting for approval, not yet tested live)**: each room has one music source, chosen when it is created: Spotify (everyone listens on their own account; nothing is synchronized), YouTube (private rooms; members can choose to follow the host) or SONORA Music (coming soon). See [docs/MUSIC_SOURCES.md](docs/MUSIC_SOURCES.md). **Friends and room invitations are built and tested in a database copy (waiting for approval; two migrations to run, not yet tested live)**: add friends by username, public room discovery, private rooms, invitation links, moderators, closing rooms, cover pictures. **Voice and screen sharing are not built**, and are labelled that way. See [docs/DEVELOPMENT_PROGRESS.md](docs/DEVELOPMENT_PROGRESS.md). **Not deployed yet**: the steps to put it on the web are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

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

## Tech stack

Next.js (App Router) · React · TypeScript (strict) · Tailwind CSS · Motion (Framer Motion) · Three.js with React Three Fiber and Drei (3D) · Lucide icons · Zod · Vitest.
Supabase (auth, database, storage; accounts and profiles are live in Phase 3). Supabase Realtime (private room channels, built for rooms, not yet tested live). Planned: LiveKit (voice and screen sharing), a licensed music provider, hosting on Vercel.

## Project structure

| Folder | Purpose |
| --- | --- |
| `docs/` | Design documents and the progress log |
| `src/app/` | Routes (`(marketing)`, `(auth)`, `(app)` groups) and `api/` route handlers |
| `src/components/` | Shared interface pieces: `ui`, `layout`, `music`, `rooms`, `social`, `three` (3D) and more |
| `src/features/` | One folder per product area. Real: auth, profiles, settings (account part), rooms with Spotify/YouTube queues (songs can be added from any song, album or the room's own search), Discover (real search), Library (liked songs, recently played, playlists, saved albums, followed artists; need migrations 3, 4 and 5), the player and queue (`features/player`: Spotify and YouTube playback, personal queue kept in the browser), artist and album pages (`features/catalog`: read live from Spotify). Demo content: landing, dashboard, friends, the old demo player bar (shown only for demo songs). Still empty: voice, screenshare, chat, music, notifications. |
| `src/lib/` | Infrastructure: `mock-data` (all demo content), `player`, `search`, `theme`, `art`, `music`, `livekit`, `validation`, `utils`, `auth` (redirect safety, cookie rules, error messages, session helpers), `profiles` and `supabase` (server client and session refresh) |
| `src/config/` | Site settings and environment handling |
| `src/hooks/`, `src/types/` | Shared hooks and types |
| `supabase/` | Database migrations (`migrations/`) and seed data |
| `tests/unit/`, `tests/db/` | Unit tests; database tests that run the real migration in an embedded Postgres |
| `public/` | Static files: images, icons, audio |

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

## Music and licensing

SONORA will play music only through a **properly licensed provider**. It does not scrape services, download or rebroadcast tracks, or treat a listener's own subscription as permission to play to a group. No provider is chosen yet.
