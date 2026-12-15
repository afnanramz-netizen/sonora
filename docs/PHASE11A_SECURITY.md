# SONORA Phase 11A: security hardening

**Status:** **Approved by you on 2026-12-15** ("Approve 11A, start 11B"), after you reported that rooms and chat still load once migration 19 was run (a check of yours; I never saw it). Built 2026-12-15. **Migration 19 was run by you on the live project on 2026-12-15 ("Success. No rows returned") and I read it back from the dashboard** (section 7). **Committed as `40b4501` and pushed to `main` on 2026-12-15 (you said "Commit and push"); the new build is live** (checked from outside: the report-only policy header names your exact Supabase project, the report route answers 204 and 405 for a GET, protected pages still redirect to sign-in, `/status` shows the new text). This is the first of six steps of Phase 11 (see [PHASE11_AUDIT_AND_PLAN.md](PHASE11_AUDIT_AND_PLAN.md)). You answered the eight decisions of that plan with "use your recommendations" (2026-12-15); I took that as approval to start 11A.

## 1. What changed, in plain words

| Audit finding | What was done | Needs you |
| --- | --- | --- |
| **M2:** any signed-in person could ask "is user X in room Y, and as what?" through ten helper functions | The database's own rules now use private copies of those helpers; the public versions are closed to browsers (migration 19). A new **attack test** proves it, and proves every rule that needs the helpers still works. | Run migration 19 |
| **H4:** the "slow down" limits on search, library, saves, GIFs, voice lookups and friend requests were counted in each web server's own memory | They are now counted **in the database, per person** (`api_take`), with the old in-memory limit kept in front. If the migration is not run, or the database hiccups, the old limit alone applies, so nobody is locked out. | Run migration 19 |
| **M6:** the public `/status` page said untrue things | Rewritten: what works today, and what does not or is limited, with a plain "SONORA has not been load tested" line. It says nothing about configuration. | Publish |
| **L1:** unused secrets (`SUPABASE_SECRET_KEY`, LiveKit, music-provider) were defined | The unused settings and their accessors are **removed**; the settings reader no longer even knows those names. The existing tests that forbid the secret key anywhere in the app now have nothing to guard against. | Nothing (you can delete those empty lines from `.env.local` and Vercel if present) |
| **M3:** Spotify tokens sat as readable text in an HttpOnly cookie | The cookie is now **encrypted and tamper-proof** (AES-256-GCM) when `SONORA_COOKIE_SECRET` is set. Old cookies keep working until the next refresh seals them. | Create the secret (section 4) |
| **M1:** no Content-Security-Policy | One is sent in **report-only** mode (production builds only): browsers say what it would block and block nothing. Reports go to a small route that keeps four harmless fields in the server log. | Publish; read reports; enforce in Phase 12 |

## 2. The attack test (the main new safety net)

`tests/db/security-matrix.test.ts` loads the **complete database (all 19 migrations in order)** and plays a stranger. One person (the "victim") owns private things with secret words in them: a private room and its chat, a private conversation, a private playlist, a file in a private chat, a notification and a private profile. A signed-in stranger who is not a friend, not a member and not a follower then calls **every function a signed-in person may call** (about 125), with the victim's private ids in every id position and with search words aimed at the secrets. It fails if:
- any answer contains a secret word (**none did**);
- any row the victim owns is changed or removed (**none was**);
- the stranger can ask about other people's membership or role (**it could: that is M2, now closed**);
- a signed-out visitor has any function or table right (**none**);
- any table lacks Row Level Security, or any `SECURITY DEFINER` function lacks a fixed search path (**none**);
- the list of **browser table and column rights** changes (it is pinned in the test; it matches the design: browsers can read their own rows, leave rooms, delete their own library items, and write the few profile, room and library columns the app uses).

It does what you asked in Step 3 of the brief ("verify that users cannot access another user's private information by modifying request IDs") systematically, not by hand, and it keeps doing it for every future migration.

## 3. What was built

### Database (migration 19: `supabase/migrations/20261214310000_security_hardening.sql`)
Safe to run twice. Run it **after migrations 1 to 18.** It changes no table, row or stored data.

| New or changed | What it is |
| --- | --- |
| schema `private` | Holds copies of ten helper functions (`is_room_member`, `is_room_manager`, `room_role`, `is_conversation_participant`, `can_invite_to_room`, `is_room_host_text`, `can_read_chat_object`, `can_remove_chat_object`, `can_upload_chat_object`, `chat_object_in_scope`). The copies only pass the question on. The web API does not expose this schema. |
| policies (31) | Every policy that called a helper (in the `public`, `storage` and `realtime` schemas) now calls the private copy. Done by a script inside the migration that rewrites only those policies, and does nothing the second time. |
| the ten public helpers | **Closed to browsers.** Other database functions still call them (they run with their owner's rights). |
| `api_take(bucket)` | Counts one call against the person's allowance for a named limit and raises "rate limited" past it. Six names only: `music_search` 40 a minute, `library_read` 120, `member_action` 120, `gif_search` 30, `voice_ice` 30, `friend_request` 10. Any other name is refused (so nobody can use it to fill the table). Counts live in `chat_budget` under `api_` names, never sharing a chat limit. |

**Row Level Security:** no new table, no new policy; 31 existing policies were edited in place to name the private copies. **Storage changes:** none. **Environment variables:** one **new, optional** one, `SONORA_COOKIE_SECRET`; three families removed (section 1).

**One rule to remember:** after migration 19, do **not** re-run an older migration (1 to 18) by itself: it would put the old policies back (calling the closed helpers) and the site would refuse rooms. If you ever do, run migration 19 again straight afterwards; it puts everything right.

### App code
- `src/lib/rate-limit/shared.ts` (the shared limiter), used by `route-guard.ts` (search and library), `require-member.ts` (every member action), the GIF and voice routes and the friend-request check.
- `src/lib/music/spotify/seal.ts` (encryption), `connection.ts`, `cookies.ts`, `route-guard.ts`.
- `src/lib/security/csp.ts` (the policy and the report reader), `src/app/api/v1/csp-report/route.ts`, `next.config.ts`.
- `src/instrumentation-client.ts` and `src/lib/validation/browser-config.ts` (stops zod probing for `eval` in the browser, which the policy would report on every page).
- `src/config/foundation-status.ts`, the `/status` page and its list component.
- `src/config/env.schema.ts`, `env.server.ts`, `.env.example` (unused secrets removed, cookie secret added).

## 4. How to switch on cookie encryption (optional, recommended)

1. Make a long random secret: in a terminal, `openssl rand -hex 32` prints 64 characters. **Do not paste it to me or into any file in the repository.**
2. Put it in `.env.local` as `SONORA_COOKIE_SECRET=<the 64 characters>` and in Vercel (Settings, Environment Variables) under the same name; redeploy.
3. Effect: new Spotify connections are stored sealed, and existing ones are sealed the next time they refresh. If you ever change or lose the secret, people just reconnect Spotify (nothing else is affected).

## 5. About the Content-Security-Policy

- **Report-only, production only.** It is not sent by the development server (its own tooling would drown the reports) and it blocks nothing anywhere. I looked at it on a local production build: the landing page produced **no** reports after the `eval` fix. **I could not finish checking the signed-in pages** (section 7).
- **What it still does not do:** scripts keep `'unsafe-inline'`, because Next.js writes small inline scripts into every page and a nonce for them would force every page to be rendered fresh on every request, which SONORA's cached and partly prerendered pages do not allow (the Next.js guide says nonces and Partial Prerendering cannot be combined). What it will do once enforced: no script, frame, form or connection to anywhere not listed (the exact Supabase project, Spotify, YouTube, GIPHY), no plug-ins, no base-tag tricks, and no framing of SONORA by other sites. A stricter, hash-based script rule is possible later but needs a decision about caching; I list it as a limitation, not a promise.
- **How it will be enforced:** after you publish this, browse the site (rooms with YouTube and Spotify, chat with GIFs, profiles); the violations appear in your hosting logs as lines like `{"event":"csp_violation","directive":"img-src","blocked":"https://…","page":"/rooms"}`. Anything legitimate gets added to the policy; then it is switched from report-only to enforcing in Phase 12.

## 6. Tests and results

- **Whole project: type check clean, lint clean (no warnings), production build succeeds, 2,812 tests in 111 files (67 new, 9 new files).** All pass.
- **The attack test (11 tests, the whole database, all 19 migrations):** a stranger calling every function a signed-in person can call, with the victim's private ids in every position, learned **no** secret word and changed or removed **no** victim row; **it did find the membership questions (M2), which are now closed**; signed-out visitors have no function and no table right; every table has Row Level Security; every `SECURITY DEFINER` function in `public` and `private` pins its search path; the full list of browser table and column rights is pinned (34 lines) and matches the design. **I proved the test can fail:** I planted five deliberate holes (a function that leaks a private playlist's name, one that deletes someone else's playlist, one that answers membership for anyone, a table right given to browsers, a table without Row Level Security) and each was caught.
- **Migration 19 database tests (13):** runs twice with no change; the ten helpers are closed to signed-in and signed-out visitors; each has a private copy that gives the same answers; no policy names a public helper any more (31 now name the copies); nothing a browser runs under its own rights (plain functions, checks, defaults, indexes, views) depends on a closed helper; rooms, members and files still follow membership; `api_take` is for signed-in people only, stops each of the six limits at its number and not before, counts people and limits separately, refuses unknown names (and stores nothing for them), never shares a count with a chat limit, and starts again when the minute is over.
- **Earlier steps still hold:** every older database test file (rooms, invitations, voice, screen sharing, messaging, social foundations, listening record, achievements, feed) was run against the full stack with and without migration 19: **the same 22 checks fail either way** (they describe the shape of the database at their own step, for example "this migration creates exactly 12 room policies" or the old three-value privacy call, which later steps changed on purpose). Migration 19 adds no failure. Every other check in those files (the room rules, role matrix, voice and screen signalling, chat and so on) passes against the database as it will be after migration 19.
- **App tests (43 new):** the shared limiter (database says no, memory says no, a missing function or a hiccup never locks anyone out, the numbers equal the SQL); each of the six places asks for its own limit name and stops when told no; the Spotify cookie (encrypt and open, every flipped byte refused, wrong or missing secret reads as not connected, another member's cookie refused, the old readable cookie still read, the secret reaches both reading and writing after a refresh, fits in a cookie); the policy (hard limits kept, no wildcard scripts, no eval, exact Supabase project named); the report reader and route (four fields only, no query strings or code samples, size cap with and without a length header, flood limit, always 204); zod's browser setting; the status page content (nothing untrue, nothing about configuration, no promised capacity); the environment settings; and a guard that **no file in the app names the Supabase secret key or service role** and the example settings do not either.
- **Deliberate-break checks:** I broke migration 19 in **34** ways and the new app code in **47**. **2 migration breaks and 6 app breaks slipped through at first.** Real gaps, now closed: the search-path check covered only the `public` schema (a private copy without one went unnoticed); nothing tested that the cookie secret reaches the reading and the writing side; an oversized but valid report without a length header was not tested. **4 survive on purpose because they change nothing:** granting `USAGE` on the private schema to signed-in people (I checked in a real Postgres engine: a policy runs without it; the grant is belt and braces), a too-short sealed value being accepted (the decryption fails and is caught either way), an unsealed value being tried as sealed (same), and reading a sealed cookie with a made-up secret instead of none (it cannot open).
- **Real browser, read only:** the rewritten `/status` page (dark theme, phone width); a **local production build** with the report-only policy: it sent the header on every response, and **before the `eval` fix every page, including the landing page, reported one violation** (zod's probe), none after it on the pages I could load. **I could not check the signed-in pages**: my Browser pane's sign-in ended during this step (see section 7). The first local production run (before the session ended) showed the policy produced reports only for that one `eval` cause on the dashboard, rooms, library, discover, feed, messages, profile and settings pages: nothing else was reported there.

## 7. What is implemented but NOT tested for real

Everything in sections 1 to 5 is built. **Migration 19 on your project: ran, and read back from the dashboard (2026-12-15).** Seen there:
- the ten helper functions now exist in a **`private` schema** (10 functions), and `public` holds **227 functions** (was 226: the new `api_take(p_bucket text)`, `security definer`); the ten public helpers are still listed (they are closed by permission, which the dashboard does not show);
- **Data API, Exposed schemas: `graphql_public` and `public` only. `private` is not exposed**, which is the setting this step depends on (the dashboard now also shows "0 of 43 tables exposed" and "Automatically expose new tables: off");
- **Security Advisor: 0 errors and 110 warnings, down from 119.** That is exactly what the change predicts: the ten helpers no longer count as "signed-in users can execute SECURITY DEFINER function" (118 minus 10), `api_take` adds one (plus 1), and the one other warning (leaked-password protection, a Supabase setting) is unchanged.

**After the change, you reported (2026-12-15) that your rooms and chat still load on the live site.** That is your check, not mine: my Browser pane's sign-in to your account ended during this step (cause unknown), so I could not see it myself. **Not seen:** the function bodies and the exact permissions (the dashboard does not show them; the database tests do, on a clean copy). Also not yet done:
- the report-only policy on the **signed-in** pages and a room with a YouTube or Spotify player (the first reports on the live site will show it);
- encryption of the real Spotify cookie (the code is tested; a real connect and refresh with the secret set has not been run).

## 8. Known limitations

- **The shared limits are per person, not per address**, and signed-out routes (sign-in, sign-up, password reset) still rely on Supabase's own per-address limits (30 requests per 5 minutes). A CAPTCHA (M5) is still a recommendation.
- **The app-wide quotas are not protected by per-person limits:** YouTube allows about 100 searches a day and a new GIPHY key 100 an hour for the **whole app**; a handful of people could use them up. The ten-minute caches soften this; real protection is a larger quota or a per-app budget (a decision for Phase 12).
- The in-memory caches for YouTube and GIPHY answers are still per server copy (they only save calls; nothing depends on them).
- **CSP scripts allow inline code** (section 5).
- **Leaked-password protection and CAPTCHA (M5)** are still Supabase dashboard settings you decide on.
- **"Realtime: allow public access to channels" (M4)** is still on in your project. Every channel the app opens is private (`private: true` in all eight places that open one), so nothing should need it; it is a dashboard switch you flip, best after a real room, voice and chat session still works with it off (it can be switched back on at once).
- Old migrations must not be re-run alone (section 3).
- The ten private helper copies add one cheap function call to each rule that uses them.

## 9. What I need from you

- Approve 11A, or tell me what to change.
- Migration 19 is run and read back. Next: check your rooms and chat still load (section 7), create `SONORA_COOKIE_SECRET` (section 4) when you like, and say **"Commit and push"** to publish.
- Sign in again in the Browser pane if you want me to check your rooms and chat after the migration, and the Content-Security-Policy on the signed-in pages, now.
