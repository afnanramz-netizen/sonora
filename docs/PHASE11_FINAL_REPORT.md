# SONORA Phase 11: final engineering report

**Security, performance and production hardening.** Written 2026-12-15. Steps A, B, C and D are built, approved by you, published and live. **Step F is built, published (`8b28d79`) and approved by you (2026-12-15).** **Step E (load tests) was not done**: it needs a second Supabase project that you create. The verdict on whether SONORA is ready for real users is in [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md); this report is what was done and how it was checked.

## 1. The six steps

| Step | What | Report | Migration | State |
| --- | --- | --- | --- | --- |
| Audit | Read the whole project, the live dashboards (read-only) and the live site; classified 1 critical, 5 high, 11 medium, 7 low findings | [PHASE11_AUDIT_AND_PLAN.md](PHASE11_AUDIT_AND_PLAN.md) | none | Done |
| **11A** Security | Private helpers (M2), database-backed rate limits (H4), encrypted Spotify cookie (M3), report-only Content-Security-Policy (M1), honest `/status` (M6), dead secrets removed (L1), a cross-user attack test | [PHASE11A_SECURITY.md](PHASE11A_SECURITY.md) | 19 | **Live, approved** (`40b4501`) |
| **11B** Database | Measured every hot call on generated data (3,000 and 10,000 people, up to 1.4 million messages), rewrote four that grew with the whole database, added three indexes | [PHASE11B_DATABASE_PERFORMANCE.md](PHASE11B_DATABASE_PERFORMANCE.md) | 20 | **Live, approved** (`755f533`) |
| **11C** Frontend and real time | One live connection and one token per tab; the room's code loaded only near rooms; lazy images | [PHASE11C_FRONTEND_REALTIME.md](PHASE11C_FRONTEND_REALTIME.md) | none | **Live, approved** (`5d7dfc0`) |
| **11D** Reliability | Secret-free logger, one error reporter, error boundaries, an in-shell error page, a real readiness check | [PHASE11D_RELIABILITY.md](PHASE11D_RELIABILITY.md) | none | **Live, approved** (`82abb68`) |
| **11E** Load tests | Reproducible scripts, a results table, a capacity statement limited to what was measured | not written | none | **Not done** (needs your second project) |
| **11F** Accessibility, tests, readiness | Accessibility review and fixes, a browser test suite, rollback scripts and notes, a backup plan, an environment checklist, the readiness verdict | [PHASE11F_ACCESSIBILITY_TESTS_READINESS.md](PHASE11F_ACCESSIBILITY_TESTS_READINESS.md) | none | **Live (`8b28d79`), approved** |

## 2. What changed, in numbers (each measured as described in its report)

| | Start of Phase 11 | Now | Where measured |
| --- | ---: | ---: | --- |
| Search messages everywhere, 10,000 people | 842 ms | 3.5 ms | Embedded Postgres, one connection (relative numbers) |
| Unread counts on every page, 10,000 people | up to 109 ms | 1.4 ms | same |
| People suggestions, 10,000 people | 859 ms | 97 ms | same |
| Browse public rooms (newest), 10,000 people | 95 ms | 10 ms | same |
| Delete an account, 10,000 people | 244 ms | 29 ms | same |
| Live sockets held by a tab (Friends, Feed or Rooms page) | 2 | 1 | Your real browser, real Supabase |
| Token requests when a tab opens the app | 2 | 1 | same |
| Sockets and token requests of a room tab with voice and screen, in the test stand-in | 7 and 18 | 1 and 1 | Real Supabase library against a stand-in server |
| JavaScript to open Home or Messages (uncompressed) | 1,520 KB | 1,433 KB | Your real browser |
| Errors reaching the log | None | One scrubbed line each, with counts and states | Real browser and server |
| "Is it ready?" check | process only | database and sign-in really answer | Your real project |
| Automated tests | 2,745 | **2,955** (119 files) plus **86 browser tests** | `npm test`, `npm run e2e` |
| New runtime dependencies | | **none** | `package.json` |
| New development dependency | | `@playwright/test` (with your OK) | `package.json` |
| Migrations | 18 | **20** (19 and 20 have rehearsed rollbacks) | `supabase/` |

**These are measurements of one machine or one tab, not a promise about capacity.** The database numbers compare before and after on the same machine; Supabase's own timings will differ. The connection numbers say each open tab now takes one of the Free plan's 200 connection slots instead of two to seven; they do not say how many people the site can serve, because that was never measured (Step 11E).

## 3. How it was checked (the pattern used in every step)

1. **Measure or read first** (the audit, query plans, a real browser), never assume.
2. **Change the least that fixes it**, keep answers identical where the user sees them (11B proved 1,100+ before and after answers equal).
3. **Tests that can fail:** every new rule was broken on purpose (**more than 300 deliberate breaks** across 11A to 11F); each break that was not caught showed a gap in a test, and the gap was closed or the code removed.
4. **Run the real thing in your browser, read-only,** against your real project where possible. This found **seven faults** that every test had passed: three sockets in a room (11C), error messages replaced by `[text]` in the log and the which-part-failed field cut down (11D, 11F), field edges too faint (11F), plus the headings, small targets and light-theme label.
5. **Say what was not tested**, in the same document, next to what was.

## 4. What is open, and who holds it

| Open | Holder |
| --- | --- |
| No backups; no restore rehearsed | **You** (Pro plan or the weekly export) |
| Email limit of 2 an hour | **You** (an email sender) |
| Capacity never measured | **You, then me** (second project, Step 11E) |
| TURN relay for voice and screen on strict networks | **You** (a service and three settings) |
| Nobody alerted when something breaks; no monitoring service | **You** (decision; the integration point exists) |
| Realtime "public access to channels" still on | **You** (switch it off, then check live updates) |
| CAPTCHA and leaked-password protection off | **You** (decision) |
| Content-Security-Policy is report-only | **Phase 12** (after reading real reports) |
| The two-account live test of Phase 10 | **You, with a friend** |
| No privacy policy or terms page | **You** (owner's decision; may need advice) |
| Voice and screen sharing between two real browsers; a phone; a screen reader | **A person with the devices** |

## 5. How to run everything again

| Command | What it does | Needs |
| --- | --- | --- |
| `npx tsc --noEmit`, `npx eslint . --max-warnings=0` | Types and lint | nothing |
| `npx vitest run` | 2,955 tests (unit, embedded database, rollback rehearsal) | nothing |
| `npm run build` then `npm run e2e` | The 86 browser tests against the built app | Chromium (installed by `npx playwright install chromium`) |
| `npm run perf:db` (optionally `PERF_USERS=10000`) | Re-measures the database calls and fails if a fixed one grows back | about a minute |

## 6. A word on what "done" means here

Everything above was **implemented and tested as stated**. Nothing here shows that SONORA copes with many people, because nobody has tried; nothing shows that voice works across the internet, because it was last proven between two people on 2026-12-14; nothing shows a person using a screen reader can use it, because none did. The readiness document keeps those three sentences honest.
