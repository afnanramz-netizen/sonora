# Audit of the existing app

Stage 1, 2026-12-16. Read from the code and the SQL files. **The live database was not queried and nothing was clicked through for this audit.** Code is on branch `phase-12-production-readiness` (pull request 1, not merged); the live site still runs the older Phase 11 code.

## Stack

Next.js 16.5.1 (App Router, `cacheComponents`), React 19, TypeScript, Tailwind 4, Supabase (Row Level Security, private Realtime channels), zod. Already installed for visuals: `three` 0.187, `@react-three/fiber` 9, `@react-three/drei` 10, `motion` 15. **GSAP is not installed.** How the app is built in general: [../TECHNICAL_ARCHITECTURE.md](../TECHNICAL_ARCHITECTURE.md) and [../DATABASE_SCHEMA.md](../DATABASE_SCHEMA.md) (not repeated here).

## What exists, and how well it is proven

| Area | Where | Proven |
| --- | --- | --- |
| Accounts, profiles, privacy settings | `src/features/auth`, `profiles`, `social`, `settings` | automated tests; in use |
| Rooms: create, join, invite links, invitations, roles | `src/lib/rooms`, `src/features/live-rooms` | automated tests; approved in Phase 5 |
| Listening together (YouTube, Spotify), queue | `src/features/room-session` | automated tests; **shared audio with a second person not confirmed** |
| Voice chat, screen sharing | `src/features/voice`, `screenshare` | two-person live tests |
| Chat, direct messages | `src/features/chat`, `messaging` | automated tests; **messaging not tried with a second account** |
| Friends, follows, blocks, feed, achievements, notifications | `src/features/friends`, `feed`, ... | automated tests; **not tried with two real accounts** |
| Search, library, playlists | `src/features/music-search`, `library`, `playlists` | automated tests; YouTube and Spotify tried live |
| Delete account, download data, report | `src/features/account`, `reports` | tests only; **migration 21 not run** |

## The design system today

- Theme "Arctic Glass × Liquid Chrome" in `src/app/globals.css`, dark and light.
- **Instrument Serif** and **Manrope**: already what your brief asks for.
- 3D today: chrome headphones on the home page, a liquid-metal accent on sign-in pages (`src/components/three/`), lit by hand-made light panels (nothing downloaded).
- Sensible loading rules already exist and should be extended: still picture first, 3D only on capable mouse devices, pause off screen, error boundary (`scene-frame.tsx`, `scene-policy.ts`).
- Animation: `motion/react` in 17 places. No 3D model files or textures in `public/`.

## What a 3D layer is allowed to know

This decides what a room world can honestly show.

| Fact | Someone **not** in the room (public room) | A member inside |
| --- | --- | --- |
| Name, description, category (Music, Chill, Party, Focus, Gaming), tags | yes | yes |
| Cover picture (host's upload) or generated gradient | yes | yes |
| Host and up to 3 moderators (name, picture) | yes | yes |
| Member count and capacity | yes (**members, not people online**) | yes |
| "Listening now" (a number) | yes | yes |
| Friends there (up to 3, if their settings allow) | yes | yes |
| Every member's name and picture | **no** | yes |
| Who is online | **no** | yes |
| Current track and its artwork | **no** | YouTube rooms only |

Other facts that matter:

- **Visibility is only public or private.** There is no "friends only" room, and friendship gives no extra access.
- **Signed-out visitors can read no rooms at all.** A public landing page can only show examples.
- **YouTube rooms must be private**, so public rooms are in practice Spotify rooms, and Spotify rooms have **no shared current track**: each person plays their own.
- Rooms have **no mood or colour field**. Profiles have no accent colour (the app derives a hue from the id).
- Friends have **no online status**.
- "Discover" is music search. Public rooms are listed on `/rooms` (`discover_rooms`).

## Sample (made-up) content still in the signed-in app

| Where | Labelled? |
| --- | --- |
| Home (`/dashboard`): **"Friends online"** (invented people) | **No** |
| Home: **"Recommended rooms"** (invented rooms and counts) | **No** |
| Home: "Trending music" | Yes (demo catalogue note) |
| `/rooms` lower section, `/discover/sample`, `/library/sample`, demo room pages | Yes |

The first two are a real problem: a signed-in person could believe them. `docs/RELEASE_SUMMARY.md` and `docs/DEPLOYMENT_APPROVAL.md` say the sample content is labelled; **for these two sections that is wrong.** The universe must never reuse `components/rooms/room-card.tsx` or the `RoomSummary` type, which carry invented counts.

## Existing issues found (not changed)

1. **Blocked people can still appear as room hosts.** `discover_rooms` (migration 20) does not filter by blocks, so a public room hosted by someone you blocked is listed with their name and picture. Moderators are filtered; the host is not. Fixing it needs a small new migration that you run.
2. **Inside a room, the member list ignores profile privacy and blocks.** Possibly intended (you are in the same room), but the 3D view would make it more visible. Worth a decision.
3. The two unlabelled sample sections above.

## Gaps between the brief and the app

| Brief asks | Reality | Design answer |
| --- | --- | --- |
| Current track and artwork on a room preview | Not visible before joining | Show cover, description and counts; track appears inside |
| Floating listener avatars for each room | Only host, moderators and friends are visible from outside | Show those as figures, plus anonymous lights for the listening number |
| Album artwork floating in 3D | Provider rules forbid altering it | Flat artwork on a panel; the 3D core is SONORA's own |
| Sound waves | The players give no audio data | Ambient motion, not audio-reactive |
| Realistic human avatars | No likeness exists and none may be invented | Sculpted presence figures with the person's picture or initial |
