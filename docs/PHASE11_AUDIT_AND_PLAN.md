# SONORA Phase 11: engineering audit and plan (audit first, nothing changed yet)

**Status:** audit done 2026-12-15 (Step 1 of your Phase 11 brief). **I changed no code, no migration, no setting and no data.** Everything below was read from the repository, from your live Supabase dashboard (read-only pages) and from your live site (signed out), or measured on a local build. Where I could not check something, it says so. **You answered the eight decisions with "use your recommendations" (2026-12-15), which I took as approval to start 11A. Step 11A is built, committed (`40b4501`), live and run: [PHASE11A_SECURITY.md](PHASE11A_SECURITY.md) (approved 2026-12-15). Step 11B is built: [PHASE11B_DATABASE_PERFORMANCE.md](PHASE11B_DATABASE_PERFORMANCE.md) (committed `755f533`, approved 2026-12-15). Step 11C is built: [PHASE11C_FRONTEND_REALTIME.md](PHASE11C_FRONTEND_REALTIME.md) (committed `5d7dfc0`, live, approved 2026-12-15). Step 11D is built: [PHASE11D_RELIABILITY.md](PHASE11D_RELIABILITY.md) (committed `82abb68`, live, approved 2026-12-15). Step 11F is built: [PHASE11F_ACCESSIBILITY_TESTS_READINESS.md](PHASE11F_ACCESSIBILITY_TESTS_READINESS.md) (committed `8b28d79`, live, approved 2026-12-15). 11E (load tests) was not done. Final verdict: [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md); whole-phase report: [PHASE11_FINAL_REPORT.md](PHASE11_FINAL_REPORT.md).**

## 0. The short version (read this first)

- **I found no critical security hole in the code I inspected.** The things that usually go wrong are already right: sessions live in HttpOnly cookies, every state-changing route checks the request comes from SONORA, every Server Action checks who you are first, every table is locked from browsers, every `SECURITY DEFINER` function sets its search path, nothing is callable by signed-out visitors, the secret key is never used by the app, and `npm audit` reports **0 vulnerabilities**. Supabase's own Security Advisor shows **0 errors**.
- **What is not ready for real users is mostly operations, not code.** Two items on your Supabase project would hurt immediately: **there are no database backups at all (Free plan)** and **the whole project may send only 2 sign-up or password-reset emails per hour.** I verified both on your dashboard.
- **The biggest code-level risks are scale, not safety:** every open tab opens **at least four separate live connections** (measured), against a Free-plan ceiling of **200** at once; and the "slow down" limits on searches and saves are counted in each server copy's own memory, so they barely work on Vercel.
- **Gaps in the safety net:** no Content-Security-Policy, no error monitoring, no structured logging, no browser-level tests (responsive UI, real WebRTC), and no load-test evidence of any kind. **I cannot claim any capacity today.**
- **Honest classification today: "Not ready for production"** (because of backups, email and monitoring), **and "ready with documented limits" is reachable** once the items in sections 3 and 8 are done. I will not declare more than the evidence supports.

## 1. How the audit was done, and its limits

| Area | What I did | What I could not do |
| --- | --- | --- |
| Code | Read `package.json`, `next.config.ts`, the proxy, auth helpers, route guards, all 14 Server Action files, all 43 route handlers, uploads, Realtime hooks, voice and screen engines; searched for unsafe HTML, links, outbound fetches, logging | Read every one of the 564 source files (55,547 lines); I sampled by risk |
| Database | Scanned all 18 migrations (12,779 lines): tables, RLS, 68 policies, 226 functions, grants, buckets; read the dashboard's Tables, Functions, Triggers, Indexes, Security Advisor, Performance Advisor, Backups, Auth rate limits, Attack protection and Realtime settings pages | Run SQL on your project (I never do), read function bodies as deployed, or see the real Postgres "query plans" of your live data (it is nearly empty) |
| Dependencies | `npm audit` (0 vulnerabilities), `npm outdated` | Check licences |
| Frontend | Measured the production build's JavaScript per page and the live site's response headers; counted live-connection setup on a real page | Lighthouse-style timings (no such tool installed) |
| WebRTC | Read the architecture docs and engines, which already have extensive fake-browser tests | Test two real devices; check whether TURN variables are set in your Vercel project (you set those) |
| Load | Nothing yet | Everything (see section 7) |

Nothing here was run against production beyond reading dashboard pages and fetching public pages.

## 2. System snapshot (facts)

- **Stack:** Next.js 16.5.1 (App Router, Turbopack, `cacheComponents`), React 19.3, TypeScript strict, Tailwind 4, `motion`, Three.js (landing page only), Supabase (Postgres, Auth, Realtime, Storage), Vercel. **12 production dependencies, 10 dev dependencies.**
- **Size:** 564 source files, 55,547 lines; 208 client components; 18 migrations (12,779 lines); **43 tables, 226 functions, 68 policies**; **2,745 tests in 102 files** (real SQL in an embedded Postgres plus unit tests; no browser tests).
- **Entry points:** 21 signed-in pages, 4 sign-in pages, the landing and status pages, **43 route handlers** (`/api/v1/...`, `/auth/...`, `/api/health`), **14 Server Action files (64 actions)**, one proxy (`src/proxy.ts`) in front of everything.
- **Buckets:** `avatars`, `room-covers`, `profile-covers` (public by address, 2 MB, JPEG/PNG/WebP), `chat-media` (**private**, 50 MB, a fixed list of types, signed links of one minute).
- **Live channels (all `private: true`):** `room:<id>`, `voice:<id>`, `voice-signal:<id>:<user>`, `screen:<id>`, `screen-signal:...`, `user:<id>`, `feed:<id>`, `inbox:<id>`, chat threads.
- **Environment variables** (names only; see `.env.example`): `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`; server only: `SUPABASE_SECRET_KEY` (**unused by the app**), `LIVEKIT_*` (**unused**), `MUSIC_PROVIDER_*` (**unused**), `VOICE_STUN_URLS`, `VOICE_TURN_*`, `CHAT_MAX_UPLOAD_MB`, `GIPHY_API_KEY`, `SPOTIFY_CLIENT_ID`, `SPOTIFY_REDIRECT_URI`, `YOUTUBE_API_KEY`, `YOUTUBE_REGION_CODE`.
- **Your Supabase project:** Free plan, project "Sonora", branch label **PRODUCTION**, one project for everything (development and live use the same database).

## 3. Findings, by severity

Severity words: **Critical** = could lose data or compromise accounts now; **High** = will fail or be abused as soon as real people use it; **Medium** = real weakness with limited reach or a fix that needs care; **Low** = tidy-up. "Evidence" says how I know. IDs are used in the plan (section 8).

### Critical (operational)

| ID | Finding | Evidence | Fix | Needs you? |
| --- | --- | --- | --- | --- |
| **C1** | **There are no database backups.** The Free plan "does not include project backups". One bad migration, one mistaken delete or a Supabase incident means the data is gone. The same applies to Storage files (avatars, chat media). | Dashboard, Database, Backups: "Free Plan does not include project backups. Upgrade to the Pro Plan for up to 7 days of scheduled backups." | Upgrade to Pro (point-in-time recovery is a further add-on), **or** accept it for a portfolio demo and write down a manual export routine (`pg_dump` needs the database password, which only you hold). I will write the recovery plan either way and **never claim a backup exists that I have not seen.** | **Yes** (cost, your decision) |

### High

| ID | Finding | Evidence | Fix | Needs you? |
| --- | --- | --- | --- | --- |
| **H1** | **Email limit: 2 emails an hour for the whole project** (built-in sender). Sign-up confirmation and password-reset emails stop after two. | Dashboard, Auth, Rate Limits: "Rate limit for sending emails: 2 emails/h". Also in `docs/DEPLOYMENT.md` section 4. | Set up your own email sender (SMTP: Resend, Brevo...) in Supabase. I can write the steps and the email templates check; the account and keys are yours. | **Yes** |
| **H2** | **No error monitoring and no structured logging.** Failures in production are invisible unless a person reports them. Only five `console` calls exist; `app/error.tsx` logs to the browser console only. | Code search; no monitoring package in `package.json` | A small central `reportError` and a structured, secret-free server logger; a documented integration point; recommend a service (Sentry has a free tier). I will not add a service without your OK. | Decision on a service |
| **H3** | **Live connections multiply.** Every open tab makes at least **4** separate Realtime connections (user, feed, chat inbox, chat hub...) and each also fetches its own token; a room with voice and screen adds more. Free-plan ceiling: **200 concurrent clients**. That is roughly **40 to 50 people at one tab each, fewer in rooms.** The token route also asks Supabase's auth server on every call. | Measured on `/dashboard` of the local build: **4** token requests per page load; `openLiveConnection` is called from 6 places; dashboard: Realtime max concurrent clients 200 | One shared, reference-counted connection per tab (and one cached token) behind the existing `LiveConnection` seam, with tests that reconnecting never duplicates a subscription. No behaviour change. | No |
| **H4** | **"Slow down" limits are per server copy.** Music search (40/min), library reads (120/min), library and playlist writes (120/min) and GIF search use an in-memory limiter. On Vercel every function instance has its own memory, so a script spread over instances is barely limited. (The chat, social and room limits are in the database and are fine.) | `src/lib/music/search/rate-limit.ts`, `require-member.ts`; also admitted in `docs/DEPLOYMENT.md` | Reuse the database limiter (`chat_take`) that already exists, so limits hold across all servers. No new service. | No |
| **H5** | **No measured capacity.** No load test has ever been run. Any statement like "supports N users" would be a guess. | Nothing in `tests/` or `docs/` | Phase 11E (section 7) on a **separate** project, never on production. | **Yes** (a second Supabase project, free) |

### Medium

| ID | Finding | Evidence | Fix | Needs you? |
| --- | --- | --- | --- | --- |
| **M1** | **No Content-Security-Policy.** React escapes text, and I found **one** `dangerouslySetInnerHTML` (a fixed theme script) and no `eval`, so there is no XSS hole I can point to; a CSP is the second wall if one is ever introduced. | `next.config.ts`; live headers (HSTS, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` are present) | Add CSP in **report-only** first (the 3D scene, YouTube/Spotify players, Supabase, Giphy and inline theme script need exact allowances), collect violations on a preview, then enforce. | No |
| **M2** | **Anyone signed in can ask "is person X in room Y, and with what role?"** Ten helper functions that Row Level Security needs are callable by every signed-in user with arbitrary ids: `is_room_member`, `is_room_manager`, `room_role`, `is_conversation_participant`, `can_invite_to_room`, the four `can_*_chat_object` and `chat_object_in_scope`, `is_room_host_text`. Exploiting it needs the **private room's or conversation's id, which is not guessable**, so reach is small; it is also what Supabase's Security Advisor lists (118 "signed-in users can execute SECURITY DEFINER function" notes, almost all intended app functions). | Scan of grants; Advisor Warnings tab | Move the helpers to a schema the API does not expose (`private`) and point the policies at them, or add a caller check where safe. **Needs care: wrong order breaks every policy.** A cross-user test matrix will prove nothing leaks before and after. | Decision (risk vs effort) |
| **M3** | **The Spotify sign-in is stored as readable text in an HttpOnly cookie** (access and refresh tokens). Stealing the cookie means stealing the Spotify session (PKCE apps have no secret to protect the refresh). By design nothing is kept server-side (Spotify's terms). | `src/lib/music/spotify/connection.ts` | Encrypt the cookie (authenticated encryption with a server secret). **Needs one new secret setting**, e.g. `SONORA_COOKIE_SECRET`, which you create. | **Yes** (new secret) |
| **M4** | **Realtime "allow public access to channels" is ON** in your project. SONORA only uses private channels (every `channel(...)` call sets `private: true`), so the public path is unused attack surface. | Dashboard, Realtime Settings | After a test proves nothing needs it, you switch it off (a dashboard toggle; I will not change your settings). | **Yes** (you flip it) |
| **M5** | **Leaked-password protection and CAPTCHA are off.** Supabase's own list: "Leaked Password Protection Disabled" (a Pro feature) and "Enable Captcha protection: DISABLED". Sign-in and sign-up are limited to 30 requests per 5 minutes per address by Supabase, and SONORA hides whether an email has an account. | Dashboard, Auth, Attack Protection; Security Advisor | Recommend CAPTCHA (Cloudflare Turnstile is free) before public launch; needs a site key and server secret. Documented, not built without your OK. | **Yes** |
| **M6** | **The public `/status` page is out of date and says untrue things** ("Rooms, friends, tracks... are sample content; nothing is connected to live audio or voice", "No LiveKit token is issued yet"). It also lists internals nobody needs. | Fetched from the live site; `src/config/foundation-status.ts` | Replace it with an accurate, minimal page (or a plain "operational" status) and add a real readiness check (see M9). | No |
| **M7** | **No browser-level tests.** All 2,745 tests run in Node. Nothing verifies responsive layouts, keyboard use, focus handling or real WebRTC between two browsers; Phase 7 and 8 were checked by hand with a second person. | `vitest.config.mts` (`environment: "node"`); `tests/` | Add a small Playwright suite (smoke, keyboard, responsive, accessibility checks) as a **new dev dependency**, which I will not install without your OK; WebRTC with two real browser contexts and a fake camera/mic is feasible. | **Yes** (new tool) |
| **M8** | **Images are not optimised.** 19 plain `<img>` tags (avatars, room and profile covers, up to 2 MB each) against 3 `next/image`; only 7 have `loading="lazy"`; no sizes. List pages (rooms, feed, people) can pull several large covers. | Code search; `next.config.ts` has no `images` section | Lazy loading, `decoding="async"`, fixed sizes everywhere; consider shrinking covers on upload (a server-side re-encode) rather than a new image service. | No |
| **M9** | **Health checks are shallow.** `/api/health` says the app answers; it does not say whether the database or Realtime is reachable. Hosted checks cannot tell "up" from "up but broken". | `src/app/api/health/route.ts` | Add a readiness check that touches the database with one tiny read and reveals nothing else. | No |
| **M10** | **Migrations only go forward.** There is no documented rollback and no staging database to try one on. | `supabase/migrations/` | Write rollback notes per migration, a restore procedure and a migration checklist; rehearse on the separate project from H5. | Same project as H5 |
| **M11** | **Unindexed foreign keys** on 12 tables (Supabase Performance Advisor: `messages`, `notifications`, `room_invitations`, `room_invite_links`, `room_playback_state`, `room_queue_items`, `room_reports`, `rooms`, `screen_signal_budget`, `user_achievements`, `voice_credit`, `voice_sessions`). They matter mostly when a parent row is deleted (rooms and accounts cascade through many tables). | Dashboard, Performance Advisor: 0 warnings, 46 suggestions | Check each with a real query plan on generated data and add an index **only where a plan shows it helps** (you asked me not to index speculatively). | No |

### Low and notes

| ID | Note |
| --- | --- |
| L1 | **Dead configuration:** `src/lib/livekit/*`, `LIVEKIT_*`, `MUSIC_PROVIDER_*`, and `getSupabaseAdminConfig` / `SUPABASE_SECRET_KEY` are defined but unused. Unused secrets should not exist on a public host; removing the accessors makes "the app never uses the secret key" permanent (a test can guard it). |
| L2 | **"Unused index" (20 of the 46 suggestions)** are normal on near-empty tables. **I will not drop them.** |
| L3 | **Outdated majors** (eslint 10, TypeScript 7, `@types/node` 26) are not bugs; I would not jump major versions in a hardening phase. Patch updates (`lucide-react`, `@types/react`) are safe. |
| L4 | `/api/v1/playback/clock` is public and unthrottled; it returns only the time. Harmless; may get a cheap limit. |
| L5 | Free-plan Supabase projects are paused after a period of inactivity (a platform rule I know of but did not verify on your dashboard). Matters for a demo you show later. |
| L6 | The Home "Friends online" and "Recommended rooms" cards and the demo rooms are still sample data (marked), as known since Phase 10. |
| L7 | One older flaky test (`listening-engine-migration`, Phase 6); not a product bug. |

## 4. What I checked and found sound (so you know what was looked at)

- **Sessions:** HttpOnly, SameSite=Lax, Secure on https; the proxy verifies the token signature (`getClaims`), pages and actions ask Supabase's server (`getUser`), so revoked sessions stop at once; "remember me" off makes session-only cookies; password change checks the old password and signs out other devices; reset links go to a server-checked page; messages never reveal whether an email has an account; open redirects are blocked by one tested function.
- **Authorization:** all 14 Server Action files start with a sign-in check (each exported action has one); all route handlers use a guard (set-up, same-site for changes, signed-in, then a limit); the database never trusts an id from the browser (it reads `auth.uid()`); 43 tables, all locked (Row Level Security on, no browser rights); no function is callable by signed-out visitors (scan found none) and none lacks a fixed search path.
- **Storage:** chat files are in a private bucket behind per-person rules, uploaded straight to Storage (not through Vercel's request-size limit), checked by size, declared type and first bytes, shown through one-minute links; image buckets accept only JPEG, PNG and WebP (no SVG).
- **Input and output:** no raw HTML rendering of user text; external links all carry `noopener noreferrer`; the only outbound fetches go to fixed hosts (Spotify, YouTube, Giphy, Supabase); no SQL is built from text (every call is a typed database function).
- **Secrets:** server-only files, `.env.local` ignored, `.env.example` holds names only, a test enforces that; no secret has a `NEXT_PUBLIC_` name.
- **Supply chain:** `package-lock.json` committed, 0 known vulnerabilities, small dependency list.
- **Response headers on the live site:** HSTS (2 years, preload), `X-Frame-Options: DENY`, `nosniff`, strict referrer policy, restrictive permissions policy; protected pages answer 307 with `no-store`; no CORS headers (same-site only).

## 5. Real-time and WebRTC (audit result)

- **Voice** is a full mesh of audio-only peer connections, capped at **8 people** per room by the database. **Screen sharing** is one video connection per viewer from the presenter, capped at **6 viewers**. Both signal through private Supabase channels with the sender stamped by the database. **No SFU exists.** LiveKit helpers are unused.
- **Can this support expected room sizes?** For up to 8 talkers and a handful of viewers: yes in principle, and it was proven live with two people. For bigger rooms: no. A mesh costs each person 7 uploads of voice; a star costs the presenter one upload of video per viewer (2 Mbps each at 3 viewers). **I recommend an SFU (a media server such as LiveKit Cloud) only if you want rooms beyond about 8 talkers or more than about 6 watchers**; it is an external service with a cost, so I will not introduce it silently.
- **TURN:** without it, strict networks (some offices, schools, mobile carriers) cannot connect. I cannot see whether your Vercel project has `VOICE_TURN_*` set. A TURN service (coturn on a small server, or a hosted one) is a **production requirement** for reliable voice and screen sharing.
- **Cleanup and reconnection:** both engines have deep fake-browser tests (reconnect, take-over, stop button, presenter disconnect, resource cleanup). What is **not** covered: real browsers, real networks, long sessions and memory over time. The connection fan-out in H3 is the one structural issue.

## 6. Performance (measured on the local production build)

- **Client JavaScript referenced per page (uncompressed):** landing 350 KB, sign-in 310 KB, signed-in pages **570 to 600 KB**, room page **800 KB**, messages 676 KB. That is fine for a first look; compressed it is roughly a third of that.
- **Three.js** (997 KB chunk) loads only on the landing and sign-in scenes, only on capable desktop devices, after the poster is shown: already well handled.
- **Candidates, not yet proven:** `motion` is imported whole (a lazy feature bundle can save part of it), the voice and screen panels could load on demand, duplicate token requests (H3), uncompressed cover images (M8). I will measure each change before and after and keep animations (you asked not to trade them away).
- **Fonts** use `next/font` (self-hosted) already.
- **Database:** the Performance Advisor reports no warnings. Hot paths to examine with generated data in Phase 11B: the feed, room discovery, the people search (reads every profile), unread counts, notifications, listening summaries and achievement evaluation (the last runs on read).

## 7. Load testing: what is possible, honestly

- **Never against production.** Your only Supabase project is labelled PRODUCTION and holds your real accounts, so it is off limits for load tests.
- **Needed (free):** a second Supabase project, with the 18 migrations applied by you, filled with generated data. Then I can drive it with Node scripts (the built-in `fetch`, no new dependency) for HTTP, database function calls and Realtime events, and measure response times, error rates and connections. **Limits of the evidence:** the Free plan's own ceilings (200 clients, 100 events a second, small database) are what would be measured; a result is valid for that plan and that machine, not for production on a bigger plan.
- **Without the second project** I can still measure the database functions in an embedded Postgres (real query plans and timings on generated data, one connection) and the Next server locally; I will say clearly that it does not measure Supabase's Realtime or network.
- **Voice and screen load** cannot be proven with scripts alone; it needs real browser contexts (Playwright, M7) and still not real networks.

## 8. The plan (six steps, each ends with tests, a report and your approval, as before)

**Rules I keep:** no commit or push without your "Commit and push"; migrations are files you run; I never change a Supabase setting or a Vercel variable; no new dependency or paid service without your OK; no destructive migration; Phase 12 (deployment) is not started.

| Step | Contents | Findings | Migration | Decisions needed |
| --- | --- | --- | --- | --- |
| **11A Security hardening** | One database-backed limiter for the in-memory ones; replace the `/status` page; remove dead config and make "secret key never used" a test; CSP in report-only; Spotify cookie encryption (if you agree); **a cross-user attack test matrix**: for every function a signed-in person can call, run it as person B with person A's private ids (rooms, conversations, attachments, profiles, notifications, feed items, invitations) and require refusal; decide M2. | H4, M1, M2, M3, M6, L1, L4 | 19 (limits, and the helper move if approved) | M2 approach; M3 secret |
| **11B Database performance** | Generate realistic data in the embedded Postgres, read query plans for the hot paths, add only indexes the plans justify, tighten any slow function; check delete-cascade cost. | M11 | 20 | none |
| **11C Frontend and real-time efficiency** | One shared live connection and token per tab; lazy-load heavy panels; image loading and sizes; measure bundles before and after. | H3, M8 | none | none |
| **11D Reliability and observability** | Central `reportError`, structured logger with a redaction rule (never passwords, tokens, messages), error boundaries around the heavy features, readiness check, WebRTC and Realtime diagnostics (counts and states only, no content); reconnect-does-not-duplicate tests. | H2, M9 | none | Which monitoring service (or just the integration point) |
| **11E Load tests** | Reproducible scripts, a results table, bottlenecks and a capacity statement limited to what was measured. | H5 | none | A second Supabase project |
| **11F Accessibility, tests and readiness** | Keyboard, focus, labels, contrast and reduced-motion review with fixes; Playwright smoke and responsive suite (if approved); backup and disaster-recovery plan (C1), migration rollback notes (M10), environment checklist, **`PRODUCTION_READINESS.md`** with the final classification; the final engineering report. | C1, H1, M4, M5, M7, M10 | none | Playwright; backups plan; email sender; CAPTCHA |

I would start with **11A** (it contains the highest-value code fixes), then 11C and 11B, since the connection fan-out (H3) is what breaks first as people arrive.

## 9. Decisions I need from you (answer any, or say "use your recommendations")

1. **Backups (C1):** upgrade to Supabase Pro, or accept no backups for now? *(Recommendation: Pro before real users; for a portfolio demo, accept and keep a manual export routine.)*
2. **Email (H1):** will you set up your own email sender? *(Recommendation: yes, before any friends sign up in numbers.)*
3. **Second Supabase project for load tests and migration rehearsal (H5, M10):** may I plan on you creating one (free)? *(Recommendation: yes.)*
4. **Playwright as a new dev dependency (M7)?** *(Recommendation: yes, dev only.)*
5. **Monitoring (H2):** integration point only, or also a service such as Sentry (free tier; needs your account and a key)? *(Recommendation: build the integration point now, choose the service in Phase 12.)*
6. **Spotify cookie encryption (M3):** OK to add one new secret setting? *(Recommendation: yes.)*
7. **M2 (membership helper functions):** move them to a private schema (safer, riskier migration, tested against a full attack matrix) or document and leave? *(Recommendation: move them, behind the matrix.)*
8. **The three dashboard pictures:** they show monitoring dashboards. Your brief asks for no new screen, so I used none. **Do you want an owner-only "System health" page in that style** (database and live-connection status, recent errors, load-test results, built from our glass cards)? It would be an extra step, 11G. *(Recommendation: not now.)*

## 10. What I will not do without asking

Install a monitoring, CAPTCHA, SFU, TURN, email or load-testing service; change any Supabase or Vercel setting; run anything on production data; drop an index or table; weaken a rule to make a test pass; or call SONORA "ready" without measured evidence.
