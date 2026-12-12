# SONORA

**Listen together. Stay connected.**

SONORA is a real-time social platform where friends meet in shared listening rooms: synchronized licensed music, voice chat, screen sharing and messaging.

> **Status: Phase 1 of 12 (foundation).** The project skeleton, configuration, design documents and some core logic exist. There are **no accounts, rooms, voice, screen sharing or music yet**, and no database or music provider is connected. See [docs/DEVELOPMENT_PROGRESS.md](docs/DEVELOPMENT_PROGRESS.md).

## Requirements

- Node.js 22.12 or newer
- npm

## Getting started

```bash
npm install
npm run dev
```

Then open <http://localhost:3000>. You will see the foundation status page.

No credentials are needed for Phase 1. When later phases need them, copy `.env.example` to `.env.local` and fill in your own values. `.env.local` is ignored by Git. Never commit real keys.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the development server |
| `npm run build` | Creates a production build |
| `npm start` | Runs the production build (run `npm run build` first) |
| `npm run lint` | Checks code style and common mistakes (ESLint) |
| `npm run typecheck` | Checks TypeScript types without building |
| `npm test` | Runs the unit tests (Vitest) |
| `npm run test:watch` | Re-runs tests as you edit |

## Tech stack

Next.js (App Router) · React · TypeScript (strict) · Tailwind CSS · Motion (Framer Motion) · Lucide icons · Zod · Vitest.
Planned: Supabase (database, auth, realtime, storage), LiveKit (voice and screen sharing), a licensed music provider, hosting on Vercel.

## Project structure

| Folder | Purpose |
| --- | --- |
| `docs/` | Design documents and the progress log |
| `src/app/` | Routes (`(marketing)`, `(auth)`, `(app)` groups) and `api/` route handlers |
| `src/components/` | Shared interface pieces: `ui`, `layout`, `shared` |
| `src/features/` | One folder per product area (auth, profiles, friends, rooms, music, voice, screenshare, chat, notifications). Empty until built. |
| `src/lib/` | Infrastructure: `music`, `livekit`, `validation`, `utils`, and `supabase` (empty until Phase 3) |
| `src/config/` | Site settings and environment handling |
| `src/hooks/`, `src/types/` | Shared hooks and types |
| `supabase/` | Database migrations and seed data (empty until Phase 3) |
| `tests/unit/` | Unit tests |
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
| [DEVELOPMENT_PROGRESS.md](docs/DEVELOPMENT_PROGRESS.md) | Progress through the 12 phases |

## Music and licensing

SONORA will play music only through a **properly licensed provider**. It does not scrape services, download or rebroadcast tracks, or treat a listener's own subscription as permission to play to a group. No provider is chosen yet.
