# SONORA: Technical Architecture

> **Status:** Phase 1 design. Sections marked **(built)** exist in the repository today. Everything else is a design for later phases and has not been implemented or tested. No Supabase project, LiveKit project or music provider is connected.

## 1. Guiding principles

1. **Authorization lives in the database.** Row Level Security (RLS) decides who can see and change data, so the web app, a future mobile app and any server code are all held to the same rules.
2. **Secrets never reach the browser.** Server-only code is marked with `server-only`, and the build fails if a Client Component imports it. **(built)**
3. **Validate every input at the edge.** Zod schemas run on the server for anything a user can send. **(built: primitives)**
4. **Expected failures are return values; bugs are exceptions.** One `ActionResult` shape is used everywhere. **(built)**
5. **Features are separate from shared infrastructure.** `features/*` holds product code; `lib/*` holds code that knows nothing about the product screens. **(built: folders and rules)**
6. **Music is licensed or it does not play.** Rights are checked by default-deny code before any track starts. **(built: rules and types)**
7. **No fake features.** Unbuilt things say "coming soon"; demo data is labelled as demo.

## 2. Technology stack

Versions are the ones installed in Phase 1 (see `package.json`).

| Area | Choice | Notes |
| --- | --- | --- |
| Framework | Next.js 16.5.1, App Router | Runs on Node.js. Turbopack build. |
| UI library | React 19.3 | Server Components by default. |
| Language | TypeScript 6, strict | Also `noUncheckedIndexedAccess` and related checks. |
| Styling | Tailwind CSS 4.3 | Design tokens and the two themes in `src/app/globals.css`. |
| Animation | `motion` 15 | The current package name of Framer Motion (see section 14). Respects reduced motion. |
| 3D | `three` 0.187, `@react-three/fiber` 9, `@react-three/drei` 10 | Procedural scenes only (no model files). Lazy loaded, with a static poster fallback (section 3.6). |
| Icons | `lucide-react` | |
| Validation | `zod` 4 | |
| Server-only guard | `server-only` | Official React/Next guard package. |
| Tests | Vitest 5 | Unit tests (161 at the end of Phase 2); browser tests are planned for Phase 12. |
| Lint | ESLint 9 with `eslint-config-next` | |
| Database, auth, realtime, storage | Supabase (hosted) | Not installed yet; arrives in Phase 3 and 4. |
| Voice and screen share | LiveKit Cloud (or self-hosted) | Not installed yet; arrives in Phase 8. |
| Music | A licensed provider, not chosen | Interface and rules only. |
| Hosting | Vercel (app), Supabase (data), LiveKit Cloud (media) | |

## 3. Frontend architecture

### 3.1 Folder map **(built)**

```
src/
  app/                  Routes and page-level files only
    (marketing)/        Public pages (landing). Phase 1: the status page lives here.
    (auth)/             Sign in, sign up, callbacks (Phase 4)
    (app)/              Signed-in product: dashboard, rooms, friends (Phases 2 and later)
    api/                Route Handlers
    layout.tsx          Root layout, fonts, metadata, viewport
    globals.css         Tailwind import and design tokens
    error.tsx, global-error.tsx, not-found.tsx, loading.tsx
  components/
    ui/                 Small building blocks with no product knowledge (Button, Modal, Tabs, Switch...)
    layout/             Page structure (site header and footer, app sidebar, top bar, tab bar)
    music/ rooms/ social/ profile/ theme/   Reusable pieces used by several pages (cards, rows, chat, theme preview)
    three/              The 3D scenes and their fallbacks
    brand/ decor/ providers/ shared/        Logo, chrome ribbon, context providers, small shared pieces
  features/             One folder per product area (see 3.2)
  lib/                  Infrastructure with no screens
    supabase/ livekit/ music/ validation/ utils/
  hooks/                Shared React hooks
  types/                Types shared across areas
  config/               Site settings and environment handling
```

Route groups such as `(marketing)` organise code without changing URLs.

Phase 2 filled in `features/` (landing, auth, dashboard, discover, rooms, friends, library, profiles, settings), `hooks/`, `lib/mock-data`, `lib/player`, `lib/search`, `lib/theme`, `lib/art` and `lib/format.ts`. Folders for features that do not exist yet (`lib/supabase`, `features/voice`, and so on) are still empty. Git does not track empty folders, so they appear in the repository when their first real file is added.

### 3.2 Dependency direction

Imports go **down** this list, never up:

```
app  →  features  →  components, lib, hooks  →  types, config
```

- `app/` composes features. It holds routing, not business logic.
- A feature may use `components`, `lib`, `hooks`, `types`, `config`.
- A feature does **not** import another feature's internals. If two features need the same thing, it moves to `lib/` or `components/`. In Phase 2 the profile editing form, used by both the profile and settings pages, moved to `components/profile/` for this reason. Only `src/app` imports from `src/features` (checked by search; a lint rule is still planned).
- `lib/` never imports from `features/` or `app/`.

### 3.3 Inside a feature (convention for later phases)

```
features/rooms/
  components/   Screens and widgets for this feature
  actions.ts    Server Actions (thin: validate, authorise, call server code)
  server/       Server-only logic and database queries
  schemas.ts    Zod schemas for the feature's inputs
  types.ts
```

Business logic goes in plain functions that do not import React, so it can be tested without a browser and reused by Server Actions, Route Handlers and, later, a mobile client.

### 3.4 Rendering model

- **Server Components by default.** Add `"use client"` only for interactivity (state, effects, browser APIs). Since Phase 2 most page bodies are client components, because the demo interface is interactive; the route files (`page.tsx`) stay server components and pass nothing secret.
- **Cache Components are enabled** (`cacheComponents: true`, `partialPrefetching: true`, which are the defaults of the current Next.js starter). Data is dynamic by default and caching is opted into with `"use cache"`. Pages that read cookies or other request data must put that part inside a `<Suspense>` boundary. This matters from Phase 4, when pages become user-specific. Route segment options such as `export const dynamic`, `revalidate` and `runtime` are not used with this mode.
- **Error handling:** `error.tsx` (route errors, using this version's `retry` function), `global-error.tsx` (errors in the root layout), `not-found.tsx` and `loading.tsx`. **(built)**
- **Viewport and metadata** are set in the root layout. The site is marked `noindex` until launch. **(built)**

### 3.5 Styling and design tokens **(built)**

Tokens (colours, radii, shadow, fonts) are CSS variables, which Tailwind turns into classes (`bg-surface`, `text-ink-muted`, `rounded-card`). Phase 2 replaced the provisional dark-only tokens with two real themes:

- `:root` is **Arctic Night** (dark); `[data-theme="light"]` is **Arctic Pearl**. Both define the same semantic names (`--canvas`, `--surface`, `--ink`, `--ink-muted`, `--line`, `--accent`, `--glass-*`, `--btn-*`), so components never mention a theme; switching theme only swaps variable values. The exact brief colours are kept as `--sn-*` variables, and the text roles that would fail WCAG AA use a slightly adjusted value, documented in `DEVELOPMENT_PROGRESS.md` (Phase 2, "Deviations").
- The choice (dark, light or system) is stored in `localStorage` under `sonora-theme`. A tiny script in `<head>` (`themeInitScript`, unit tested) sets `data-theme` before first paint, so there is no flash. `ThemeProvider` keeps it in step afterwards.
- Fonts: Instrument Serif (headlines, class `font-display`) and Manrope (body), both through `next/font`.
- **`cn()` does not resolve conflicting Tailwind classes** (it only joins strings). Do not combine a component's built-in `inline-flex`/`flex` with `hidden`; use `max-sm:hidden` and similar variants to hide something on small screens.

### 3.6 Demo content, state and 3D **(built in Phase 2)**

- **Demo data** lives in `src/lib/mock-data/` as typed modules (users, friends, artists, tracks, playlists, rooms, participants, messages, notifications). It is fictional, uses no photographs and no web addresses, and is checked by `tests/unit/mock-data.test.ts`. Phase 3 and later replace these modules with database queries behind the same types (`src/types/content.ts`).
- **Browser-only state** (nothing leaves the device): theme (`sonora-theme`), settings (`sonora-demo-settings`), edited profile (`sonora-demo-profile`) and the room made with Create Room (`sonora-demo-room`). A shared `useLocalStorage` hook reads these safely (server render and first client render agree, so there is no hydration mismatch).
- **Demo player:** a pure reducer (`src/lib/player/player-state.ts`, unit tested) driven by a once-a-second timer inside `PlayerProvider`. It makes no sound.
- **Generated artwork:** covers, avatars and waveforms are drawn from a seeded random number generator (`src/lib/art/cover.ts`), so each item looks the same every time and no image files are needed.
- **3D scenes** (`src/components/three/`): procedural headphones, reflective platform and chrome ribbons, built from Three.js shapes and Drei helpers. They are loaded with `next/dynamic` (browser only, separate code chunk) after a static poster is already on screen. The poster stays if the device has no WebGL, asks to save data, or the scene throws (an error boundary catches it). With "reduce motion" the scene draws one frame and stops. Phones get a lighter scene (no reflective platform). Scenes pause when off screen.

## 4. Backend architecture

SONORA has no separate backend server. The backend is Next.js server code plus Supabase.

| Mechanism | Use it for | Why |
| --- | --- | --- |
| **Server Actions** | Form-style mutations from SONORA's own web UI (update profile, send friend request) | Least code, works with progressive enhancement. |
| **Route Handlers** (`app/api/...`) | Anything with an HTTP contract: LiveKit token, upload intents, webhooks, health check, and anything a future mobile app calls | Server Actions are not a public API. |
| **Database rules (RLS) and SQL functions** | Who may read or write what; multi-step changes that must be atomic (accept a friend request, join a room) | The single place authorization is enforced. |

Rules:

- A Server Action and a Route Handler for the same operation call **the same server function** and the same Zod schema. No logic is written twice.
- Every entry point does the same four steps: **authenticate → validate → authorise → act**, then returns an `ActionResult` (`src/types/result.ts`). Errors map to HTTP statuses through `httpStatusFor()`. **(built)**
- Product HTTP routes are versioned: `/api/v1/...`. Operational routes such as `/api/health` are not. **(health built)**
- Session refresh uses Next.js `proxy.ts` (`src/proxy.ts`). This Next.js version renamed `middleware` to `proxy`. **(built in Phase 3)**

## 5. Supabase integration (Phase 3 onwards)

### 5.1 What is used

| Supabase service | Used for |
| --- | --- |
| PostgreSQL | All persistent data (see `DATABASE_SCHEMA.md`). |
| Auth | Accounts and sessions. Cookie-based sessions for the web app. |
| Realtime | Live chat, room events and playback state (see section 7). |
| Storage | Avatars and message attachments (section 10). |
| Row Level Security | Authorization on every table. |

### 5.2 Three kinds of client

| Client | Runs | Key | RLS applies? | Use | State |
| --- | --- | --- | --- | --- | --- |
| Browser client | In the browser | Publishable key | Yes | Realtime subscriptions, reads the user is allowed to make. | **Deliberately not created in Phase 3.** All account work goes through the server, so no token ever lives in browser storage. It will be added with Realtime (Phase 7). |
| Server client | Server, per request | Publishable key + the user's session cookie | **Yes** | Default for Server Actions and Route Handlers. | **Built:** `src/lib/supabase/server.ts` (`createSupabaseServerClient`), plus the proxy variant in `src/lib/supabase/proxy.ts`. |
| Admin client | Server only | Secret key | **No (bypasses RLS)** | Rare, audited jobs only (account cleanup, webhooks). | **Not built**; `SUPABASE_SECRET_KEY` is not needed yet. |

The default is always the server client. Reaching for the admin client needs a written reason in the code.

**How a request is authenticated (Phase 3).** (1) `src/proxy.ts` runs first on every page request: it refreshes the session, verifies the token's signature with `getClaims()`, and redirects signed-out visitors away from protected pages (and signed-in visitors away from `/login` and `/signup`). (2) The signed-in layout (`requireViewer`) and every Server Action / Route Handler then ask Supabase's server who the user is (`getUser()`, cached for the request) and load the profile. A request that passes only the first check is never enough to change data. (3) Row Level Security is the third and final check inside the database.

**Cookies.** The server client writes the session cookies through one policy function (`src/lib/auth/cookie-policy.ts`): HTTP-only, SameSite=Lax, Secure when on https; "remember me" off adds a marker cookie that removes the lifetime so the browser drops the session on close.

**Email links.** `/auth/confirm` (token hash, any device) and `/auth/callback` (PKCE, same browser). Redirect addresses are limited by the Supabase "Redirect URLs" list. See `docs/SUPABASE_SETUP.md`.

### 5.3 Key naming (a change from the original brief)

Supabase now issues **publishable** keys (`sb_publishable_...`) and **secret** keys (`sb_secret_...`) and is retiring the older `anon` and `service_role` keys (its documentation currently says early 2027). SONORA uses the new names:

| Original brief | Used in SONORA | Visible to browser? |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Yes, access is limited by RLS |
| `SUPABASE_SERVICE_ROLE_KEY` | `SUPABASE_SECRET_KEY` | **Never** |

`NEXT_PUBLIC_SUPABASE_URL` is unchanged. The publishable-key variable name matches the one used in Supabase's current Next.js quickstart. Supabase does not mandate a name for the secret key; `SUPABASE_SECRET_KEY` is SONORA's choice. These facts came from web search summaries of Supabase's documentation; the documentation pages themselves could not be opened from this environment, so re-check the names against the live docs when Phase 3 starts.

### 5.4 Environment handling **(built)**

- `src/config/env.schema.ts`: the rules (Zod), free of side effects, unit tested.
- `src/config/env.public.ts`: reads the `NEXT_PUBLIC_*` values.
- `src/config/env.server.ts`: reads secrets. Starts with `import "server-only"`.
- Every variable is optional, so the app starts and builds with no credentials. A feature that needs a value calls `requireEnv()`, which throws a `MissingEnvError` naming the missing variables (never their values).
- A malformed value (for example a URL that is not a URL) fails immediately with an `InvalidEnvError`.
- A unit test checks `.env.example`: all values are blank, every variable the code reads is listed, and no secret is marked `NEXT_PUBLIC_`.

## 6. LiveKit integration (Phase 8)

LiveKit carries **voice and screen-share media only** (WebRTC). It does not carry chat, playback state or music.

### 6.1 Naming **(built)**

- LiveKit room name: `sonora-room-<room uuid>` (`livekitRoomName()`).
- Participant identity: the user's UUID, nothing else (`participantIdentity()`). No email, username or display name is sent to LiveKit. Names are looked up from SONORA's own database by id.

### 6.2 Connection flow (planned)

```
Browser                        SONORA server                   Supabase        LiveKit
   │  POST /api/v1/livekit/token {roomId}                          │              │
   │ ─────────────────────────────▶ authenticate (session cookie)  │              │
   │                                 validate body (strict)        │              │
   │                                 is user an active member? ───▶│ RLS query    │
   │                                 role + room policy → grant    │              │
   │                                 sign token with API secret    │              │
   │ ◀───────── { token, serverUrl, expiresAt } ──────────────────│              │
   │  connect(serverUrl, token) ────────────────────────────────────────────────▶│
   │ ◀────────────────────── audio / screen tracks (WebRTC) ─────────────────────│
```

- The **browser never sees the API key or secret**, and never decides its own role. The request body accepts only `roomId`; extra fields such as `role` are rejected (`livekitTokenRequestSchema` is a strict object). **(built)**
- The server picks the grant from the user's role and the room's settings (`resolveMediaPermissions()` then `buildLiveKitGrant()`). **(built)**
- `LIVEKIT_URL` is kept server-side and returned together with the token.

### 6.3 Permissions model **(built)**

| Role | Listen | Speak | Share screen |
| --- | --- | --- | --- |
| Host | Yes | Yes | Yes |
| Co-host | Yes | Yes (unless restricted by host) | Yes (unless restricted by host) |
| Member | Yes | Yes (unless muted) | Only if the room allows it, and not if blocked |

Rules covered by unit tests:

- One token covers one room.
- Publishing is limited to an **explicit list of sources** (`microphone`, `screen_share`, `screen_share_audio`). LiveKit's documentation says the list defaults to all sources, and a developer report suggests an empty list is also treated as "everything allowed". Neither was confirmed against the SDK, so the code never produces an empty list while publishing is on (this is unit tested).
- The camera source is never granted in version 1.
- Tokens never carry admin rights. Moderation (mute someone, remove someone) is done by SONORA's server calling LiveKit with the API key after checking the host's role.
- Data messages are off: chat and playback state go through Supabase.
- Tokens are short-lived (15 minutes proposed).

Exact grant field names follow LiveKit's documented format. They were confirmed from web search summaries only and must be re-checked against the installed SDK in Phase 8.

### 6.4 Participant identity, devices and recovery (planned)

- **Identity:** one identity per user. How LiveKit handles the same identity connecting twice (for example two tabs) must be tested in Phase 8 and the behaviour documented.
- **Audio devices:** the browser lists inputs and outputs after microphone permission is granted. The chosen device id is stored in the browser (local storage), not the database, because device ids differ per browser.
- **Connection recovery:** the client shows connection state, retries with back-off, and fetches a **new token** if a full reconnect is needed. When a user is removed from a room, the server also removes them from LiveKit so an old token cannot rejoin.
- **Permission changes:** when a host mutes someone, the server updates the participant's permissions in LiveKit immediately and records it in `room_members`.

## 7. Real-time communication architecture

Three channels, each used for what it is good at:

| Channel | Carries | Not used for |
| --- | --- | --- |
| **LiveKit (WebRTC)** | Voice audio, screen-share video and audio | Chat, playback state, music |
| **Supabase Realtime** | New messages, reactions, member joins and leaves, playback state changes, presence | Media |
| **PostgreSQL** | The source of truth for everything above | |

Principles:

- **Write to the database, then broadcast.** A chat message is inserted (RLS checks the sender), and members receive it because they are subscribed with RLS applied. No one can receive messages for a room they are not in.
- **Presence** (who is online or in the voice channel) uses Supabase Realtime presence and is shown only according to the user's privacy settings.
- **Reconnect** logic re-fetches anything missed since the last known message id or playback revision, so a dropped connection never leaves a room out of date.

## 8. Music architecture

This is a critical requirement. In Phase 1 only the foundation exists: types, a provider contract, a rights check and the sync model. **No provider is connected and SONORA cannot play any music.**

### 8.1 What SONORA will and will not do

| SONORA will | SONORA will not |
| --- | --- |
| Play tracks only through a licensed provider's own player or licensed stream. | Scrape Spotify, YouTube or any other service. |
| Check rights for every listener before playback, and say no when unsure. | Download copyrighted tracks without authorization. |
| Keep each listener's playback position in step using small state messages. | Rebroadcast audio, or route music through SONORA's servers or through LiveKit. |
| Treat the provider's terms as the authority on what is allowed. | Assume a listener's own music subscription gives SONORA broadcasting rights. |
| | Use arbitrary internet audio URLs as a production catalogue. |

### 8.2 Provider-independent layer **(built: `src/lib/music`)**

| File | Contents |
| --- | --- |
| `types.ts` | `TrackRef`, `TrackMetadata`, `TrackAvailability`, `LicensingTerms`, `ListenerContext`, `PlaybackDelivery`, `PlaybackSession`, `PlaybackDecision` |
| `provider.ts` | `MusicCatalogProvider`: `searchTracks`, `getTrack`, `getAvailability`, `createPlaybackSession` |
| `rights.ts` | `evaluatePlaybackRights()`: the default-deny check |
| `sync.ts` | `SyncedPlaybackState`, `applyPlaybackCommand()`, `computePositionMs()`, `planDriftCorrection()` |
| `registry.ts` | Registry of provider adapters. **Empty on purpose.** |

To add a provider later, write one adapter that implements `MusicCatalogProvider` and register it. The player, rooms and sync code do not change.

### 8.3 Licensing restrictions and permissions

A provider reports, per track, what its agreement allows (`LicensingTerms`):

- **interactive streaming**: a listener chooses what plays
- **group listening**: several listeners hear the same track together
- **commercial use**: SONORA as a (possibly monetised) service
- **territories**: where it may play (worldwide, allow-list, deny-list or unknown)
- **validity window**: start and end dates

`evaluatePlaybackRights()` returns `allowed` **only if every applicable right is explicitly `granted`**. `unknown` is treated as "no". It returns every reason it refused, and it also checks the listener's country (unknown country means no) and the provider's own account requirement. Run it for each listener in a group; a track plays for a listener only if their result is allowed.

> **Before launch:** commercial rights, territorial rights, interactive-streaming rights and multi-listener (group) rights must be **verified with the chosen provider in writing**. Nothing in this repository selects or assumes a licensing agreement. If a provider does not offer group listening for a service like SONORA, music cannot ship with it.

### 8.4 Delivery models

| Model | How audio reaches a listener | Typical condition |
| --- | --- | --- |
| `provider-sdk` | The provider's own player runs in the listener's browser | Often needs each listener's own account with the provider |
| `licensed-stream` | The provider issues a short-lived, licensed stream address | Needs an explicit licence for this use |

In both models audio goes **from the provider to each listener's device**. SONORA only carries small state messages.

> **As built for Spotify and YouTube rooms (2026-12-13):** each room has one source, fixed at creation (`src/lib/music/sources/`). Only SONORA Music and YouTube rooms have a shared playback state, and the YouTube state steers a member's own visible player only if they opt in. Spotify rooms share only the queue. The server clock is `GET /api/v1/playback/clock`. Details, limits and test status: [MUSIC_SOURCES.md](MUSIC_SOURCES.md).

### 8.5 Synchronized playback

One shared state per room (`SyncedPlaybackState`):

```
revision          goes up by 1 on every change; receivers ignore older ones
track             what is loaded (or nothing)
status            playing | paused
positionMs        position at the moment of anchorServerTimeMs
anchorServerTimeMs  server clock when positionMs was true
updatedBy         user who made the change
```

- **Where should the track be right now?** `positionMs + (serverNow − anchorServerTime)` while playing, `positionMs` while paused. Everyone computes this themselves, so no per-second messages are needed.
- **Commands** (`load`, `play`, `pause`, `seek`) go to the server, which applies `applyPlaybackCommand()` and stores the new state only if the revision it started from is still current (optimistic concurrency, so two simultaneous commands cannot both win). The new state is broadcast through Realtime.
- **Who may send commands:** host and co-host always; members only if the room allows it. Decided before the command is applied.
- **Late joiners** read the current state and seek to the computed position.
- **Clock offset:** a client estimates the difference between its clock and the server's with a few request round trips to a time endpoint, keeping the sample with the shortest round trip. (Planned: `GET /api/v1/playback/clock`.)
- **Drift correction:** each device compares where it is with where it should be. Within 150 ms it does nothing, between 150 ms and 1 s it nudges (if the player supports speed changes), beyond 1 s it seeks. These numbers are starting values to tune against a real provider's latency.

### 8.6 Test material

Only licensed test assets are to be used while building and testing Phase 10. None are included in the repository.

## 9. Screen-sharing architecture (Phase 9)

- Sharing starts only when the **user clicks Share** and picks a window or screen in the **browser's own picker**. SONORA cannot start a share remotely.
- The token grant for a participant includes `screen_share` and `screen_share_audio` only if their role and the room's setting allow it.
- Everyone in the room sees a clear "X is sharing" indicator, and the sharer sees a persistent "You are sharing" bar with a one-click stop.
- A host or co-host can stop someone's share (server-side call to LiveKit) and can block a member from sharing.
- Recording is **off**. SONORA does not record rooms in version 1.
- The page's `Permissions-Policy` header already allows `display-capture` and `microphone` for SONORA's own origin only. **(built)**
- Browsers require HTTPS (or localhost) for screen capture.
- Details of consent and privacy are in `SECURITY_PLAN.md`.

## 10. Storage architecture (Phase 7 and 4)

| Bucket | Content | Access |
| --- | --- | --- |
| `avatars` | Profile pictures | Public read of a processed, size-limited image; write only to your own folder |
| `attachments` | Images, GIFs and files sent in chat | **Private**; read through short-lived signed URLs, and only for members of the room |

- Object path: `<bucket>/<owner uuid>/<random uuid>.<ext>`. File names chosen by users are kept in the database only, never used as paths.
- Uploads go **directly from the browser to Storage** with a signed upload URL issued after the server checks the type and size, then the client confirms completion and the server verifies the object (`POST /api/v1/uploads` then `.../complete`).
- Limits, allowed types and scanning are in `SECURITY_PLAN.md`.
- Deleting a message or account deletes its objects (a periodic cleanup job removes orphans).

## 11. Deployment architecture

```
Browser ──HTTPS──▶ Vercel (Next.js, Node.js runtime) ──▶ Supabase (Postgres, Auth, Realtime, Storage)
   │                                  │
   │                                  └─ signs LiveKit tokens (server only)
   ├────────WebRTC / WebSocket────────▶ LiveKit Cloud (or self-hosted)
   └────────wss──────────────────────▶ Supabase Realtime
```

- **Environments:** local, Vercel preview (per branch) and production. Each has its **own** Supabase project and its own LiveKit keys. Preview deployments never use production secrets.
- **Variables:** set per environment in Vercel; secrets marked as sensitive. Names are listed in `.env.example`.
- **Database changes** are SQL migration files in `supabase/migrations/`, reviewed in Git and applied with the Supabase CLI.
- **Node.js runtime** is required (Cache Components do not support the Edge runtime).
- **Health check:** `GET /api/health`. **(built)**
- **Domain and HTTPS:** HTTPS is provided by Vercel; the domain is your choice (not decided).

## 12. Data flows

**Send a chat message** (Phase 7)

```
Browser → Server Action (authenticate, validate with Zod, rate limit)
        → Postgres insert (RLS: sender is an active member)
        → Realtime → other members' browsers (RLS applied again)
```

**Join a private room with an invite link** (Phase 6)

```
Browser → /invite/<token> → server hashes the token, finds the invitation
        → checks expiry, uses, revoked, capacity, bans
        → SQL function adds the member atomically → redirect to the room
```

**Play a track for the room** (Phase 10)

```
Host clicks play → command (expectedRevision) → server checks role
   → applyPlaybackCommand → store if revision still current → Realtime broadcast
Each listener: compute position from state + clock offset → own player plays the licensed audio
```

## 13. Testing strategy

| Level | Tool | Status |
| --- | --- | --- |
| Unit (pure logic: environment rules, validation, rights, sync, LiveKit grants, registry) | Vitest | **Built** (see `DEVELOPMENT_PROGRESS.md` for the latest result) |
| Static checks | ESLint, `tsc --noEmit` | **Built** |
| Database rules | SQL tests against a local Supabase | Phase 3 |
| End-to-end | A browser test tool (to be chosen) | Phase 12 at the latest |

## 14. Decision log

| Decision | Reason |
| --- | --- |
| `cacheComponents` and `partialPrefetching` on | They are the current starter defaults and both become standard in the next major Next.js version. Better to build on them than migrate later. |
| `motion` package instead of `framer-motion` | `motion` is the current name of Framer Motion (same library, imported from `motion/react`). `framer-motion` is still published, but new projects are pointed at `motion`. |
| Supabase SDKs installed in Phase 3 (`@supabase/ssr`, `@supabase/supabase-js`); LiveKit SDKs **not installed yet** | Phase 3 is the first phase that uses Supabase. LiveKit arrives in Phase 8. |
| Supabase publishable/secret key names | Legacy keys are being retired. See 5.3. |
| `cn()` helper without `tailwind-merge` | Not needed yet; one place to change if it becomes needed. |
| No Prettier | Not required for the foundation; can be added later without code changes beyond formatting. |
| Site is `noindex` | Not launched. Remove at launch. |
| Security headers without a Content-Security-Policy | A correct CSP needs the Supabase, LiveKit and provider origins, which are not known yet. Planned in Phase 12 at the latest. |
| Empty folders left untracked | Avoids placeholder files that pretend to be features. |
| Light-theme text colours darker than the brief | The brief's secondary and muted text colours fail WCAG AA on Arctic Pearl. Backgrounds, accents and highlights are exactly as briefed (Phase 2). |
| 3D built from code, no model files | No licence or hosting questions, tiny download, and the poster fallback is easy to keep in step (Phase 2). |
| Demo data in typed modules, not JSON or a fake API | Phase 3 can swap the modules for queries without touching components (Phase 2). |
| Unknown rooms are a "soft" 404 (status 200) | With Cache Components the page streams inside a loading boundary. Checking outside it caused a development validation error, so it was kept. Revisit when rooms come from the database (Phase 6). |
| ESLint 9 | The version npm resolved with `eslint-config-next` 16.5.1. |
| Node 22.12 or newer | Required by Vitest 5. The installed Next.js needs 20.9 or newer. |
| No Supabase client in the browser; all auth through Server Actions | Keeps tokens out of local storage and out of page scripts; fewer places to get session handling wrong (Phase 3). |
| `getClaims()` in the proxy, `getUser()` for decisions that change data | `getClaims()` verifies the signature without a network call on every request; `getUser()` asks Supabase's server and notices revoked sessions (Phase 3). |
| `await io()` right after reading cookies in `createSupabaseServerClient` | Supabase's library reads the clock while checking a session; Next.js (Cache Components, instant-navigation checks) flags clock reads that could be prerendered. Without it every signed-in page logged an error in development (Phase 3). |
| Avatar upload through a Route Handler rather than a signed URL | Small files; the server must read the real bytes before storing. Revisit for large chat attachments (Phase 3). |
| Embedded Postgres (PGlite) for database tests | Docker and the Supabase CLI are not installed here. The real migration file runs against it with a small stand-in for Supabase's `auth` and `storage` parts. It is a simulation, not a replacement for a live check (Phase 3). |
| Delivery "Phase 3" combines plan phases 3 and 4 | The Phase 3 brief asked for real authentication and profiles together. The database for profiles was built with it; the remaining tables stay with their feature phases. |

## 15. Known limitations at the end of Phase 3

- **Accounts and profiles are real; everything else is not.** Rooms, friends, chat, voice, screen sharing, music, library and discover still run on demo content, labelled as demo (Phases 2 to 3).
- Live-tested with one real account: sign-up, profile creation by the trigger, sign-in, profile edit, picture upload and removal, protected-route redirects, sign-out. **Not** live-tested: the confirmation link end to end, password reset by email, password change, remember me, and rules between two real accounts (see `DEVELOPMENT_PROGRESS.md`).
- Supabase's built-in email service is limited to 2 emails an hour and to your organisation's members; a custom SMTP provider is needed for real users.
- Tested in one browser engine (Chromium, in-app); Safari, Firefox, real phones and a screen reader are still to be tested (Phase 12 at the latest).
- LiveKit grant field names and Supabase key naming were checked through web-search summaries only (the documentation sites could not be fetched). Re-verify when those phases begin.
- Behaviour of drift thresholds, token lifetime and rate limits is proposed, not measured.
