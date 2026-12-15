# SONORA Phase 11D: reliability and observability

**Status:** built 2026-12-15 and waiting for your approval. **Nothing is committed or published.** This step changes **app code only: no migration, no setting, no new dependency, no new service, no account.** Fourth of six steps of Phase 11 (see [PHASE11_AUDIT_AND_PLAN.md](PHASE11_AUDIT_AND_PLAN.md)); 11C was approved on 2026-12-15 and started 11D by your "Start 11D".

## 1. The short version

Before this step, **a failure in production was invisible unless someone told you** (audit H2): five `console` lines in the whole app, the error page only wrote to the browser's own console, and `/api/health` said "the process is running" even if the database was gone (M9). Now:

| | Before | After |
| --- | --- | --- |
| A page crashes in someone's browser | Nothing reaches you | **One scrubbed line in the host's log** (what broke, where, on which page shape, with the app's counts and states) |
| An unexpected database error is shown as "could not be loaded, try again" | The person sees it, you never do | The same plain words for the person, and **one log line for you** naming the operation and the database's error code |
| Voice, screen sharing, chat, the video window, the music player, the room's live part or one page breaks | The whole page (and the music, the room and the call) is replaced by "Something went wrong" | **Only that feature is replaced** by a small card with "Try again"; the page, the music and the call carry on |
| "Is SONORA ready?" | `/api/health`: the process answers | **`/api/health/ready`**: the database and sign-in service really answer (200 "ready" or 503 "degraded", nothing else) |
| What a log or report may contain | Nothing enforced | **Codes, counts and states only.** Secrets, emails, addresses, ids and anything that reads like a typed sentence are cut out before anything is written |

## 2. What was built

1. **A safe logger** (`src/lib/observability/log.ts`, `redact.ts`). One JSON line per event: time, level, event name, and a few fields. Every field passes through a redaction rule first:
   - a field whose **name** says secret or content (password, token, key, cookie, session, email, message, body, text, query, username, url, file name, address, payload and more) is replaced by `[redacted]` whatever its value;
   - a **value** that looks like a token, a key, an email or a long opaque string is replaced by `[redacted]`;
   - a **text** value is kept only if it looks like a short identifier; anything that reads like a sentence becomes `[text]`;
   - an **error's own message** (the one thing that can legitimately be a sentence) is kept only after secrets, emails, network addresses, ids, the values a database error quotes (`Key (username)=(sam)`) and the query part of web addresses are taken out, and cut to 200 characters;
   - a field can never overwrite the line's time, level or event.
2. **One central `reportError(error, "where", { safe: "context" })`** (`report.ts`). On the server it writes a log line. In the browser it sends a small report to a new route, `POST /api/v1/client-error`, which re-checks and re-scrubs everything (it trusts nothing: same-site requests only, 4 KB, 30 a minute per address, unknown fields dropped, always answers 204 with an empty body) and writes the same kind of line. **Each page sends at most 10 reports and never the same one twice**, so a loop cannot flood the log.
3. **A place to attach a monitoring service later, without attaching one now** (`setErrorSink`). If you ever choose one (for example Sentry's free tier), one call hands it every report **already redacted**. Nothing is installed and nothing leaves SONORA to any service until someone does that on purpose. (You were asked which service; the answer for now is "the integration point only".)
4. **Counts and states of the live parts, attached to every browser report** (`diagnostics.ts`): the shared live connection (connections, holders, channels, socket "open", "opening" or "none"), the shared listeners, voice (phase, summary like "connected" or "partial", number of people, relay yes or no, error kind, microphone state) and screen sharing (presenter and viewer phase, number of viewers, whether a problem is showing). Only numbers, yes/no and one-word states can pass: no names, ids, messages or anything typed. A report for a failing voice call therefore arrives with "3 people, partial, relay no".
5. **Error boundaries** (`FeatureErrorBoundary` and a small card, `FeatureFailed`):
   - **inside a room:** the room's live part (with a **Reload** card, since its code might not have loaded), the video window, the floating voice panel, the screen-sharing pill, and on the room page the voice panel and the screen panel (each with "Try again");
   - **chat:** the chat panel for rooms and conversations ("Try again");
   - **the app shell:** the music player, the player controls, the achievement pop-up (silent);
   - **a new in-shell error page** (`(app)/error.tsx`): when a whole page breaks, the sidebar, top bar, music and any room or call stay; only the page is replaced. (Before, the app-wide error page replaced everything.)
   - the app-wide and last-resort error pages now also report.
6. **Unexpected failures are now logged where they were swallowed:** the rooms/friends, playlists, library and chat error translators report an error they do not recognise (and only those: "room full", "not allowed", "not set up", "rate limited", "too long" and the other normal answers are not reported), naming the operation as a word like `your_rooms_could_not_be_loaded`. A room's live channel that fails to join, or that does not come back within 15 seconds, is reported once per page. The two sign-in emails that fail (verification, reset) and the chat panel that cannot open now use the same logger/reporter (codes only, as before).
7. **A real readiness check** (`GET /api/health/ready`, `readiness.ts`): two tiny requests with the public key only. **Database:** asks for one row of a table that browsers may not read; the expected answer is "permission denied" (code 42501), which comes from the database itself, so it proves the data service reaches the database and the tables exist while reading nothing. **Sign-in:** asks the sign-in service whether it is healthy. It answers `{"status":"ready"}` (200) or `{"status":"degraded"}` (503) and **nothing else** (which part failed goes to the log, never to the answer). **At most one real check runs every 10 seconds** per server, however often it is called, so it cannot be used to hammer Supabase. Live updates (Realtime) are not part of it: they need a socket. `/api/health` is unchanged.

## 3. How you read it

- **Vercel, your project, Logs.** Search for the event name: `client_error` (something broke in a browser), `server_error` and `failure.` (something unexpected on the server), `readiness_failed` (the check found the database or sign-in down; `failed=database,auth` says which), `auth_email_failed` (a verification or reset email did not go; the code says why, for example `over_email_send_rate_limit`), `csp_violation` (as before). A line looks like:
  `{"ts":"…","level":"error","event":"client_error","where":"boundary.room.voice","error_name":"TypeError","error_message":"…","path":"/rooms/<id>","online":true,"visible":true,"diag_live.socket":"open","diag_voice.summary":"partial", …}`
- **How long logs are kept depends on your Vercel plan** (short on the free plan; I did not check your plan). Monitoring that remembers is what a service would add; this step is the part that makes the information exist at all.
- **Uptime:** point any uptime monitor you choose at `https://sonora-qyc5.vercel.app/api/health/ready`. Alert when it answers 503 or does not answer. I created no account and signed up for nothing.

## 4. Tests and results

- **Type check clean, lint clean (no warnings), production build succeeds, 2,946 tests in 118 files, all passing** (before this step: 2,873 in 114; **73 new**: 71 in four new files and 2 in the route-protection test for the two new public routes, which each carry a documented reason).
- **What the tests prove:** the redaction rules (every secret shape, every denied field name, sentences, ids, addresses, quoted database values, length caps, a field cannot overwrite the line); the reporter (server vs browser, one report per page and at most 10, never throws whatever it is given, a broken sink changes nothing, a badly named place becomes "unknown"); the server's re-check of a browser report (hostile bodies, wrong types, unknown fields, oversized, junk, other sites, rate limit, always 204); the readiness check (ready only on the exact expected answers; a server error, a missing table, a wrong key or another refusal is not ready; a hanging service is given up on after 3 seconds; one real check per 10 seconds; callers arriving together share it); the boundary (children until a failure, then the fallback or nothing, one named report, retry works); the failure reporting (unknown errors reported with the operation named; the normal answers are not; the person still gets the same plain words); and that the voice and screen readings carry no names or ids even when people are present.
- **Deliberate-break checks: about 90 breaks** (every redaction rule, each denied name, each secret shape, the dedupe, the cap, the same-site check, the rate limit, the size checks, each readiness rule, the boundary's report and retry, the failure reporting). **80 were caught at once and 7 were not**, each showing a real gap in my tests (a very long identifier, a short token, a code that is not a short token, an area name that is not a word, two caps); I added tests until each was caught. One of the 7 was a redundant guard (an outer catch already covered it); I removed the redundant code instead of testing it.
- **The tests and the real checks found four real faults in my own work, all fixed:** (1) a field could have overwritten the line's time, level or event; (2) the counts and states were being dropped from the server's log line (dotted names); (3) a bare id was wrongly treated as a secret; (4) **every error message was being replaced by `[text]`** in the log (found only in the real-browser check; my test message had been a single word, which hid it). The last would have left you with logs that said nothing useful.
- **Real server, real Supabase, real browser (your Chrome, read-only apart from my two temporary test pages, deleted):**
  - `GET /api/health/ready` against **your real project**: `{"status":"ready"}` 200.
  - A feature that crashes (a stand-in page): **only that feature was replaced** by the "Voice chat stopped working / Try again" card; the heading, the rest of the page and the whole sidebar stayed.
  - A whole page that crashes (a stand-in page): the new **in-shell error page** appeared with the **sidebar, top bar and avatar intact**.
  - Each produced exactly one log line on my local server, for example `"where":"route.app","error_message":"zz test crash for [email] with room <id>","path":"/zz-crash","diag_live.socket":"opening"`; **the email address and the room id I put into the crash message never reached the log** (searched for them: none).

## 5. What is implemented but NOT tested for real

- **The degraded answer against a really broken Supabase.** I did not break your database to see it. It is proven against stand-in answers (503 and 500 responses, a missing table, a wrong key, a hang), and the "ready" path against your real project.
- **The real boundaries around voice, screen sharing, the chat panel, the video window, the player and the room's live part, forced to fail in the real app.** The same component and fallback were proven on a stand-in page. The actual mount points were checked **rendering normally** on the final build in your real room "yo. yo": the voice and screen panels, "Live updates on", no error cards and no browser console errors; they are otherwise covered by logic tests, not by forcing each one to fail. In particular the room's **Reload** card (for a code chunk that cannot be fetched) was not forced.
- **Client reports from a phone, behind a blocker, or while offline** (a report that cannot be sent is simply dropped; that is by design).
- **Server Actions** (sign-in, create room, and so on): Next.js already logs an unexpected exception in a Server Action with a digest; I did not wrap each of the 14 files. The expected failures go through the translators above, which now report the unexpected ones.
- **Realtime in the readiness check**, and a dashboard or alerting: not built (a service decision).

## 6. Limitations and notes

- **The browser report route is open to anyone on the internet** (a sign-in page can break too). It only reads same-site requests, but "same-site" rests on a header that a script outside a browser can fake, so it is **limited, not spoof-proof**: 30 reports a minute per address (in the memory of each server copy), 4 KB each, scrubbed again, and each costs one log line. Someone determined could still add noise to your logs; they cannot read anything or change anything.
- **The scrub of error text is best effort by nature.** The strong rules are on field names and shapes; for a free-text error message I remove what I can recognise (tokens, emails, addresses, ids, quoted database values, long opaque strings). If you ever see a line that carries something it should not, tell me and I will add the rule.
- **Nothing remembers or alerts.** Lines go to the host's log. A service, a retention period and alerts are the decision I left to you.
- **Two older database tests are timing-sensitive** (not part of 11D; found while running the whole suite five times before committing): "the order of the queue" in `listening-engine-migration` (already noted in the audit as L7) and "adds an hour for a shared favourite genre" in `social-feed-migration` each failed once in some runs and passed alone and on re-run, so the full suite showed 2,946 of 2,946 in 3 of the 5 runs and 1 or 2 failures in the other 2. They compare rows made in the same instant and are not related to anything changed here; making them deterministic belongs in step 11F (tests).
- **Each log line is bounded**, but a long outage with many tabs open can still write many lines.

## 7. Files

New: `src/lib/observability/` (`redact.ts`, `log.ts`, `report.ts`, `client-report.ts`, `diagnostics.ts`, `readiness.ts`, `failure.ts`), `src/app/api/v1/client-error/route.ts`, `src/app/api/health/ready/route.ts`, `src/app/(app)/error.tsx`, `src/components/shared/feature-error-boundary.tsx`, `feature-failed.tsx`, `src/features/voice/diagnostics.ts`, `src/features/screen/diagnostics.ts`, four test files `tests/unit/observability-*.test.ts`. Changed: the app-wide and last-resort error pages, the signed-in layout (boundaries around the player), the room session provider, active room, room view, chat panel, voice and screen controllers (register their counts), the shared live connection (counts), the room live hook, the four failure translators, the sign-in email logging, the chat thread controller, and the route-protection test.

## 8. What I need from you

- Approve 11D, or tell me what to change.
- **Decide (can wait):** do you want a monitoring service attached later? Sentry has a free tier; it would need an account created by you and one new package, which I will not add without your OK.
- **To make it real:** there is no migration. Say **"Commit and push"**. After the deploy I can call `/api/health/ready` on the live site and confirm it says ready.
