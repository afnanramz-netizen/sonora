# Stage 5 report: the immersive listening room

2026-12-16, local branch `stage-5-listening-room` (on top of Stage 4). **Committed on that branch; not pushed, not live.** Stage 5 is **built and tested, and seen working in one real room (look only), but not marked complete**: a playing room, several people at once and a Spotify room have not been seen for real (section 12).

## 1. What was built

The real room page (`/rooms/<id>`) now opens with the room's **own 3D environment** as its header: Midnight Sessions, Electronic Pulse or Acoustic Lounge, chosen by the same rule the universe uses (section 4 of the Stage 4 report). The room's name, badges and member count stay where they were, on the left; the room stands on the right.

- **Real people.** The figures are the room's members who are **here now** (the page's existing presence), host first, then co-hosts, then by who joined first, up to the places the environment has (6, 8 or 4). Nobody is invented. While the live connection is down, members are drawn without any "here now" claim.
- **Real playback.** In a YouTube room the wave rings, light bars and rings move **only while the room's shared playback says playing**; paused or disconnected, they lie still, and a small label says "Music playing" or "Music paused". In a Spotify room nothing is tied to playback and no label is shown: each listener plays on their own account, and Spotify forbids tying its recordings to visuals.
- **Interaction.** Point at a figure: who it is, their role and "here now", then click for their profile. Drag to turn the room. Click the room: the page scrolls to the music. Pause motion button.
- **Everything else on the page is untouched**: player, queue, chat, voice, screen sharing, members, invitations, settings, reporting, leaving.

## 2. Why the existing panels were kept, not rebuilt

The brief lists player, chat, queue, reactions and host controls. They already exist, are tested, and several were verified live with two people (voice, screen sharing). Rebuilding them without a way to test signed-in pages would risk the working app for no gain. Stage 5 therefore adds the immersive layer and reuses everything below it. What exists today:

| Area | Existing functions (all enforced on the server and in the database) |
| --- | --- |
| Playback | `playbackCommandAction` (play, pause, seek, next, previous, repeat) for hosts and co-hosts in YouTube rooms |
| Queue | add, remove, move, shuffle, add several songs; who added each song |
| Chat | room chat with history, live updates, emoji, stickers, GIFs, reporting a message |
| People | members panel with roles and presence, profile links, invite friends, invitation links |
| Host | edit details and privacy, capacity, who may invite, co-hosts, remove a member, transfer ownership, close or delete the room |
| Social | like a track, share, add to a playlist or to another room, report the room |

## 3. Provider behaviour (unchanged)

| | YouTube room | Spotify room |
| --- | --- | --- |
| How people listen | each in their own YouTube player; members may follow the host's play, pause and seek | each on their own Spotify account; only the queue is shared |
| Needs | nothing extra | Spotify Premium, and the account connected |
| Shared "playing" state | yes: the scene follows it | **none**: the scene shows no playing state |
| Synchronised sound | follow-the-host, not sample-accurate | not synchronised (Spotify does not allow it) |

The YouTube player is never covered: the 3D sits only in the header, the player is below it.

## 4. Participants and presence

`stagePeople()` (`src/features/universe/room-stage/stage-people.ts`) takes the page's own member list and its set of people online. The stage opens **no connection of its own** and makes no request (a test checks this). Entry and exit are immediate (a figure appears or goes; there is no walk-in animation yet).

## 5. Supabase

No new query, table, policy, subscription or migration. Opening a room writes nothing to the database (only the existing presence signal, as before).

## 6. Components

| New | What |
| --- | --- |
| `src/features/universe/room-stage/room-stage.tsx` | The header layer: device checks, lazy 3D, hover card, pause, phone offer |
| `room-stage/stage-people.ts` | Which members are drawn; whether the scene may "play" |
| `src/components/three/universe/room-stage-scene.tsx` | One room filling the picture, with playback-driven wave rings |
| `src/features/universe/hooks/use-universe-device.ts` | Device checks shared by the home page and the room page |

Changed: `live-room-view.tsx` (the header gets the stage; +12 lines), `universe-canvas.tsx` (single-room mode, music level), `camera-controller.tsx` (sideways framing), `lighting-system.tsx`, `sound-wave-rings.tsx`, `electronic-pulse.tsx`, `scene-context.ts`, `layout.ts`, `types.ts`. The header is taller on tablets and computers (27rem instead of 16rem).

## 7. Screens and fallbacks

| Device | What it gets |
| --- | --- |
| Computer with a mouse | full 3D header |
| Tablet | simpler 3D (no reflecting floor, no glow) |
| Phone | the room's ordinary cover, as today, with a "View room in 3D" button |
| No graphics chip, data saver, 3D error | the ordinary cover |
| Reduced motion | one still frame, no motion |

No custom cursor on the room page (deliberately: nothing may float over the video player); the ordinary pointer becomes a hand over a person.

## 8. Performance

| | |
| --- | --- |
| Scene cost | 60 to 100 draw calls, 30,000 to 72,000 triangles (the home page: about 360 and 250,000) |
| Frame rate | 60 per second, no frame over 50 ms (this computer) |
| Room page script | 424 KB, was 418 KB; the 3D library is the same file the home page uses, loaded only on capable devices |
| Off screen | stops drawing when scrolled away or the tab is hidden |
| Eight visits away and back | geometry and texture counts constant |

Not measured: the header running **together with** a playing YouTube video, voice chat or screen sharing.

## 9. Tests

| Check | Result |
| --- | --- |
| Types, style | clean |
| Unit and database tests | **3,256 passing** (10 new for the stage) |
| Browser tests | **206** in Chromium; **304** across Chromium, Firefox and WebKit (5 skipped by design) |
| Stage behaviour on a temporary local page | **25 of 25** Chromium, **24 of 24** WebKit, **23 of 23** Firefox, on both the development and the production build |
| `npm audit` | 0 vulnerabilities |
| **A real room, with the owner's account, on the local production build (look only, with permission)** | the right environment drew (Midnight Sessions for a Music room); one figure, the host, matching "1 here now"; "Music paused" matching the paused player, nothing music-like moving; pointing at the figure showed the host's own name and "Host · here now"; the YouTube player was not covered; voice, screen, player, members and buttons were all there; no console errors. Nothing was pressed, sent or changed |

**How the stage was tested.** Room pages need a signed-in member and there is no test account, so a temporary page (never committed, deleted afterwards) mounted the same `RoomStage` component with stand-in members and switches for playing, people arriving and leaving, a lost connection and a Spotify room.

## 10. Acceptance criteria

| # | Criterion | State |
| --- | --- | --- |
| 2, 5, 6, 15, 16, 17, 19, 20 | Correct environment; playback shown accurately; real participants; mobile; keyboard (the stage adds two real buttons; people are also in the page's lists); reduced motion; no console errors; build, lint, types, tests | checked (stand-in data for 2, 5, 6) |
| 1, 3, 4, 7 to 14, 18 | Join flow, track information, player controls, roles, chat, reactions, queue, playlists, host controls, private rooms, leaving, routes and sign-in | **existing features, code not changed**; their own tests pass; not exercised again in a live room |

## 11. Screenshots (stand-in members, not real people)

| | |
| --- | --- |
| Midnight Sessions, playing | ![](screenshots/stage5-desktop-midnight.jpg) |
| Electronic Pulse, playing | ![](screenshots/stage5-desktop-pulse.jpg) |
| Acoustic Lounge, paused | ![](screenshots/stage5-desktop-lounge.jpg) |
| Pointing at a member | ![](screenshots/stage5-desktop-member-preview.jpg) |
| Tablet | ![](screenshots/stage5-tablet.jpg) |
| Phone, after asking for 3D | ![](screenshots/stage5-phone.jpg) |

## 12. Not verified, and limits

- **Seen in one real room only**: a private YouTube room with the host alone and the music paused. Not seen for real: music playing, several people at once, someone arriving or leaving, a Spotify room.
- The player, chat and queue were not restyled or moved: the page below the header looks as it did.
- No album artwork or track title in 3D (provider rules); they stay in the existing player below.
- No reactions floating in the scene, no walk-in animation for arriving members.
- Offline members are not drawn while the connection is live (they are in the members panel).
- The sample rooms (`/rooms/chill-vibes` and others) keep the old view.
- No real phone, tablet, weak laptop or screen reader.
