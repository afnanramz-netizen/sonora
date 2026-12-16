# Changelog

Every notable change to SONORA, newest first. The format follows [Keep a Changelog](https://keepachangelog.com); version numbers follow the rules in [docs/RELEASING.md](docs/RELEASING.md). Nothing has been tagged as a release yet: the first tag, `v0.12.0`, is planned for the end of Phase 12 (after your approval), and `v1.0.0` is the official public launch.

## [Unreleased] (Phase 12: production deployment, final QA and launch)

### Added
- A **build check** that stops a production or preview build with a plain message when settings are missing or wrong, or when a preview would use the production database (`config/environment-check.ts`, `config/environments.json`).
- Automatic checks on GitHub for every pull request and push to `main`: types, style, 2,900+ tests, build and browser tests, plus a dependency audit (`.github/workflows/ci.yml`). Written, not yet run on GitHub.
- Search-engine and sharing basics, **with indexing still off**: `robots.txt`, a sitemap, a canonical address on public pages, a sharing picture, social-card tags, a web app manifest, and a real favicon and Apple touch icon drawn from the SONORA mark. One switch (`SONORA_ALLOW_INDEXING`) turns indexing on at launch.
- `docs/ENVIRONMENTS.md` (local, preview, production), `docs/RELEASING.md`, this changelog, and the Phase 12 audit and plan.
- **Six draft legal pages** (Privacy Policy, Terms of Service, Community Guidelines, Cookies and local storage, Copyright and music, Contact and support), linked from the footer and the sign-up form. They are drafts with marked gaps for facts only the operator can give (`src/config/legal.ts`).
- **Delete account** and **Download my data** in Settings, Account, and **Report** for a person (on their profile) and a message (on its tools). All three need **migration 21** (`supabase/migrations/20261215100000_account_trust.sql`, with a rehearsed rollback), which has not been run on the live project: until it is, they answer "not available yet".
- `docs/MODERATION.md`: how to read and act on reports.
- **Launch pack (12F):** `docs/DEPLOYMENT_APPROVAL.md` (the ten-item decision page), `LAUNCH_CHECKLIST.md`, `PRODUCTION_DEPLOYMENT.md`, `POST_LAUNCH_MONITORING.md`, `RELEASE_SUMMARY.md`, and `npm run launch:check`. Version set to `0.12.0-rc.1`.
- **Landing page (12E):** honest copy (no sample people, rooms or counts; claims checked against the code), a FAQ, "What to expect today" built from the Build status list, a trust section, visitor and member buttons, five labelled illustrations, and an owner's switch (`src/config/launch.ts`) so account deletion, data download and reporting people and messages are not claimed before they have been seen to work.
- **Speed and browsers (12D):** `npm run perf:lab` (lab page speed with budgets), `scripts/bundle-report.mjs` (page weight), `npm run e2e:cross` (Firefox and WebKit), new account-function timings and budgets in `npm run perf:db`, `docs/COMPATIBILITY.md`. The keyboard tests press Option+Tab in WebKit (Safari's Tab key reaches only text fields).
- **Live test setup** (not yet run, no test project exists): `npm run e2e:live` with a guard that refuses production, two browser specs, a one-paste setup file for the test project (`scripts/combine-migrations.mjs`), `docs/TEST_PROJECT.md`, `docs/MANUAL_TEST_CHECKLIST.md`, a restore rehearsal in `docs/BACKUP_AND_RECOVERY.md`.

### Changed
- The footer, Settings audio text, "page not found" text, landing badge and README no longer say things that are not true (for example that no music or voice is streamed, or that SONORA is a "preview").
- The status page lists the missing privacy policy, terms and account deletion as not available yet.
- The site description for search results names only what exists.

## Before Phase 12 (not tagged; one entry per commit group)

- **2026-12-15** Phase 11 (security, performance, hardening): database security fixes and 20 migrations (`40b4501`, `755f533`), one shared live connection per browser tab and lazy room code (`5d7dfc0`), logging, error reports and health checks (`82abb68`), accessibility, 86 browser tests, backup and rollback guides and the readiness report (`8b28d79`, `5d24135`). Load tests (11E) were not run.
- **2026-12-14 to 2026-12-15** Phase 10 (social): privacy, blocks, follow and public profiles (`55fe512`), listening record and Insights (`80e5d90`), achievements (`93481fd`), the social feed (`a3d512f`), discovery and communities (`485adcc`), notifications (`7c75475`).
- **2026-12-14** Phase 9 messaging, emoji, stickers and GIFs (`114d809`, `17bf0c4`); Phase 8 screen sharing (`0c1fe4c`, `44199d5`); Phase 7 voice chat (`e5c7322`, `d3953bf`); the phone menu fix (`2d0a12e`); Phase 6 listening engine (`aada9ed`); Phase 5 rooms, invitations and friends (`8c2e187`).
- **2026-12-13** Music discovery and personal library (`3769784`); accounts, profiles and multi-source music rooms (`49ae623`).
- **2026-12-12** Phase 2 website frontend (`a9b1d20`); Phase 1 foundation and architecture (`50318f1`, `d4ad9c6`).
