# SONORA: Security Plan

> **Status:** a plan plus a small set of controls already built in Phase 1. Most protections below depend on features that do not exist yet (accounts, database, rooms). Section 1 lists exactly what is enforced today, so nothing here is mistaken for a working protection.

## 1. Where things stand after Phase 1

| Control | Status |
| --- | --- |
| Secrets read only in server-only files (`import "server-only"`); the build fails if a Client Component imports them | **Built** |
| `.env`, `.env.*` ignored by Git; only `.env.example` (blank values) is committed; a unit test checks the example has no values and no secret is `NEXT_PUBLIC_` | **Built** |
| Environment values validated; error messages name variables, never values | **Built, unit tested** |
| Baseline response headers: `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options: DENY`, `Permissions-Policy` | **Built** |
| Site marked `noindex` until launch | **Built** |
| Input validation primitives (UUID, username, display name) and the `ActionResult` error shape | **Built, unit tested** |
| LiveKit token request accepts only `roomId` (strict object) | **Built, unit tested** |
| LiveKit grant builder: one room, explicit publish sources, no admin rights, no data messages, no camera | **Built, unit tested** |
| Music rights check that denies unless every applicable right is explicitly granted | **Built, unit tested** |
| No accounts, database, RLS, rate limiting, uploads, CSP, monitoring | **Not built** (later phases) |

## 2. Authentication and session management (Phase 4)

- **Supabase Auth** handles accounts. Sessions are stored in **HTTP-only, Secure, SameSite cookies**, not in local storage, so page scripts cannot read them.
- `proxy.ts` refreshes sessions on each request.
- The server **verifies** the session with Supabase on every protected request (`getUser()` or its current validating equivalent). It must not trust data read from the cookie without verification.
- Email confirmation is required before sign-in works.
- Password rules and leaked-password checks use Supabase Auth's settings. Sign-in, sign-up and reset are rate limited (class A).
- Social sign-in (if added): only providers configured in Supabase, redirect URLs restricted to our own domains.
- Redirect targets after sign-in (`next=`) must be paths on our own site.
- Optional later: multi-factor authentication.
- Sign-out ends the session; account deletion removes the user and their data (see section 12).
- Error messages for sign-in and password reset do not reveal whether an email has an account.

## 3. Database Row Level Security (Phase 3)

- RLS is **enabled on every table in the same migration that creates it**. A table with RLS on and no policy is closed to everyone, which is the safe default.
- Policies are written per operation (select, insert, update, delete) and per role. No `using (true)` shortcuts.
- Helper functions (`is_room_member`, `room_role`, `are_friends`, `is_blocked_between`) are `security definer` with a **fixed `search_path`**, return only a yes/no or role, and exist so policies do not recurse into each other.
- The **secret key bypasses RLS**. It is used only by server code that needs it, in a small, named module, never from a browser, and each use is commented with why.
- Sensitive changes (accept a friend request, join a room, redeem an invite, update playback) go through SQL functions that check everything in one transaction.
- **Required database tests before Phase 3 is complete:** for every table, a second user cannot read or change the first user's rows; a non-member cannot read a private room, its messages, members or playback state; role rules in section 5 hold.
- Storage buckets have policies that match the table rules (section 8).
- Realtime applies RLS, so subscribers only receive rows they could read.

## 4. Private room permissions

- Private rooms are **invisible** to non-members: a request for one returns `404`, not `403`, so existence is not revealed.
- Joining a private room needs a valid **invitation**: a shareable link or a direct invite to a friend.
- Invitation tokens are 128-bit random values. Only a **SHA-256 hash** is stored, so a database leak does not leak working links. Tokens expire (7 days by default), can have a use limit, and can be revoked.
- Joining checks, in one transaction: token valid, not expired or revoked, uses left, room not ended, room not full, user not banned.
- Looking up an invitation and redeeming one are rate limited (class D) and return the same response for "wrong", "expired" and "revoked", so tokens cannot be probed.
- A banned user cannot rejoin by link (the ban row is kept).
- Public rooms are listed and joinable by any signed-in user, still subject to bans and capacity.

## 5. Host and co-host permissions

| Action | Host | Co-host | Member |
| --- | --- | --- | --- |
| Edit room settings, end the room | Yes | No | No |
| Change someone's role (promote or demote co-host) | Yes | No | No |
| Create or revoke invitations | Yes | Yes | No |
| Mute a person's voice, block their screen sharing | Yes | Members only | No |
| Remove or ban a person | Yes | Members only | No |
| Control playback | Yes | Yes | Only if the room allows it |
| Share screen | Yes | Yes | Only if the room allows it, and not if blocked |
| Delete others' messages | Yes | Yes | No |
| Change the host's or another co-host's state | n/a | **Never** | Never |

Rules:

- Checked on the server and again by RLS or the SQL function.
- A co-host cannot remove, mute or demote the host or another co-host.
- Each room has exactly one host (a database constraint).
- A removal or ban also ends the person's LiveKit connection and invalidates the token for that room.

## 6. Input validation

- **Everything a user can send is validated on the server** with Zod, even if the browser also validated it. The browser check is for convenience only.
- Limits (length, count, size) are set on every field. Proposed limits are in `DATABASE_SCHEMA.md` and `API_CONTRACTS.md`.
- Privileged endpoints use **strict objects**: unexpected fields are errors, not ignored.
- Ids are validated as UUIDs before use in queries. Database access uses parameterised queries through the Supabase client, never string-built SQL.
- **Output encoding:** chat text, names and bios are rendered as text by React. `dangerouslySetInnerHTML` is not used for user content. If links in messages are made clickable, only `http` and `https` are linked, with `rel="noopener noreferrer"`.
- Display names and similar fields reject control characters. (Built: `displayNameSchema`.)
- Redirect targets, file names and URLs supplied by users are validated or replaced with server-generated values.

## 7. Rate limiting (design; Phase 12 at the latest)

A limit is applied per signed-in user, and per IP address for signed-out routes. Exceeding it returns `429` with `Retry-After`.

| Class | Used for | Proposed limit |
| --- | --- | --- |
| A | Sign-in, sign-up, password reset, account deletion | 5 per minute per IP and per account |
| B | Ordinary writes (profile, friend requests, room changes) | 60 per minute per user; friend requests also 20 per day |
| C | Reads | 300 per minute per user |
| D | Costly or guessable actions: LiveKit token, uploads, search, invitation lookup and redeem | 20 per minute per user |
| Chat | Messages | 20 per 10 seconds per user per room, with a lower sustained rate |

These numbers are starting points to adjust from real use. The rate-limit service is **not chosen** (options: Vercel's firewall rate limiting, or a Redis-based limiter such as Upstash). Supabase Auth already limits its own endpoints.

## 8. Secure file uploads (Phase 4 and 7)

- Uploads go **directly to Supabase Storage** using a short-lived signed URL, issued only after the server checks the user, the room membership, the type and the size.
- **Allow-list of types:** images (JPEG, PNG, WebP, GIF) and a short list of document types. **SVG and HTML are never accepted**, because they can carry scripts. Executables are refused.
- The declared type is not trusted: after upload the server checks the real file signature (magic bytes) and the size, then marks the attachment `ready`.
- **Size limits (proposed):** avatar 2 MB, image or GIF 10 MB, file 25 MB; a per-user daily quota.
- Images are re-encoded or processed where possible, which strips location and camera data (EXIF).
- Storage paths are server-generated (`<user uuid>/<random uuid>.<ext>`). User-supplied file names are stored as text only.
- The attachments bucket is **private**. Downloads use short-lived signed URLs, issued only to room members. Files are served with `X-Content-Type-Options: nosniff` and a download disposition for non-images.
- Policies stop users writing outside their own folder.
- Optional later: malware scanning of files before they become `ready`.
- Deleting a message or account removes its files; a periodic job removes uploads that were never completed.

## 9. Server-side secret management

**Secrets in this project:** `SUPABASE_SECRET_KEY`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `MUSIC_PROVIDER_CLIENT_ID`, `MUSIC_PROVIDER_CLIENT_SECRET`. (`LIVEKIT_URL` is kept server-side too, and returned to the browser only with a token.)

| Rule | How |
| --- | --- |
| Never in the browser bundle | Only `NEXT_PUBLIC_*` variables are bundled; secrets have no such prefix and are read in `env.server.ts`, which imports `server-only`. **(built)** |
| Never in Git | `.env*` ignored, `.env.example` has blank values and is unit tested. **(built)** |
| No real `.env.local` created by Claude | Phase 1 created none. You add your own values locally. |
| One set per environment | Local, preview and production each use separate Supabase and LiveKit projects and keys. |
| Stored safely in hosting | Vercel environment variables, marked sensitive. |
| Rotation | Keys are rotated if exposed, when someone leaves the project, and on a schedule (yearly proposed). Supabase supports multiple secret keys so rotation causes no downtime. |
| No secrets in logs or errors | Error messages carry variable names only. Tokens and keys are never logged. |
| Leak detection | Turn on GitHub secret scanning and push protection when a repository exists; consider a pre-commit scanner. |

Note on the Supabase **publishable** key: it is meant to be public. It is safe **only because RLS is on**.

## 10. LiveKit token security (Phase 8)

- Tokens are created **only on the server**, in a server-only module, signed with the API secret. The browser can never mint a token. **(rule built into the structure)**
- **Authorise before signing:** verified session, active non-banned member of a room that has not ended.
- **The client chooses nothing but the room.** Identity is the user's id; role and permissions come from the database. Extra fields are rejected. **(built)**
- **One room per token**, explicit publish sources, subscribe allowed, **no admin rights**, no data messages, no camera. **(built and tested)**
- **Short lifetime:** 15 minutes proposed, because a token is needed only to connect.
- Moderation runs server-side with the API key after checking the host's role; participants never hold admin rights.
- When someone is removed, banned or muted, the server also tells LiveKit (remove participant or update permissions), so an old token or open connection cannot continue.
- Webhooks from LiveKit are accepted only after verifying their signature.
- Tokens are not logged or stored. API keys are rotated if exposed.
- Per-user rate limit (class D) on token requests.
- LiveKit sees only opaque ids, never email, username or display name. **(built)**

## 11. Abuse prevention

- **Blocking:** a blocked person cannot send friend requests, invite or message the blocker (Phase 5).
- **Reporting:** users can report messages, people and rooms; reports go to a queue (Phase 7 or 12).
- **Moderation tools:** host and co-host mute, remove, ban and delete messages (section 5).
- **Limits:** room capacity, invitation use limits, message and upload rate limits.
- **Spam and harassment:** friend-request limits per day, and no unsolicited direct contact outside rooms in version 1.
- **No open relays:** SONORA does not fetch arbitrary user-supplied URLs on the server, to avoid server-side request forgery. If link previews are added they need an allow-list design first.
- **Audit trail:** security-relevant actions (bans, role changes, invitation revocation, account deletion) are recorded (Phase 12).
- **Music:** only provider-licensed content can play, so users cannot use rooms to distribute copyrighted audio (section 14).

## 12. User privacy

- **Data minimisation:** collect only what a feature needs. Email stays in the auth system and is not copied into profile tables. LiveKit receives only opaque ids.
- **Visibility controls:** profile visibility rules in `DATABASE_SCHEMA.md`; online status can be hidden; friend-request and invite permissions are user settings.
- **Logs:** avoid personal data in logs; no message content or tokens.
- **Export and deletion:** users can delete their account, which removes their profile, memberships, messages (or anonymises them) and files. A data export option is planned before launch.
- **Retention:** how long messages and files are kept after a room ends is an open decision.
- **Analytics:** none in version 1. If added later, it needs a privacy review and consent where required.
- **Age and legal:** the minimum age, privacy policy, terms of service and any regional legal requirements depend on where users live. They need your decision and **legal review before real users are invited**. This plan does not provide legal advice.

## 13. Screen-sharing consent and safety (Phase 9)

- Sharing starts only from the sharer's **own click**, using the browser's picker, where they choose what to share. SONORA cannot start it remotely. Browsers require a secure connection (HTTPS or localhost).
- Permission: host and co-host by default; members only if the room allows it; a host can block anyone. (Built into the grant model.)
- **A clear indicator for everyone:** "X is sharing" in the room, and a persistent "You are sharing" bar for the sharer with a one-click stop.
- The sharer is warned before starting that everyone in the room will see what they share, including notifications and other windows if they share a whole screen.
- A host or co-host can stop another person's share.
- **No recording** in version 1; there is no server-side recording or egress configured.
- Joining a room means you may see screen shares in it; a viewer can leave at any time.
- Sharing audio is a separate, explicit choice.
- The `Permissions-Policy` header allows `display-capture` and `microphone` for SONORA's own origin only. **(built)**

## 14. Music licensing compliance

- Playback only through a **licensed provider**; rights are checked per listener, **default deny**. **(built, unit tested)**
- No scraping, no unauthorised downloads, no rebroadcast, no music through LiveKit or SONORA's servers, no arbitrary audio URLs as a catalogue.
- A listener's own subscription to a service is **not** treated as permission for SONORA to play to a group.
- **Before launch**, get written confirmation from the provider on commercial use, territories, interactive streaming and multi-listener rights, and record it in this repository's documentation.
- Provider credentials are server-side secrets. Artwork and metadata are used and stored only as the provider's terms allow.

## 15. Browser security headers and CSP

- Built now: `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy` (camera, geolocation and payment off; microphone and display capture for our own origin only).
- HTTPS and HSTS are provided by Vercel on the production domain.
- **Content-Security-Policy is not set yet.** A correct policy needs per-request nonces and the exact Supabase, LiveKit and music-provider addresses, which are not known yet. Plan: add it in **report-only** mode once those exist, fix violations, then enforce. Phase 12 at the latest.

## 16. Dependencies and supply chain

- `package-lock.json` is committed; installs are reproducible.
- Run `npm audit` regularly; enable automated dependency update pull requests when a repository exists.
- Keep dependencies few. Phase 1 installed only what the foundation uses.
- Review any new dependency (maintainers, size, install scripts) before adding it. During Phase 1 npm warned that one package has an install script not covered by its allow-list: `fsevents`, a macOS file-watching helper that arrives through the test tooling (Vitest, then Vite). Its compiled file is shipped inside the package, so the script is not needed. No script was approved by hand. `npm audit` reported 0 known vulnerabilities at the end of Phase 1.

## 17. Logging, monitoring and incidents (Phase 12)

- Structured server logs without personal data or secrets; error reporting service chosen in Phase 12.
- Alerts for unusual spikes (sign-in failures, token requests, uploads).
- Incident plan: contain (rotate keys, disable the feature), assess, notify affected users if required, fix, write down what happened.

## 18. Security gates per phase

| Phase | Must be true before the phase is reported complete |
| --- | --- |
| 3 | RLS enabled on every table; cross-user database tests pass |
| 4 | Sessions verified server-side; open-redirect test; rate limits on auth |
| 5 | Blocking works; requests cannot be spammed |
| 6 | Private rooms invisible to non-members; invitation tokens hashed; role matrix tested |
| 7 | Upload allow-list and size limits enforced; messages rendered as text |
| 8 | Tokens minted server-side only; extra body fields rejected; removal ends the connection |
| 9 | Share indicator and stop control verified; no recording |
| 10 | Rights check wired in before any playback; licence terms recorded |
| 11 | Notifications cannot leak other users' data |
| 12 | CSP enforced, rate limiting live, dependency audit clean, penetration-style review done |

## 19. Open items

- Rate-limit service (section 7).
- Minimum age, privacy policy and terms (section 12).
- Retention periods (section 12).
- Malware scanning for uploads (section 8).
- GIF service and its terms (Phase 7).
