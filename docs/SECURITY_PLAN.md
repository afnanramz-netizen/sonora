# SONORA: Security Plan

> **Status:** a plan plus the controls built in Phases 1 and 3 (Phase 3 added real accounts, sessions, profiles and avatar uploads). Protections for rooms, friends, chat, voice, screen sharing and music still depend on features that do not exist yet. Section 1 lists exactly what is enforced today and what has actually been verified, so nothing here is mistaken for a working protection.

## 1. Where things stand after Phase 3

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
| Sessions are **HTTP-only, SameSite=Lax, Secure on https** cookies written by the server; no Supabase client exists in the browser, so no token can reach local storage or page scripts | **Built** (cookie rules unit tested; a live signed-in session was exercised on 2026-12-12 and worked across about twenty page loads and reloads) |
| Every request passes `src/proxy.ts`, which refreshes the session and checks the signature with `getClaims()`; protected pages and the signed-in layout then re-check with `getUser()`, which asks Supabase's server | **Built.** Verified live for signed-out requests, forged-cookie requests and a real signed-in session |
| Protected routes (`/dashboard /discover /rooms /rooms/[roomId] /friends /library /profile /settings`) redirect to `/login?next=<path>`; signed-in users are bounced away from `/login /signup /forgot-password`; if Supabase is not configured the proxy **fails closed** | **Built.** Verified with real requests: unauthenticated, forged cookie, and a real session (signed-in visitors bounced from `/login` and `/signup`; after sign-out the protected pages redirected again with `next` kept) |
| `next=` accepts only a same-site path; protocol-relative, backslash, encoded and control-character tricks are refused; never sends people back to `/login`, `/signup`, `/auth` | **Built, unit tested** |
| Sign-up, sign-in and password-reset messages never reveal whether an email has an account; failed sign-in is one generic message | **Built.** Unknown-account sign-in and unknown-address reset verified live; the account-exists path was not |
| Password rules: 8 to 72 characters with a letter and a number (72 is the limit of the underlying hashing); validated in the browser and again on the server | **Built, unit tested** |
| Reset-password page checks the recovery session **on the server** and shows an "expired" panel (no form) without one | **Built.** The no-session path verified live |
| Changing a password re-checks the current password first, then signs out other devices | **Built, not tested live** |
| "Remember me": off means the session cookie is dropped when the browser closes (a marker cookie strips the lifetime from the auth cookies) | **Built, unit tested; not tested live** |
| Profiles: Row Level Security on, own-row-only select/insert/update, no delete, column-level privileges, anonymous visitors have no access; constraints on every field | **Built.** Tested against a **local Postgres simulation** running the real migration (37 tests). **Applied to the live project**, where a signed-out visitor is refused and one real account could read and edit its own profile. Rules between two real accounts were not tested live |
| Profile trigger cannot fail a sign-up for naming reasons and cannot create duplicates | **Built, tested in the simulation; worked live for one real sign-up** |
| Avatar upload: same-origin check, signed-in check, 2 MB limit, file type read from the real bytes (JPEG, PNG, WebP only; SVG and GIF refused), server-generated path in the user's own folder, cleanup on failure; the browser also re-encodes to 512 x 512 | **Built, unit tested (type detection, paths).** The upload and removal were **exercised live** (an 800 x 600 PNG became a 512 x 512 WebP in the user's own folder; removal deleted the file) |
| Storage policies: a user can write, replace and delete only inside the folder named after their own id | **Built, tested in the simulation; own-folder upload, public read and delete confirmed live for one account** |
| Email-change, account deletion, multi-factor, social sign-in, app-level rate limiting, CSP, monitoring | **Not built** (see "Known limitations") |

## 2. Authentication and session management (built in Phase 3)

- **Supabase Auth** handles accounts. Sessions are stored in **HTTP-only, SameSite=Lax cookies (Secure when the site runs on https)**, not in local storage, so page scripts cannot read them. All sign-in work happens in Server Actions; the browser never holds a Supabase client.
- `src/proxy.ts` refreshes sessions on each request (`getClaims()`, which verifies the token signature), and decides redirects.
- The server **verifies** the session with Supabase again where it matters (`getUser()`, in the signed-in layout and in every Server Action and Route Handler). Cookie contents are never trusted on their own. A forged cookie was tested live and is rejected.
- Email confirmation is required before sign-in works (Supabase project setting "Confirm email", **checked on, live**). An unconfirmed address gets a clear "confirm your email" message with a resend button (60 second cooldown in the page; Supabase's own limits apply on top).
- Sign-out ends the session on Supabase's side too (global scope when "sign out of all devices" is used) and other open tabs sign out through a `BroadcastChannel` message.
- Password rules: SONORA enforces 8 to 72 characters with a letter and a number; leaked-password checks use Supabase Auth's setting (Pro plan and above only). **Rate limiting:** only Supabase's own limits exist today (for example the built-in email service sends 2 emails per hour for the whole project). **SONORA has no limiter of its own yet** (planned, section 7, Phase 12 at the latest).
- Social sign-in is **not built**; the "Continue with Google / Apple" buttons are disabled placeholders. If added: only providers configured in Supabase, redirect URLs restricted to our own domains.
- Redirect targets after sign-in (`next=`) must be paths on our own site (built and unit tested).
- Email links: the recommended templates use `token_hash` and SONORA's `/auth/confirm` route (`verifyOtp`, works on any device). The PKCE route `/auth/callback` also exists for the default templates and needs the same browser. Link addresses are limited by the Supabase "Redirect URLs" allow-list (owner setting, `docs/SUPABASE_SETUP.md`).
- The base address used inside emails comes from `NEXT_PUBLIC_APP_URL` in production, never from request headers, so a forged `Host` header cannot redirect reset links.
- Changing the account email is **not built** (it needs a safe two-step flow); the Settings page says so.
- Optional later: multi-factor authentication.
- Account deletion removes the user and their data (see section 12). **Not built yet**; Settings shows it as "coming soon", disabled.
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

## 8. Secure file uploads (avatars built in Phase 3; attachments Phase 7)

**What the avatar upload does today** (`POST/DELETE /api/v1/profiles/me/avatar`): the browser crops and re-encodes the picture to 512 x 512 WebP (JPEG as fallback), which also drops camera and location data; the server then checks that the request comes from this site, that the user is signed in, that the file is at most 2 MB, and that the first bytes really are JPEG, PNG or WebP (the declared type is not trusted); it stores the file at `<user id>/<random uuid>.<ext>`, saves that path on the profile, and deletes the previous picture. Limits: the server does **not** re-encode, so a hand-made request that skips the browser keeps its metadata; and the `avatars` bucket is **public by design** (anyone with the exact address can see a picture, listing is not possible). Supabase caches public files for up to a year, so a **removed picture can stay reachable at its exact old address for a while** even though the file is deleted (checked live); new pictures always get a new random address. The general design below is still the target for later upload types.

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

### 14b. Music sources (Spotify, YouTube): what was built and the rules it follows

- Spotify: Authorization Code with PKCE and a one-time `state`; **no client secret**. Tokens exist only in an HttpOnly cookie bound to the SONORA user id, and are removed on disconnect and on sign-out. The browser receives the one-hour access token (needed by Spotify's web player); the refresh token never leaves the cookie. Nothing from Spotify is stored in SONORA's database except the track id.
- No audio from Spotify or YouTube is downloaded, recorded, proxied, mixed or sent through SONORA's servers or voice chat. Spotify rooms are not synchronized. YouTube is played only in the member's own visible, unaltered YouTube player and is paused whenever it is not on screen; following the host is opt-in.
- YouTube rooms are private only (interface, server action and database rule).
- Live channel token: `/api/v1/realtime/token` hands the browser the member's own short-lived access token so it can join private live channels. Held in memory, never stored. Since Phase 11C a tab holds ONE shared live connection and one token (the connection and the token are never reused for a different signed-in person, and a token that names someone else is refused). Mitigation for a script-injection risk is the plan to add a Content-Security-Policy (section 15). This is a deliberate, documented exception to "no token in the browser"; it must be reviewed before launch.
- Not done: the official Spotify logo and full attribution design.

### 14c. Music search (discovery Phase A)

- Both search routes need a signed-in member and a same-site request (a request that is not same-site is refused before anything else). Query text is cleaned and length-limited; source, type and the provider paging value are checked against fixed shapes, so nothing is passed to a provider unchecked.
- A per-member limit of 40 searches a minute (`Retry-After` is sent). It lives in server memory, so on a serverless host each instance keeps its own count: it limits abuse and protects the small YouTube allowance but is not a hard guarantee. A shared store is planned for hardening.
- The YouTube key is read only on the server, sent in the `x-goog-api-key` header (never in a URL, so it cannot leak into logs), and never returned to the browser or written to logs. Error text from YouTube is not forwarded; the page gets a fixed plain-language message.
- The member's Spotify access token is used server-side for the search and is never stored, cached or logged. If it has expired the refresh is done by the existing token service and the cookie is rewritten.
- No copy of Spotify or YouTube catalogue data is stored by SONORA. Remote images are shown with `referrerPolicy="no-referrer"` and are not proxied.
- Recent searches are saved only in the member's own browser (`localStorage`), are limited to 8, and are never sent to SONORA.

### 14d. Library: liked songs and recently played (discovery Phase B)

- A library is private. `user_liked_tracks` and `user_recently_played` have Row Level Security with policies only for the owner (`user_id = auth.uid()`); there is no policy, view or function that lets anyone else read them. Every query also names the member explicitly. Tested with two different members in `tests/db/library-migration.test.ts`, including a signed-out visitor.
- Only provider ids are stored, in a checked format per provider, so a row cannot carry free text, a script or a link. Members cannot edit a like, and cannot write plays directly: only `record_recent_play()` can, which is `security definer` with `search_path = ''`, ignores rapid repeats and keeps 50 rows.
- Growth limits: 5,000 likes per member (database trigger), 50 plays, 20 tracks per details request, 50 per status request, 120 library requests a minute and 120 saves a minute per member (in memory; see the note in 14c).
- The live details of saved tracks are read with the member's own Spotify token or the server's YouTube key and passed straight back; nothing is cached for Spotify, and YouTube answers are kept in memory for 10 minutes.
- Server Actions refuse extra fields, wrong provider/id pairs and a signed-out caller. A database error never reaches the page as raw text: known cases become a fixed sentence.
- Open: if a member disconnects Spotify, their liked Spotify song ids are kept (ids chosen by the member, no Spotify content). Spotify's rule to delete Spotify data within 5 days of disconnect should be confirmed against this before a public launch.

### 14e. Playlists and sharing (discovery Phase C)

- **Songs are changed only by database functions.** Members have no insert, update or delete right on `playlist_tracks`; they can read it only through the row policy. `add_playlist_tracks`, `move_playlist_track`, `remove_playlist_track` and the "liked songs" functions are `security definer` with `search_path = ''`, execute right for signed-in members only, and each checks that the caller owns the playlist (otherwise "not found", the same answer as a missing playlist). Tested with two members in `tests/db/playlists-migration.test.ts`.
- **Visibility.** `private` (default): only the owner. `unlisted` (shown as "Link only"): any **signed-in** member who knows the playlist's UUID, through `get_playlist` / `list_playlist_tracks`; it is never returned by any list. `public`: readable by any signed-in member who has the link (the table policy lets members select public rows, but SONORA builds no list of other people's playlists). Signed-out visitors can read nothing (the page sends them to sign in). Setting a playlist back to private closes it at once. The link is not a password: anyone who has it can pass it on, so "Link only" should be described to members as exactly that.
- **No personal data leaks.** A playlist exposes the owner's display name only through `get_playlist`, and only when the playlist is not private; profiles remain readable by their owner alone.
- **Growth limits** by database triggers and checks: 100 playlists per member, 1,000 songs per playlist (a larger add is rolled back as a whole), 50 songs per add, name 1 to 60 characters, description up to 280, no control characters; plus the 120 requests a minute per member limiter (in memory, see 14c).
- **Only provider ids are stored** (checked format per provider), so a playlist cannot carry free text, a link or a script in a song row. Playlist name and description are plain text and are rendered as text by React (never as HTML).
- **Copy, not window.** "Share liked songs" creates a new playlist; the Liked Songs list itself stays private (`user_liked_tracks` has no other-member policy).
- Open: public/link-only playlists are visible to every signed-in member who has the id; there is no report or moderation path for abusive names yet (Phase G / launch).

### 14f. The player and the queue (discovery Phase D)

- **Nothing new on the server.** Phase D adds no route, no table and no migration. The queue lives in the browser's `localStorage` under a per-member key as provider + id pairs; a saved queue is read back **strictly** (maximum size, each id checked against the provider's id shape, unknown fields ignored, anything malformed discarded to an empty queue), so a damaged or hand-edited value can neither break the page nor play something unexpected. It is never sent anywhere except as ids to the existing `GET /api/v1/library/resolve`.
- **No provider content is stored** (titles, covers, lengths): the player reads them live; the Spotify access token stays in memory in the page (fetched from the existing token route, kept until 60 seconds before it ends) and is never written to `localStorage`.
- **Spotify.** The player uses the member's own connection and only the two scopes the app already asks for (`streaming`, `user-modify-playback-state`); it plays one song at a time on a device named "SONORA (this browser)". No audio is captured, mixed or relayed.
- **YouTube.** Only YouTube's own IFrame player is used, from `youtube.com`. No Content-Security-Policy is set yet (section 15), so nothing blocks the frame today; **when one is added it must allow `youtube.com` frames and scripts and Spotify's `sdk.scdn.co` / `api.spotify.com`**, or the player breaks. The `Referrer-Policy: strict-origin-when-cross-origin` header already keeps the referrer YouTube requires. SONORA never reads or alters the video; it calls play, pause, seek and volume.
- **Plays only when asked.** A song starts only from a press on a Play / queue control (or by finishing the song before it); a restored queue stays paused. The player stops and hides inside listening rooms, so two players never run at once.
- Open: the Spotify like rule and YouTube's terms link / Made-for-Kids handling are policy questions listed in MUSIC_DISCOVERY.md section 10, not security holes.

### 14g. Artist and album pages, saved albums, followed artists (discovery Phase E)

- **Private lists, ids only.** `user_saved_albums` and `user_followed_artists` (migration 5) have Row Level Security on and exactly three policies each (select, insert, delete) that compare `user_id` with the signed-in member; there is no update grant and no policy for anyone else, so another member, a signed-out visitor or the browser's own key can neither read nor change them (tested with two members and an anonymous role). Every query in `catalog-db.ts` also names the member, so a mistake in a policy would not widen it. Only the provider and the provider's id are stored (22 letters and digits, enforced by a database check), never a name, cover or text; at most 2,000 of each per member (trigger, `security definer`, `search_path = ''`, not callable by members).
- **Server Actions** (`setAlbumSavedAction`, `setArtistFollowedAction`) check, in order: accounts are set up, the member is signed in (never trusted from the browser), the write allowance (120 a minute), then the input again with a strict schema (extra fields refused) before acting with the member's own login.
- **Routes** (`/api/v1/music/artists|albums/...`, `/api/v1/library/albums|artists/...`): same-site check, signed in, 120 requests a minute per member, never cached. The **Spotify token never reaches the page**: SONORA's server reads the member's own connection from its HttpOnly cookie, asks Spotify, and sends back only the fields it mapped (a strict schema per item, https-only image addresses); the raw Spotify answer is never passed on.
- **No request injection.** An id is checked against Spotify's exact shape (22 letters and digits) **before** it is placed in a Spotify address, a page address or an "Open Spotify" link; `../me`, text and wrong lengths are refused without any request (tested). Page addresses with a bad id are a 404.
- **Pages** `/albums/<id>` and `/artists/<id>` need sign-in at the proxy (added to the protected list) and again on the server.
- **Saving does not touch the member's Spotify account** and no new Spotify permission is requested; the endpoints used need only the member's existing connection.
- **No provider content stored**; nothing is cached on the server; the browser keeps nothing new except what is on screen.
- Open: Spotify's "save/follow must signal back to Spotify" guideline (see MUSIC_DISCOVERY.md section 11); the pre-existing observation that `/playlists` is not in the proxy's protected list (the signed-in layout and the page still turn visitors away, so it is a missing first check, not an open page) is noted for you to decide.

### 14h. Listening rooms and the music pages (discovery Phase F)

- **No new tables, columns or permissions.** Songs go on a room's queue through the existing `room_queue_items` rules, which the database enforces whatever the app sends: only a member of the room can insert, `added_by` must be the caller, the row's provider must equal the room's music source (a foreign key), the id must have the provider's exact shape, Spotify rows can hold no text, and a queue holds at most 100 rows.
- **The Server Action** (`addSongsToRoomAction`) checks, in order: accounts are set up, the member is signed in (never trusted from the browser), the write allowance (120 a minute), then the input with a strict schema (extra fields are refused, so a browser cannot send a label or an "added by"; 1 to 50 songs; room id a UUID). Each id is checked against its provider's exact shape before use (`../me` and ids with a query string are refused), all songs must be from one provider, and the member's **membership and the room's source are read again from the database before any write**. It always writes `label = null`; the "added by" is the signed-in member, set on the server.
- **The read route** `GET /api/v1/rooms/mine` (the "Add to a room" list): same-site check, signed in, 120 requests a minute, never cached. It returns only rooms the member belongs to (decided by the database with the member's own login), so a private room is never named to anyone outside it. The optional `item` is checked by shape.
- **Titles of queued songs are read live and never saved**: YouTube titles and thumbnails through the existing `/api/v1/library/resolve` (the server's YouTube key stays on the server), Spotify details with the member's own connection. This is what keeps SONORA inside YouTube's rule not to keep its data beyond 30 days and Spotify's rule not to keep copies.
- **Spotify is never synchronized.** A Spotify room has no shared playback state (the database refuses to create one, tested in migration 2's tests); nothing here changes that, and no Spotify audio is relayed.
- Not a new risk, but worth knowing: any member of a room can add to its queue (up to 100), and only the host, co-hosts or the person who added a song can remove it. A member who fills a queue can be removed by the host.

### 14i. Hardening and authentication protection (discovery Phase G)

- **Audit result:** 27 API routes, 25 behind a sign-in guard, 2 public on purpose (`/api/health`, `/api/v1/playback/clock`, nothing personal). All 6 Server Action files check the signed-in member in their first lines, except the five sign-in and account-recovery steps. All protected pages are listed in `src/lib/auth/routes.ts` and checked again by the signed-in layout on the server.
- **Fixed:** `/playlists` was missing from the protected paths (the layout's second check still turned visitors away). Now listed and tested.
- **Guarded by a test from now on:** `tests/unit/route-protection.test.ts` reads the source and fails, naming the file, if a new page area, API route or Server Action ships without its check, if a write route lacks the same-site check, or if the album and artist handlers reach Spotify before the guard.
- **Tried signed out, live:** 15 protected pages (307 to the login page), 22 read endpoints plus search for both providers (403 for a stranger, 401 for a same-site request without a login), 3 write requests (403 from strangers and other sites, 401 same-site). Details: [MUSIC_DISCOVERY.md](MUSIC_DISCOVERY.md) section 13.
- **Scans:** no secrets in source, YouTube key only in a header, no server settings in browser files, one fixed-text `dangerouslySetInnerHTML`, all new-tab links with `noopener noreferrer`, `npm audit` 0 vulnerabilities (production packages).
- **Still open:** no Content-Security-Policy; production headers (HSTS) unchecked; the live two-account test has not been run (the rules are proven in the database tests; a script for you is in section 13); Server Actions were not called signed out from outside the app.

### 14j. Rooms, invitations and friends (Phase 5)

- **Invitation links:** 256 random bits made on the server; only the SHA-256 hash is stored, so a database leak cannot rebuild a link; shown once; always expiring (30 days at most) with an explicit use limit; revocable; the table has no grants, only functions read it. Opening a link never joins by itself (a preview and a confirm click), the page is `noindex`, and the site's Referrer-Policy keeps the address from other sites. Unknown tokens look the same as made-up addresses.
- **Permissions live in the database** (security-definer functions and policies); the buttons mirror them (`src/lib/rooms/permissions.ts`); each side is tested on its own (unit tests for the screens' matrix, database tests for the real rules), but no single test compares the two, so a change to a rule must be made in both. No role escalation: only the host promotes, a moderator cannot touch the host or another moderator, ownership moves only by an explicit hand-over.
- **Privacy:** private rooms never appear in discovery; discovery returns only what the card shows; members see each other's name and picture only inside a room; direct invitations go only to friends, so a stranger cannot be spammed by guessing a username.
- **Abuse limits:** 10 friend requests a minute, 50 pending requests, 200 friends, 50 pending invitations per room, 20 active links per room, 10 rooms per host, 120 writes a minute.
- **Covers:** public bucket, random names, host-only writes, 2 MB, type and magic bytes checked on the server, old file removed on replacement.
- **Realtime:** private channels only; a person can receive on `user:<id>` only for their own id; Presence is limited to members of that room.
- **Open:** the Realtime and storage policies are tested in an in-memory stand-in, not yet on the live project.

### 14k. The listening engine (Phase 6)

- **Reorder and shuffle are database functions that check who is asking** (host or moderator of an open room, from the caller's own login) and take a per-room lock, so two people cannot corrupt the order. The helpers they use (`apply_queue_order`, `notify_queue_changed`) cannot be called by browsers. The anonymous role has no access to any of it.
- **The play order (`sort_key`) cannot be written by a browser:** no insert grant for the column (a value sent with an insert is refused) and no update grant on the table. A trigger sets it.
- **Repeat mode is part of the revision-checked playback state**, writable only by managers of an open room, restricted to three values by a database check.
- **"Started a song" lines are written by a database trigger**, never by the browser, so they cannot be forged. They keep only the provider's song id (no title), which keeps SONORA inside YouTube's and Spotify's rules about stored data. Titles are looked up live.
- **The new live message uses the same private channel and the same membership policy as every other room message.** Nothing is sent continuously; a position is never streamed.
- **Volume, mute and the visualizer are local to the browser** and carry no data to the server. The visualizer is decorative.
- Tested in the local database (`tests/db/listening-engine-migration.test.ts`). The migration was run on the live project on 2026-12-14 and the new columns and functions were confirmed to exist; **the permissions and behaviour on the live project have not been tried** (needs a real room and a second account).

### 14l. Voice chat (Phase 7)

- **No identity is taken from a browser.** Who is in voice comes from `auth.uid()` inside database functions, not from presence keys or message bodies. Every signal is stamped with the real sender and both session ids by `send_voice_signal`; the receiving browser still validates the content (kind, shape, size, ids) before it reaches a peer connection, and ignores messages for an older session.
- **Only two people can exchange signals:** both must be members, in voice, in the same open room. A person can receive only the topic that ends in their own user id, and only while they are a member. No policy lets a browser send on a voice channel.
- **Limits:** 8 people per room, 16 KB and 25 candidates per signal, 600 signals a minute per person, 30 requests a minute to the ICE route. A peer that sends an offer it is not allowed to send (only the smaller user id offers) is ignored without disturbing a working connection.
- **Stale sessions** disappear after 45 seconds without a heartbeat, and at once when someone leaves or is removed from the room or the room closes. A second tab takes over from the first.
- **TURN credentials stay on the server** (environment, no `NEXT_PUBLIC_`), are only given to signed-in members of an open room, are made fresh and short-lived when a shared secret is used, and the secret itself never reaches the browser. No Supabase secret key is used anywhere in voice.
- **Microphone:** requested only when someone presses Join, never on page load; every track is stopped on leave, when the page goes away, and when a join is abandoned. The site's `Permissions-Policy` already allowed the microphone for the site itself only.
- **Privacy:** audio is peer to peer and encrypted by WebRTC (DTLS-SRTP), and is never recorded or stored by SONORA. Peer-to-peer means the other people in voice can see your IP address; public STUN servers (Google's by default, configurable) also see it. A TURN-only mode that hides it is not built.
- **Not verified on the live project:** migration 9 has not been run there, so the live policies and the real Realtime delivery of voice messages are unproven. They are tested only in the local database with a stand-in for Realtime.

### 14m. Screen sharing (Phase 8)

- **Nothing is captured without a press.** The browser's own picker opens only from a button press (the browser requires it too), and SONORA has no source list of its own. There is no automatic, hidden or background capture, and no recording: the picture is peer to peer, never stored and never sent through SONORA's servers.
- **Always visible.** While a person shares, a "You are sharing your screen · Stop sharing" reminder shows on every page, besides the browser's own indicator.
- **Always released.** Every captured track is stopped when the share ends: Stop, the browser's own Stop sharing, a moderator ending it, the same person starting in another tab, leaving or being removed from the room, the room closing, a database refusal, and the page closing.
- **No identity is taken from a browser.** Who is presenting comes from the database; every signal is stamped with the real sender and the share's session by `send_screen_signal`; the receiving browser validates the content again and ignores anything from an older share.
- **Only the presenter and ONE other member can exchange signals:** both must be members of an open room, exactly one the current presenter, in the allowed direction (a viewer cannot send offers; the presenter cannot send watch requests or answers; viewers cannot talk to each other). A person can receive only the topic that ends in their own user id, and only while a member. No policy lets a browser send on a screen channel.
- **Permissions:** any member may present when nobody else is; only a host or moderator may end someone else's share, and the database enforces it.
- **Limits:** one presenter per room, at most 6 viewers (enforced by the presenter's own browser, to protect their upload), 16 KB and 25 candidates per signal, 600 signals a minute per person per room, stale shares dropped after 20 seconds.
- **No sound is captured:** only video is asked of the picker.
- **No service-role key** is used in any of it; TURN credentials stay server-side exactly as for voice.
- **Privacy:** peer to peer means each viewer can see the presenter's IP address and the presenter theirs (and the STUN servers see both). A relay-only mode is not built.
- **Not verified on the live project:** migration 10 has not been run there, so the live policies and the real Realtime delivery of screen messages are unproven. They are tested only in the local database with a stand-in for Realtime.

### 14n. Messaging (Phase 9)

- **Browsers cannot touch the tables.** All 11 messaging tables have Row Level Security on, no policy and no rights; every read and write is a function that reads `auth.uid()` itself. A sender, owner or reader id typed by a browser is never read. Tests check this by trying direct table access and by guessing ids as strangers.
- **Who may read:** room chat, members of that room; private messages, the two people in that conversation. Starting and sending in a private conversation needs an accepted friendship (reading continues if the friendship ends).
- **Plain text only.** A message is cleaned (control and direction-override characters removed, long blank runs shortened) and stored and drawn as text; a test forbids `innerHTML`-style code in all chat files. Links are http(s) only and open with `rel="noopener noreferrer nofollow"`; addresses with a user name or password in them are not linked.
- **Files:** a private bucket. The database approves an upload (type allowlist, extension must match, 50 MB ceiling, rate limits, 8 waiting at most, membership, friendship, room open) and records a pending row for ONE path; Storage accepts bytes only for such a path. Storage enforces the size and type list again. The app's server reads the first bytes and refuses a file that is not what its type says; the database then compares Storage's own record of size and type with what was approved before a file can be sent. Only the uploader can attach it, only in the same room or conversation, and only once. Reading needs membership and a file that is in a message. Links last 5 minutes. Nothing that can run as a program or script is allowed (no executables, scripts, HTML, SVG, archives, or macro-capable Office files). A hand-made client that skips the app's routes is still held to the allowlist, the size ceiling and the private bucket by the database and Storage.
- **Rate limits (per person, in the database so they hold across servers):** messages 30 a minute, edits 30, reactions 60, pins 30, read marks 120, searches 30, new conversations 30 per 10 minutes, file approvals 20 per 10 minutes (and at most 8 waiting), file links 300 a minute.
- **Live channels are private and receive-only for content.** There is no insert policy for broadcast; only the functions can send messages, edits, reactions and receipts. A browser may send presence ("is typing") on a channel it may join; it carries no text. A person receives only their own inbox.
- **Notifications:** only the recipient reads them; a room's or conversation's notifications are removed when the person leaves it; a muted room still lets @mentions through (a deliberate choice, stated in the settings).
- **No service-role key** is used in any of it (tests forbid it in all chat code). No browser push notifications and no service worker.
- **Stickers and GIFs (migration 12):** the database accepts a sticker only from its list of 20 names and a GIF only as a plain id (5 to 40 letters or numbers) with a size (1 to 2,000) and a title (100 characters at most); a table check rejects anything else even from a function bug. No address is ever stored or accepted: the app builds `media.giphy.com/media/<id>/200w.gif` itself, so a message cannot point a reader's browser at another site. The GIF search route is signed-in, same-site and rate limited (30 a minute), keeps `GIPHY_API_KEY` on the server (never in an answer, a log or an error; GIPHY's own error text is never passed on) and returns only id, size and title. Viewers' browsers load the GIF from GIPHY, which can see their IP address (stated in the report). Deleted stickers and GIFs lose their id as well.
- **Known gaps:** a removed room member's already-open channel can keep receiving until it reconnects or its login renews (reads, sends and files are refused at once); files of a deleted account or room stay in Storage until a cleanup job exists; read functions are not rate limited by SONORA; no hide-my-online-status switch; messages are not end-to-end encrypted.
- **Verified on the live project (2026-12-14, after the owner ran migration 11):** the tables have RLS on with no policies and no Data API access; the functions, the private `chat-media` bucket with its 3 policies and the 5 chat live-channel policies are present; a real room's chat opened its private channel and loaded. **Still unproven live:** sending and receiving between two accounts, Storage uploads and signed links, and real notifications. Those are tested only in the local database with stand-ins for Realtime and Storage, and in a browser against an in-page fake server.

### 14o. Privacy, blocks, follows and profiles (Phase 10A)

- **Browsers cannot touch the tables.** `user_privacy`, `user_blocks` and `user_follows` have Row Level Security on, no policy and no rights; every read and write is a function that reads `auth.uid()` itself (`search_path = ''`). Helpers (`is_blocked_between`, `effective_privacy`, `friend_ids`, `rule_allows`) cannot be called by browsers. A test forbids social code from reading the tables directly or touching the secret key.
- **One door to someone else's profile** (`get_profile`): it applies their settings, friendship and blocks in both directions. Defaults are private (friends only; artists to friends; recent songs to nobody; no following until they choose Everyone). A section is never wider than the profile. A blocked pair, and a person who does not exist, are indistinguishable ("not found"; friend requests answer `user_not_found`).
- **Blocking is private:** only the blocker can list their blocks; the blocked person is never told. Blocking deletes the friendship or request and any follows between the two.
- **Following** is allowed only on a profile set to Everyone; leaving Everyone removes followers who are not friends.
- **Rate limits (per person, in the database):** 120 profile views a minute, 30 privacy changes an hour, 30 block changes an hour, 120 follow changes an hour; 500 follows and 200 blocks at most.
- **Cover pictures:** public bucket by design (random names, no listing), 2 MB, JPEG / PNG / WebP by the file's first bytes (checked in the browser, on the server and by the bucket), written only inside the owner's folder (four storage policies plus a table check on the path shape). Names, bios and genres are drawn as text only.
- **Known gaps:** blocks do not reach shared rooms, room chat, voice or old private conversations; a profile that is not shared still shows its name and picture to anyone who knows the username; a deleted account's picture files stay in Storage.

### 14p. The listening record (Phase 10B)

- **Browsers cannot touch the tables.** `listening_sessions`, `listening_days`, `listening_tracks` and `listening_companions` have Row Level Security on, no policy and no rights; every read and write is a function that reads `auth.uid()` itself (`search_path = ''`). A test forbids code from reading them directly or touching the secret key.
- **Nobody can submit minutes.** The only write path is `listening_heartbeat`, which accepts presence (room, page id, playing, visible, song) and credits only the real time since the person's previous heartbeat, at most 45 seconds, only if both were good, one session at a time, rate limited, and serialised per person. A test forbids the browser code from ever sending seconds, totals or progress. The record cannot exceed one second per real second.
- **A claimed song only counts if it belongs:** YouTube songs come from the room's own saved state; a Spotify song must be in that room's queue. The page cannot name any other song.
- **Membership and room state are re-checked on every heartbeat** (member, open room, YouTube playing state), so a removed member or a closed room earns nothing.
- **Privacy:** only the person can read their record; companions never include blocked people either way; nothing is shown to anyone else in this step. Genres are looked up fresh with the person's own Spotify connection and never stored, so a genre cannot be planted. A person can erase their whole record at any time.
- **Rate limits (per person, in the database):** heartbeat 8 a minute, summary reads 60 a minute, time zone 20 an hour, clear 5 an hour.
- **Known gaps:** Spotify time is the player's word only (labelled so); a determined person can send false "playing" heartbeats, bounded to real time, one place at a time, in a room they belong to.

### 14q. Achievements (Phase 10C)

- **Browsers cannot touch the tables.** `achievement_definitions`, `user_achievements` and `voice_credit` have Row Level Security on, no policy and no rights; every read is a function that reads `auth.uid()` itself (`search_path = ''`). The measuring and unlocking functions and every trigger function cannot be called by browsers. A test forbids the app code from reading the tables, touching the secret key, or calling anything but the three allowed functions.
- **Nobody can submit progress.** There is no input that carries a count, a total or an unlock: the database measures each rule from real records (friendships, rooms, the room join log, reactions, 10B's listening sessions, voice credit). One row per person and achievement (the key forbids a second unlock), re-asking changes nothing.
- **Anti-abuse rules inside the measurements:** reactions count one per person per message, at most 10 per person, never your own, never blocked people, never deleted messages; voice and shared listening count only real time between two heartbeats with someone else (not blocked) present, capped per heartbeat and reset after a silence.
- **The engine can never harm the thing it follows:** every trigger swallows its own errors, so a failure cannot undo or block a friendship, room, reaction, listening session or voice heartbeat (tested by making the engine crash). Voice counting is wrapped the same way.
- **Privacy:** only you can read your progress; badges on a profile follow the owner's fourth privacy switch (friends by default), are never wider than the profile, and never appear on a limited card.
- **Rate limits (per person, in the database):** reading achievements 30 a minute, marking seen 60 a minute.
- **Known gaps:** the reveal is polled once a minute rather than pushed; reactions are the only community signal until the feed exists; the bell entry waits for 10F.

### 14r. Social feed (Phase 10D)

- **Browsers cannot touch the tables.** `activity_events` and `activity_reactions` have Row Level Security on, no policy and no rights; every read is a function that reads `auth.uid()` itself (`search_path = ''`). Nobody can write an event: only database triggers do, and the recording and visibility functions cannot be called by browsers. A test forbids the app code from reading the tables, touching the secret key, or calling anything but the four allowed functions.
- **One privacy check for everything.** Whether a viewer may see a person's activity is decided in one function (`activity_can_see_person`) that the feed, "listening now", reactions and the live pings all use: yourself always; otherwise the person must exist, nobody has blocked anybody, and BOTH the person's profile choice and their new activity choice must let the viewer in (the activity choice is never wider than the profile). It is asked again on every read, so a change of mind, a block, an unfollow or a closed room takes effect at once.
- **Private rooms never appear, by construction.** No event is ever written for a private room, a session in one or a join to one; and every read also requires the room to be public and open now, so a room that is later closed or made private disappears. "Listening now" shows only public rooms and never the song.
- **Only what is in your feed can be reacted to.** A reaction needs the item to be yours, a friend's or a followed person's, and visible to you; anything else answers "not found", the same as an item that does not exist.
- **No flooding:** at most 40 new events per person per hour; duplicates are impossible (one unique key per real thing: a room opened, a join per person and room, a session, an achievement, a follow); reading the feed 120 a minute, reactions 120 a minute, "listening now" 60 a minute, removing 60 an hour.
- **The recorder can never harm the thing it follows:** every trigger swallows its own errors, so a failure cannot undo or block a room, a join, a follow, an achievement or a listening session (tested by making the recorder crash).
- **Live pings carry nothing:** the message says only "look again", goes only to the people who may see the event (at most 100 per event; the rest catch up when their page looks), on a private channel only its owner may receive; browsers cannot send on it.
- **Removing:** you can remove your own items for everyone; they stay recorded (so the same thing is not posted again) but are never shown or counted again.
- **Known gaps:** old events are kept (the feed shows 30 days; no clean-up job yet); "listening now" is polled every 45 seconds rather than pushed; a person with more than 100 friends and followers is poked for the first 100 only.

### 14s. Discovery and communities (Phase 10E)

- **Browsers cannot touch the reports table.** `room_reports` has Row Level Security on, no policy and no rights; reports are written only by `report_room` and read only by `list_room_reports` (host and moderators, without the reporter). A test forbids the app code from reading the table, touching the secret key, or calling anything but the three allowed discovery functions.
- **Private and closed rooms never leak.** The room list, the tag counts, the community details and the reporting function leave them out for anyone who is not in them, and answer "not found" in the same way as for a room that does not exist. Counts of people listening or joining are numbers only.
- **Only people who chose to be found are suggested** (profile set to Everyone), never anyone blocked in either direction, never yourself, and only with a real, shown reason. Reasons that rest on someone's private data respect that person's choice (artists only when they let you see them; friends in a room only when their activity choice lets you). Searching finds only discoverable people and your own friends.
- **Tags are plain data.** Stored lower-case, at most five, 2 to 24 characters, no markup characters, no control characters; always drawn as text; each tag link is built from a checked tag. Only the host can change them (the row rule for rooms).
- **Reporting is rate-limited and not a weapon:** 10 reports an hour, one open report per person and room, never about your own room; a report changes nothing about a room by itself, so reporting cannot be used to take a room down.
- **Rate limits (per person, in the database):** people search 60 a minute, reporting 10 an hour, reading reports 60 a minute.
- **Search text is cleaned:** `%` and `_` are ordinary characters, control characters become spaces, text is cut at 60, the genre filter is exact.
- **Known gaps:** no moderation console or automatic action on reports (you read them in the dashboard); the people search reads every profile (fine now, would need an index at scale); old reports are never cleaned up.

### 14t. Notifications for the social features (Phase 10F)

- **Nobody can forge or change a notification.** Browsers have no rights to `notifications` or `notification_preferences`; lines are written only by database triggers (follow, achievement, feed reaction, report, join) and the internal `recommend_room_if_due`, none callable by browsers (tested with privilege checks and by trying to write and call). A test forbids any app code from reading the tables or calling those functions.
- **Reports never name the reporter.** The line carries no person at all, and the wording cannot show one; reports reach only the room's host and moderators.
- **Blocks and privacy hold:** nothing is made about yourself or between people who blocked each other (either direction), and blocking removes the earlier follow, feed-reaction and join lines between the pair. A room suggestion names a friend's presence only as a count, only for friends whose own activity choice lets you see them, and only for a public, open room whose host has no block with you; the room's name is returned only while it is public and open.
- **Anti-spam:** one unread line per group (a count up to 999), a one-hour follow de-duplication, one suggestion per 24 hours looked for at most hourly, the same room not again for 30 days, suggestions off by default, a switch per kind, settings changes 60 a minute.
- **Failures are contained:** every maker and clean-up trigger swallows its own errors, so a follow, unlock, reaction, report or join can never be undone or blocked by a notification fault (tested by making the notification code crash); the suggestion look sits inside the presence ping's own safety net.
- **Known gaps:** in-app only (no email or push); old notifications are kept; a feed-reaction line names the reactor.

### 14u. Security hardening (Phase 11A)

- **A systematic cross-user test.** `tests/db/security-matrix.test.ts` runs the whole database and has a stranger call every function a signed-in person may call, with a victim's private ids in every position and with words aimed at the victim's secrets. It fails on any leaked word, any changed or removed victim row, any function or table right for signed-out visitors, any table without Row Level Security, any `SECURITY DEFINER` function without a fixed search path (in `public` and `private`), and any change to the reviewed list of browser table and column rights.
- **Membership questions closed.** Ten helper functions that Row Level Security needs (`is_room_member`, `is_room_manager`, `room_role`, `is_conversation_participant`, `can_invite_to_room`, `is_room_host_text`, the four `can_*_chat_object` / `chat_object_in_scope`) were callable by any signed-in person with any ids. The policies now call copies in the `private` schema and the public versions are closed to browsers (migration 19). **The web API's "Exposed schemas" setting must never include `private`.**
- **Limits counted in the database.** Search, library reads, member actions, GIF search, voice server lookups and friend requests are limited per person by `api_take` (six fixed names; unknown names refused); the old in-memory limit stays in front and is the whole limit if the migration is not run.
- **Spotify cookie sealed** (AES-256-GCM with a key derived from `SONORA_COOKIE_SECRET`); old readable cookies are still understood; a different or missing secret reads as "not connected".
- **Content-Security-Policy in report-only mode**, production builds only; reports are cut to four harmless fields (rule, blocked origin, page path, report or enforce) and logged; the route caps size, limits floods and always answers 204.
- **Unused secrets removed** (`SUPABASE_SECRET_KEY`, LiveKit, music provider): the app reads no Supabase secret key anywhere, and tests forbid it.
- **Known gaps:** CSP scripts still allow inline code (nonces would stop SONORA's cached pages working); app-wide YouTube and GIPHY quotas are not protected by per-person limits; signed-out routes rely on Supabase's per-address limits; no CAPTCHA; "Realtime: allow public access to channels" is still on in the dashboard.

### 14v. Account trust (Phase 12B)

- **Deleting an account** (`public.delete_my_account`, migration 21) needs the person's own username and a password sign-in in the last 10 minutes, checked **in the database**, so someone who stole a session and calls the function directly is still stopped. The app asks for the password (checked with a throw-away client), removes the person's files through Storage first (any failure stops everything), then calls the function. Every foreign key to `auth.users` cascades or sets null; a test fails if a future migration adds one that would block a deletion, and another scans **every uuid column of every table** after a deletion for leftovers.
- **Download my data** (`export_my_data`) reads only the caller's rows; other people appear only as usernames and what they wrote (including notification previews of their messages) is left out. POST only, same-site only, never cached, three an hour.
- **Reports about people and messages** (`report_user`, `report_message`): no browser rights on the tables; you can only report someone you could already see or meet (so it cannot be used to find out who has an account); a copy of a reported message is kept; the reported person never sees who reported. Read by the owner in the dashboard: [MODERATION.md](MODERATION.md).
- **Known gaps:** deleting an account cannot remove files **other people** uploaded in a direct conversation with the person (Storage only lets the uploader delete a chat file); an owner query finds them. `last_sign_in_at` as proof of a recent password sign-in is **untested on a live project** (a failure refuses the deletion, it never allows a wrong one). Nobody is notified when a person or message report arrives.

## 15. Browser security headers and CSP

- Built now: `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy` (camera, geolocation and payment off; microphone and display capture for our own origin only).
- HTTPS and HSTS are provided by Vercel on the production domain.
- **Content-Security-Policy:** sent in **report-only** mode since Phase 11A (see 14u); enforcing it is Phase 12, after the reports are clean.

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
| 3 | RLS enabled on every table; cross-user database tests pass. **Met for `profiles` and the `avatars` bucket in the local simulation; not yet run on the live project** |
| 4 | Sessions verified server-side; open-redirect test; rate limits on auth. **Delivered in Phase 3** (session verification and redirect tests done; **SONORA's own auth rate limits are not built**, Supabase's built-in limits apply) |
| 5 | Blocking works; requests cannot be spammed |
| 6 | Private rooms invisible to non-members; invitation tokens hashed; role matrix tested |
| 7 | Upload allow-list and size limits enforced; messages rendered as text |
| 8 | Tokens minted server-side only; extra body fields rejected; removal ends the connection |
| 9 | Share indicator and stop control verified; no recording |
| 10 | Rights check wired in before any playback; licence terms recorded |
| 11 | Notifications cannot leak other users' data |
| 12 | CSP enforced, rate limiting live, dependency audit clean, penetration-style review done |

## 19. Open items

- **Phase 3 limitations to decide or build:** SONORA's own rate limiting on sign-in, sign-up, reset and uploads; server-side re-encoding of avatars; email change; account deletion; multi-factor; clean-up of orphaned avatar files if a profile save fails after upload; link scanners can use up a one-time email link (the expired-link screen offers a new one); profile `select` is own-row only until friends and rooms define wider visibility; the `profiles` insert-own policy deviates from the Phase 1 draft (reason in `DATABASE_SCHEMA.md`).

- Rate-limit service (section 7).
- Minimum age, privacy policy and terms (section 12).
- Retention periods (section 12).
- Malware scanning for uploads (section 8).
- GIF service and its terms (Phase 7).

## Logging and error reports (Phase 11D)

Logs carry codes, counts and states only (src/lib/observability/redact.ts): a field whose name says secret or content is replaced whatever its value; a value that looks like a token, key, email or long opaque string is replaced; a sentence becomes "[text]"; an error's own message is kept only after secrets, emails, addresses, ids, quoted database values and web-address queries are removed, cut to 200 characters. `POST /api/v1/client-error` is public on purpose (a sign-in page can break), reads only same-site requests, 4 KB, 30 a minute per address, re-scrubs everything and writes one line; it is limited, not spoof-proof (the same-site check rests on a header a script can fake). `GET /api/health/ready` answers only "ready" or "degraded".
