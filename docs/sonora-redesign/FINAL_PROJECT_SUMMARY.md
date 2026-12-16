# SONORA: final project summary

Written 2026-12-17, at the end of the nine-stage redesign. It describes the product as it is in the code today, says plainly what has and has not been tried for real, and points to the document that holds the detail for each part.

## 1. What SONORA is

SONORA is a place to listen to music together. You open a **listening room**, invite friends, and queue songs from **YouTube** or **Spotify**. In the room you can talk by voice, share your screen and chat. Around the rooms there is a small social network: friends, profiles, private messages, a feed, a personal library and a search that looks in both music services at once.

The redesign gave it a face of its own, **the Social Sound Universe**: the home page is a real-time 3D world in which every room is a small world of its own, and the same world runs through the room page, the Discover, Friends and Library pages and the footer.

SONORA does not host, sell or stream music. Every track plays through the listener's own YouTube or Spotify player.

## 2. The product's architecture, in one picture

```
Browser                         Vercel (Next.js 16)                 Supabase
-------                         -------------------                 --------
pages and 3D scenes   <---->    server components, server    <----> Postgres with row-level security
YouTube / Spotify players       actions, /api/v1 routes             Auth (email and password)
WebRTC voice and screen <-----  (no secret database key)      <---> Realtime (private channels)
        |                                                           Storage (avatars, covers, chat files)
        +---- peer to peer, between the listeners themselves
```

- **The browser never talks to the database directly.** Every read and write goes through SONORA's own server code, which acts as the signed-in person. Sign-in cookies cannot be read by page scripts.
- **The database decides who may see what.** Row-level security is on for all 45 tables; private rooms, messages and playlists are protected there, not only in the pages.
- **There is no all-powerful key anywhere.** SONORA never uses Supabase's service-role key; the production build stops if one is present.
- **Voice and screen sharing go directly between listeners** (WebRTC), with Supabase Realtime only carrying the hand-shake.

## 3. The nine stages of the redesign

| Stage | What it delivered | State |
| --- | --- | --- |
| 1 | The identity: design tokens, materials and lighting, the 3D and camera architecture, on paper | approved |
| 2 | The 3D universe on the home page: the music core, three rooms, figures, covers, light | live |
| 3 | Mouse interaction: pointing, room previews, turning rooms, the custom cursor | live |
| 4 | Real rooms in the universe: public rooms from the database, preview, Join and Create | on GitHub (branch), not merged |
| 5 | The room's own 3D environment as the header of the real room page | on GitHub (branch), not merged |
| 6 | Discover, Friends and Library as three places, each a 3D band on its real page | on GitHub (branch), not merged |
| 7 | The camera journey: the home page's hero as one scroll-driven flight through seven stations | approved; on GitHub (branch), not merged |
| 8 | The final scene: the footer as the sound sculpture with its power control | approved; on GitHub (branch), not merged |
| 9 | The final audit: fixes, 3D optimization, security review, deployment guide | this stage; see [STAGE_9_REPORT.md](STAGE_9_REPORT.md) |

Each stage has its own report in this folder. The live site today shows Stages 1 to 3; the rest waits for your decision to merge ([PRODUCTION_DEPLOYMENT_GUIDE.md](PRODUCTION_DEPLOYMENT_GUIDE.md)).

## 4. Main features

| Area | What exists |
| --- | --- |
| Accounts | sign-up with email confirmation, sign-in, sign-out, forgotten and changed passwords, profiles with avatar and privacy settings |
| Rooms | public and private rooms, invitation links and codes, members and roles (host, co-host), a shared queue, room settings, closing and deleting |
| Music | search across YouTube and Spotify, a personal player and queue, liked songs, recently played, playlists, saved albums, followed artists, artist and album pages |
| Listening together | in a YouTube room everyone follows the host's playback; in a Spotify room each listener plays on their own account (see section 9) |
| Talking | voice chat and screen sharing in a room; room chat and private messages with replies, reactions, emoji, stickers, GIFs and files |
| Social | friends and requests, follows, blocks, people suggestions, a feed, listening insights, achievements, notifications |
| Trust | privacy, terms, guidelines, cookies and copyright pages (drafts), reporting, "download my data" and account deletion (these three need migration 21) |
| The universe | the 3D home page and journey, room previews, the room header, the three place bands, the final scene |

## 5. Frontend technology

- **Next.js 16** (App Router, React Server Components, partial prerendering) with **React 19** and **TypeScript** in strict mode.
- **Tailwind CSS 4** with the design tokens and two themes (Arctic Night, Arctic Pearl) in `src/app/globals.css`. The universe itself is always dark.
- **`motion`** for interface animation, **`zod`** for validating every input, **`lucide-react`** for icons.
- Code is organised by feature (`src/features/*`) over shared building blocks (`src/components`, `src/lib`).
- Twelve runtime packages in all. The redesign added none.

## 6. 3D technology

- **three.js** with **React Three Fiber** and **drei**. Everything is built from simple shapes in code: there is no downloaded model and no texture file; textures are drawn in the browser.
- **One canvas component and one camera** serve every scene: the home universe, a single room (the room page's header), a place (Discover, Friends, Library) and the final scene. The camera either stands and leans to the mouse, or follows a journey read from the page's scroll position.
- **Shared materials** (brushed titanium, chrome, grooved silver, matte and gloss black, smoked glass, fabric) and one lighting rig with a small "studio" of light panels for reflections. No shadow maps.
- **Three versions by device:** full (mouse-driven computer: a real mirror floor, a restrained glow, all particles), lite (tablet, or a computer that proved too slow: no mirror, no glow, fewer particles), still (phone, data saver, no graphics chip, any 3D error: a picture taken from the real scene, with "View in 3D" where the device can draw it).
- **Nothing is only in 3D.** Every action a scene offers is also an ordinary button or link on the page.
- **It stops when you cannot see it:** off screen, in a hidden tab, and when less motion is asked for.

## 7. Backend architecture

- **Server actions** (about 70) for everything a signed-in person does, and **route handlers** under `/api/v1` for what the browser fetches. Each checks who is asking and validates what was sent; none trusts an id sent by the browser.
- **One result shape** for expected failures (not allowed, not found, bad input), so pages can explain instead of crashing. Since Stage 9 a dropped connection is handled the same way.
- **Rate limits** on searches, messages, and actions that check a password.
- **Security headers** on every response; a content security policy that currently only reports (section 11).
- **Observability:** errors and policy reports are collected by SONORA's own small endpoints with personal details removed. There is no external monitoring service.

## 8. Database and authentication

- **Supabase**: Postgres, Auth, Realtime and Storage.
- **22 migrations** in `supabase/migrations`, run by hand in order. 20 are live; 21 (account trust) and 22 (hide blocked hosts' rooms) are written and tested but not run.
- **Row-level security on all 45 tables.** Tables that need no direct access have none at all and are reached only through checked database functions (about 200 of them, each with a fixed search path and closed to anonymous callers).
- **Authentication:** email and password through Supabase Auth, sessions in cookies that scripts cannot read, redirects checked against open-redirect tricks, the same answer whether or not an email address has an account.
- **Tested how:** about 3,300 automated tests, of which the database tests run every migration and its rules in a real Postgres engine inside the test (no live database is touched).

## 9. Music provider integrations

| Provider | What SONORA does | Limits |
| --- | --- | --- |
| **YouTube** | search (server-side key), playback in YouTube's own embedded player, a shared queue; in a room the host's play, pause and position are followed by everyone | YouTube rooms are private only; nothing may cover the player; no audio data is available |
| **Spotify** | sign-in with PKCE (no secret), search, playback through Spotify's Web Playback SDK on the listener's own Premium account, a shared queue | **playback is not synchronised between listeners** (Spotify's terms forbid it); artwork is never cropped, tilted or put into 3D; in Spotify's development mode only you and listed testers can connect |
| **SONORA Music** | named in the interface as "coming soon" | not built: there is no licensed catalogue |

## 10. Deployment architecture

- **Vercel** builds and serves the site; a merge into `main` publishes it. Functions run in Washington.
- **Supabase** holds the data, in Seoul.
- **GitHub** (a public repository) runs type check, lint, unit tests, a build, browser tests and an audit on every pull request.
- **Settings** live in Vercel and are checked when the site is built: a missing address or a wrong kind of key stops the build.
- The site is **hidden from search engines** until one setting says otherwise.

How to publish, check and go back: [PRODUCTION_DEPLOYMENT_GUIDE.md](PRODUCTION_DEPLOYMENT_GUIDE.md).

## 11. Known limitations

**Not yet tried for real**

- No real phone, tablet or screen reader has been used on the redesign; every "mobile" result is browser emulation.
- Most features have never been used by two real people at once. Voice and screen sharing were confirmed with a second person on 2026-12-14; joining by link, chat delivery, queue changes, friend requests and messages between two accounts have not been.
- Sign-up, sign-in, sign-out and editing a profile were tried live with one account on 2026-12-12, before the redesign. Password reset by email, changing a password and "remember me" have never been tried live. The code of all of these is unchanged by the redesign (Stage 9 added a limit on password checks), and their automated tests pass.

**Yours to decide before an open launch**

- The legal facts (operator, country, support address, minimum age) and a review of the draft legal pages.
- Migration 21, then the account-trust switch; migration 22.
- Backups (none on the current plan), monitoring (none), your own email sender (the built-in one sends two an hour).
- The second, empty Vercel project; the final version number.

**Technical**

- The content security policy reports but does not block.
- Sign-in, sign-up and password reset have no rate limit of SONORA's own; they rely on Supabase's, which probably sees Vercel's address instead of the visitor's.
- A room's member list is not filtered by blocks or privacy settings.
- Stages 4 to 9 are not merged.
- The home page's hero and the footer are two separate 3D pictures.

## 12. Future improvement opportunities

| Idea | Why |
| --- | --- |
| A media server (SFU) for voice | peer-to-peer voice gets heavy beyond a handful of people; the code already has the seams for it |
| Turn the content security policy on | after a quiet period of reports |
| A rate limit or CAPTCHA on sign-in | closes the last open item of the security review |
| Draw on demand while "Pause motion" is on | today a paused scene is still redrawn 60 times a second |
| Merge same-material rings, halve the mirror's resolution | further 3D savings that need a careful look at the picture first |
| Real-device and two-person test sessions | the largest gap in what has been verified |
| Remove the old headphones hero code | about 250 lines nothing reaches any more |
| One continuous 3D picture behind the whole home page | would let the camera fly from the hero to the footer without a break; a large change |
| SONORA's own licensed music | the "coming soon" source |
