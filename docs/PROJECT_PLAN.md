# SONORA: Project Plan

> **Status:** Phase 1 (foundation) is built. Everything below Phase 1 is a plan, not a promise: phases, order and scope are proposals until each phase is approved. Nothing described as "planned" exists yet.

## 1. Product vision

SONORA is a premium real-time social platform where friends meet in shared **listening rooms**. People in a room hear the same licensed music at the same moment, talk by voice, share screens, chat and trade memes, and keep playlists together.

**Tagline:** Listen together. Stay connected.

The first release is a responsive web application. It is designed so that dedicated iOS and Android apps can reuse the same backend later.

## 2. Target users

| Group | What they want |
| --- | --- |
| Friends who are apart | A place to hang out and share music in real time, like being in the same room. |
| Small communities and study or work groups | A private room with background music, voice and screen sharing. |
| Music fans | Public rooms to discover people and playlists. |

The minimum age for users is an open decision (see section 9). It affects privacy rules and must be settled before real users are invited.

## 3. Core product features

Eventually, users can:

- Create **public** and **private** listening rooms.
- **Invite friends** through shareable links.
- Listen to **properly licensed** music together with **synchronized playback**.
- Talk through **high-quality voice chat**.
- **Share their screen** with the room.
- Send **real-time messages**, and share memes, GIFs, images and files.
- Build **collaborative playlists**.
- **React** to music and messages.
- Manage **friends, profiles and notifications**.

## 4. Initial release scope (version 1)

**In scope**

- Responsive web app (desktop and mobile browsers).
- Accounts, profiles, friends.
- Public and private rooms, invite links, host and co-host roles.
- Voice chat and screen sharing (LiveKit).
- Room chat with reactions and image, GIF and file sharing.
- Synchronized licensed music playback, **only once a provider and licence are in place**.
- Collaborative playlists, notifications, user preferences.

**Out of scope for version 1**

- Native iOS and Android apps.
- Video calls with cameras. (The permission model does not allow the camera source.)
- Recording rooms.
- Uploading your own music for others to hear.
- Direct messages outside rooms.
- Payments and subscriptions.

If no music provider can be licensed in time, version 1 can still launch as a voice, chat and screen-sharing room product with music as "coming soon". Music is the only phase that depends on an outside agreement.

## 5. Development phases

There are 12 phases. Each ends with testing, a written report and **your approval before the next phase starts**.

| # | Phase | Main deliverables |
| --- | --- | --- |
| 1 | **Foundation, initialization and architecture** | Next.js project, strict TypeScript, Tailwind tokens, environment handling, error and loading pages, six design documents, music and LiveKit foundations (rules and types only), unit tests, Git. |
| 2 | **Design system, website and app shell** | Visual identity, marketing website, dashboard and listening-room interface. Uses clearly labelled demo data. No backend. |
| 3 | **Database, migrations and access rules** | Supabase project, tables from `DATABASE_SCHEMA.md`, Row Level Security, database tests. |
| 4 | **Authentication and profiles** | Sign up, sign in, sessions, profile pages, avatars. |
| 5 | **Friends** | Friend requests, friend list, privacy settings, blocking. |
| 6 | **Rooms and invitations** | Create and join rooms, public and private, roles, invite links, member management. |
| 7 | **Chat and sharing** | Real-time messages, reactions, image, GIF and file uploads, moderation tools. |
| 8 | **Voice chat** | LiveKit tokens, voice in rooms, device selection, reconnection, mute controls. |
| 9 | **Screen sharing** | Screen-share permissions, consent and indicators, host controls. |
| 10 | **Licensed music and synchronized playback** | Provider adapter, playback rights checks, synchronized player, host and co-host controls. **Needs a signed licence.** |
| 11 | **Playlists, notifications and preferences** | Collaborative playlists, notification centre, user preferences. |
| 12 | **Hardening and launch** | Security review, rate limiting, accessibility audit, performance, monitoring, end-to-end tests, deployment, launch checklist. |

### Phase dependencies

| Phase | Needs | Why |
| --- | --- | --- |
| 2 | 1 | Uses the foundation and design tokens. Can run alongside 3 if wanted. |
| 3 | 1 | Implements the proposed schema. |
| 4 | 3 | Profiles live in the database. |
| 5 | 4 | Friends are users. |
| 6 | 4, 5 | Rooms belong to users; invitations go to friends. |
| 7 | 6 | Chat happens inside rooms. |
| 8 | 6 | Voice happens inside rooms. Needs a LiveKit account. |
| 9 | 8 | Screen sharing uses the same connection as voice. |
| 10 | 3, 6, 7 and a **music licence** | Playback state is stored per room and synced in real time. |
| 11 | 5, 6, 10 | Notifications come from friends and rooms; playlists hold tracks. |
| 12 | All | Final review of everything. |

```
1 ─┬─ 2
   └─ 3 ─ 4 ─ 5 ─┬─ 6 ─┬─ 7
                 │     ├─ 8 ─ 9
                 │     └─ 10 ──┐
                 └───────────── 11 ─ 12
```

Phase 10 is the only phase blocked by something outside the code. All other phases can proceed without it.

## 6. Things only you can provide

| Item | Needed for |
| --- | --- |
| A Supabase project (free tier is enough to start) | Phase 3 |
| A LiveKit Cloud project (or a self-hosted server) | Phase 8 |
| A Vercel account, and a domain if you want one | Deployment, from Phase 2 onwards for previews |
| A licensed music provider and a signed agreement | Phase 10 |
| A decision on the minimum age and the privacy policy wording | Phase 12 (earlier if real users are invited) |

## 7. Future mobile expansion

- **Version 1 is mobile-friendly web.** The interface is built responsive from Phase 2.
- **Native apps later.** Supabase and LiveKit both provide mobile SDKs, so a native or cross-platform app can use the same database, the same access rules and the same LiveKit setup.
- **What we do now to make that easy:**
  - Authorization lives in the database (Row Level Security), not in web-only code.
  - Product endpoints are planned as versioned HTTP routes (`/api/v1/...`) with a documented contract, so a mobile app can call them with a bearer token.
  - Validation (Zod), rights checks and the synchronization model are plain TypeScript with no web dependencies.
- **Not decided:** the mobile technology (for example a cross-platform framework or fully native) and whether music playback on phones is allowed by the chosen provider's terms.

## 8. Long-term roadmap (after version 1)

Ideas, in no particular order. None are committed.

- Native iOS and Android apps.
- Scheduled and recurring rooms; "now playing" on profiles.
- Moderation tooling and community roles.
- Room themes and richer reactions.
- Listening history and recaps.
- Optional recording or clips (only with explicit consent design and licensing review).
- Accessibility extras such as live captions.
- Integrations (calendar events, share cards for social sites).

## 9. Open decisions

| Decision | Needed by |
| --- | --- |
| Music provider and licence terms (commercial use, territories, interactive streaming, multi-listener rights) | Phase 10 |
| Minimum user age and privacy policy | Before real users |
| Rate-limit service (see `SECURITY_PLAN.md`) | Phase 12, ideally earlier |
| GIF source (a third-party GIF search service or none) | Phase 7 |
| Whether profiles are searchable by everyone or by exact username only | Phase 4 |
| Mobile technology | After version 1 |

## 10. Rules for every phase

1. Inspect the existing project first; do not recreate finished work.
2. Build one phase at a time and stop for approval.
3. Test before reporting. Say what was and was not tested.
4. Never present unfinished features as working. Anything unbuilt says "coming soon"; demo data is labelled as demo.
5. Update `DEVELOPMENT_PROGRESS.md` at the end of every phase.
6. Never put secrets in code, in Git, or in the browser.
