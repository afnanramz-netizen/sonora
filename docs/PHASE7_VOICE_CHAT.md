# SONORA: Phase 7, real-time voice chat

**Status:** built and published (commit `e5c7322`, migration 9 run live), with the "keep the room going" addition (section 9, commit `d3953bf`). **Confirmed working in a live test with a second person on 2026-12-14.** Supabase's logs back it: two people joined voice (19:08:25 and 19:08:47) and exchanged connection messages (19:08:48 to 19:09:13), and the other person stayed in with steady heartbeats, all successful. The logs cannot show whether anyone could be heard; that rests on the testers' word. **Approved by you on 2026-12-14.** What needs two real people on two real devices is listed in section 6, not hidden.

**Numbering note.** `DEVELOPMENT_PROGRESS.md` called "Voice chat" Phase 8 and assumed a paid LiveKit service. Your Phase 7 brief asks for direct peer-to-peer WebRTC with Supabase signaling, ready for a later SFU. The brief's numbering is used here; the progress table gets a new row at the end and the old numbering is not rewritten.

---

## 1. What the inspection found

| Area | State found |
| --- | --- |
| Voice code | `src/features/voice/` is empty. `src/lib/livekit/` holds three small pure helpers (identity, token request, permissions) for the earlier LiveKit plan. They are left untouched; a future SFU can use them. |
| Demo voice | The demo rooms draw a "speaking" ring and a tiny three-bar equaliser. Both are demo only; nothing real. |
| Live channels | Private Supabase Realtime channels per room (`room:<id>`), a membership policy on `realtime.messages`, presence for "who is here", and the member's own short-lived token handed over by `/api/v1/realtime/token`. Phase 6 added `realtime.send` for custom messages. |
| Who may do what | `is_room_member`, `is_room_manager`, `room_is_open` in the database; roles host, moderator (`co_host`), member. |
| Security headers | `Permissions-Policy` already allows `microphone=(self)`. No Content-Security-Policy yet. |
| Layout | A fixed music bar sits at the bottom (above a tab bar on phones). The voice panel has to float above it. |
| Tools | No test renderer, no jsdom: component behaviour is checked in a real browser, logic in plain unit tests. |

**One rule found in the existing security work that shapes this phase:** a browser can claim any name on a live channel (presence keys, broadcast payloads). So nothing in voice may trust an id that a browser typed. Everything identity-related goes through database functions that stamp `auth.uid()`.

---

## 2. Architecture

### 2.1 Topology: a full mesh of audio-only peer connections

Every person in voice keeps one `RTCPeerConnection` to every other person. Audio only, mono Opus capped at about 32 kbps, so a room of 8 costs each person about 7 uploads of 32 kbps (about 224 kbps) and the same down. The cap is **8 people in voice per room** (enforced by the database). Past that a mesh stops being sensible and an SFU is the answer.

**Ready for an SFU:** the engine talks to a small `VoiceTransport` seam (join, leave, set microphone, peer events). `MeshTransport` is the only implementation today. An SFU (for example LiveKit, which the project already planned for) would be a second implementation; the session list, the signaling rules, the panel and the visuals would not change.

### 2.2 Who is in voice: a database table, not a browser claim

`voice_sessions` (one row per person per room) is written only by database functions that read `auth.uid()` and check the room:

- `join_voice(room, session)`: members of an open room; capacity 8; a second tab of the same person takes over (the old tab finds out when its heartbeat is refused and leaves).
- `leave_voice`, `voice_heartbeat` (every 15 s), `set_voice_muted`, `list_voice_participants`.
- **Stale sessions** (no heartbeat for 45 s: closed laptop, dead connection) are removed by any join, list or heartbeat, and by a trigger when someone leaves or is removed from the room or the room closes.
- Changes are announced with one small message on the private channel `voice:<room>`; browsers then re-read the list.

### 2.3 Signaling: a database function stamps the sender

Offers, answers and ICE candidates go through `send_voice_signal(room, to_user, kind, data)`:

1. Checks the caller is signed in, a member of an open room, **in voice**, and that the target is too.
2. Validates the kind (`offer`, `answer`, `candidates`, `hangup`), the size (16 KB) and the shape.
3. Rate limits (600 signals per minute per person).
4. Sends the message with `realtime.send` to the private topic `voice-signal:<room>:<to_user>`, with `from` and the session ids **set by the database**.

Only the target can receive it: a policy on `realtime.messages` lets a member subscribe only to `voice-signal:<room>:<their own id>`. A browser cannot send messages on these channels at all (no insert policy). The receiving browser still treats the payload as untrusted and validates it again.

### 2.4 Negotiation without clashes

The person with the smaller user id always makes the offer, the other always answers, so two people can never send offers at each other at the same moment. On a drop the offerer first tries an ICE restart; if the connection fails the pair is torn down and rebuilt with a growing delay (1, 2, 4, 8, 15 s) for a few tries, after which the participant shows **"Could not connect"**, honestly, with the likely reason (no TURN relay set up).

### 2.5 STUN and TURN

`GET /api/v1/voice/ice?roomId=` (same-site, signed in, member of that room, rate limited) returns the ICE servers. STUN defaults to Google's public servers (override with `VOICE_STUN_URLS`). TURN is **optional and configured only on the server**: either fixed credentials, or a shared secret for coturn's time-limited credentials (valid 1 hour, never stored). Without TURN, most home and mobile networks still connect directly or through STUN; **strict corporate or carrier networks will not**, and the panel says so when a connection fails.

### 2.6 Microphone and audio

- The microphone is requested only when you press **Join voice** (never on page load), with echo cancellation, noise suppression and auto gain.
- Denied, missing or blocked: you can still **join to listen** (clearly marked "listening only"), and add a microphone later without reconnecting (every connection keeps a send slot, `replaceTrack` fills it).
- Mute turns the track off locally at once and tells the room.
- Choose an input device from the list; the list refreshes when devices change.
- Leaving stops every microphone track, closes every connection, stops the analysers and closes the audio context.

### 2.7 Visuals driven by real audio

One shared `AudioContext` with one `AnalyserNode` per stream (your microphone and each remote stream). One loop reads the levels about 30 times a second and writes them to a store the visuals read directly (no React re-render per frame). "Speaking" is a pure rule with hysteresis (on at a loudness of 0.035 or more for 2 readings in a row, off below 0.02 for 12 in a row, about 0.4 seconds). The canvas draws chrome-and-glass rings, a wave line from the active speaker's real waveform and a glow on the avatar; it pauses when collapsed or hidden and holds a still frame with "reduce motion".

---

## 3. Decisions

1. **Mesh now, SFU later**, behind a transport seam (2.1).
2. **A database function stamps every identity** (2.2, 2.3). No presence key, no broadcast payload and no browser-supplied id is trusted.
3. **No LiveKit now.** The brief asks for peer-to-peer; the old LiveKit helpers stay for a later SFU.
4. **Join to listen is allowed** when there is no microphone; nobody is shut out of voice for lack of a mic.
5. **Music still works, and echo is a real limit.** The room's YouTube audio plays on each person's speakers; with speakers (not headphones) the microphone can pick it up and send it. Echo cancellation helps but does not remove it. Headphones are recommended, and the panel says so.
6. **Voice does not change the music** in any way (no ducking in this phase).
7. **The panel is its own island:** if the database part is missing (migration not run) only the voice panel says "Voice chat is not available yet"; the room page keeps working.

8. **Joining checks the database first.** The engine asks the database for the voice list before opening any live channel. A server without migration 9, or a person who is not in the room, gets a clear answer at once instead of a vague "channel refused".
9. **The 3D look is canvas 2D, on purpose.** The brief asks for glowing rings, waves, chrome and depth. They are drawn on one 2D canvas (layered gradients, a chrome sheen that rotates, ripples) rather than WebGL. A second WebGL scene next to the YouTube player is a real risk on phones (memory and the graphics chip), and Phase 6 already showed how much that costs. It reads as depth, but it is not Three.js.

---

## 3. What was built

### Files created

- **Database:** `supabase/migrations/20261214200000_voice_chat.sql` (migration 9)
- **Rules without a browser** (`src/lib/voice/`): `constants.ts`, `signals.ts` (the four signal kinds and their validation), `mesh-plan.ts` (who connects to whom, who offers, retry delays, the one-word connection summary), `speaking.ts` (loudness, speaking with hysteresis, active speaker), `mic-errors.ts`, `errors.ts`, `ice-config.ts` (STUN and TURN, including coturn time-limited credentials)
- **Server route:** `src/app/api/v1/voice/ice/route.ts`
- **Engine** (`src/features/voice/engine/`): `types.ts` (the seams), `peer-link.ts` (one connection), `voice-engine.ts` (the whole mesh), `levels.ts` (Web Audio analysers), `audio-output.ts`, `supabase-backend.ts`
- **Controller and hooks:** `src/features/voice/voice-controller.ts`, `hooks/use-voice.ts`, `hooks/use-level-glow.ts`
- **Panel:** `components/voice-panel.tsx`, `voice-stage.tsx`, `voice-tile.tsx`, `voice-controls.tsx`
- **Tests:** `tests/db/voice-chat-migration.test.ts`, and in `tests/unit/`: `voice-signals`, `voice-mesh-plan`, `voice-speaking`, `voice-support`, `voice-engine`, `voice-backend`, `voice-levels`, `voice-controller` (`.test.ts`) plus the stand-ins `voice-fakes.ts`

### Files modified

`src/features/live-rooms/components/live-room-view.tsx` (the panel is mounted; changed again in section 9), `src/features/live-rooms/hooks/live-client.ts` (exposes the in-memory token for the page-close request, 3 lines), `src/config/env.schema.ts`, `src/config/env.server.ts`, `.env.example`, `src/app/globals.css` (the glow and entrance), `tests/db/harness.ts`, and the docs `DATABASE_SCHEMA.md`, `API_CONTRACTS.md`, `SECURITY_PLAN.md`, `DEVELOPMENT_PROGRESS.md`.

The older LiveKit helpers (`src/lib/livekit/`) and everything from Phases 1 to 6 are untouched. A temporary harness page used for the browser checks was **deleted**.

### Database changes (migration 9, not yet run)

| Added | What it is |
| --- | --- |
| `voice_sessions` | One row per person per room: session id, muted, listening only, joined, last seen, and a private signal budget. Members can read the public columns; nobody can write it from a browser. |
| `join_voice`, `leave_voice`, `voice_heartbeat`, `update_voice_state`, `list_voice_participants` | The session lifecycle (limit 8, take-over by a second tab, 45-second staleness). |
| `send_voice_signal` | Offers, answers, ICE candidates and hang-ups. Both people must be in voice in the same open room; the sender is stamped by the database; kinds, shapes and size (16 KB) are checked; 600 a minute per person. |
| Triggers | Leaving or being removed from the room, and a room closing, end voice at once. |
| Live-channel policies | A member may receive `voice:<room>`; a person may receive **only** `voice-signal:<room>:<their own id>`. No browser can send on either. |

Safe to run twice. **Nothing was run on the live project.** Until it is run, only the voice panel says "not available yet".

### Environment variables (all optional, server only)

`VOICE_STUN_URLS`, `VOICE_TURN_URLS`, `VOICE_TURN_SECRET` (best) or `VOICE_TURN_USERNAME` + `VOICE_TURN_CREDENTIAL`, `VOICE_TURN_TTL_SECONDS`. None are needed for voice to work on most networks. See `.env.example`.

---

## 4. The WebRTC architecture in one page

1. Press **Join voice** (the click starts the audio context and asks for the microphone, and nothing before that does anything).
2. The browser fetches STUN and TURN servers from `/api/v1/voice/ice` (members only), checks migration 9 exists, opens the two private channels, and calls `join_voice`.
3. It reads the list of people in voice. For each person it builds one `RTCPeerConnection` with one audio slot. The person with the smaller user id makes the offer; the other answers; ICE candidates travel in small batches. All of it goes through `send_voice_signal`.
4. Each connection reports its own state; "connected" is shown only when the browser says so. A drop gets an ICE restart (offerer, after 4 seconds); a failure gets a rebuild after 1, 2, 4, 8 and 15 seconds; then it says "Couldn't connect" with a Try again button.
5. Remote audio plays through hidden `<audio>` elements. Levels come from one `AnalyserNode` per stream, never connected to the speakers.
6. Every 15 seconds a heartbeat keeps the session alive. Leaving, closing the page (best effort), losing the room, or opening voice in a second tab ends the old session.

**Ready for an SFU.** A future SFU replaces step 3 and 4 (the transport) behind the engine's seams; the database list, the panel and the visuals stay.

---

## 5. Tests and results

Final run: **60 test files, 1,445 tests, all passing** (twice in a row), `tsc --noEmit`, `eslint src tests --max-warnings=0` and `npm run build` clean. About 218 of the tests are new for this phase:

| File | Tests | What it proves |
| --- | --- | --- |
| `tests/db/voice-chat-migration.test.ts` | 38 | In an embedded Postgres with migrations 1 to 9: runs twice; who can join and who cannot; one session per person with take-over; the limit of 8; stale sessions disappear and free their seat; signals only between two people in voice in an open room, stamped with the real sender, validated, size- and rate-limited; leaving or closing the room ends voice; who may receive each live message; browsers cannot send on voice channels or write the table. |
| `voice-signals` | 10 | Every incoming message is validated again in the browser (kinds, shapes, sizes, ids, unknown fields dropped). |
| `voice-mesh-plan` | 18 | Exactly one offerer per pair, no offer cycles; opening, closing and replacing connections; displaced detection; retry delays; the honest one-word summary. |
| `voice-speaking` | 18 | Loudness from real samples; speaking with hysteresis; one active speaker without flicker. |
| `voice-support` | 37 | Microphone and database errors in plain words; STUN and TURN settings, with the coturn credential **checked against OpenSSL**; environment variables. |
| `voice-engine` | 52 | The engine's real code with fake browser and server: joining, a full mesh of three, only the smaller id offers, leaving and cleanup (microphone, connections, timers), mute, microphone denied or missing or unplugged, device switching, listen-only then adding a microphone, reconnection (blips, ICE restart, rebuild, giving up honestly), take-over, capacity, and hostile or stale messages. |
| `voice-backend` | 20 | The Supabase adapter against a fake client: two private channels, validated signals, the right function names and arguments, no sender id ever sent, page-close request. |
| `voice-levels` | 12 | Real level maths on a fake audio context: speaking, active speaker, React notified only on change, no connection to the speakers, cleanup, no crash without Web Audio. |
| `voice-controller` | 13 | Nothing starts until Join; everything is cleaned up when the page goes away; the "who is in voice" read; it stops asking when the server has no voice support. |

**The tests were checked for being able to fail.** I broke the real code on purpose and confirmed the tests caught it: eight ways in the migration, six in the rules, nine in the engine (one slipped through, a hostile offer from the wrong side that would tear down a healthy connection; the test was tightened and now catches it).

### Real WebRTC, in a real browser

Fake objects prove logic, not that browsers connect. So a temporary page (since deleted) ran the **real panel, the real engine, real `RTCPeerConnection`s and real Web Audio**, with an in-page stand-in for the server and synthetic "microphones" (a tone I could switch between speaking and silence). Checked with real clicks:

- **Connections:** up to 3 people, 6 real connections, all `connected` over direct paths, thousands of audio packets each way.
- **Audio really arrives:** a tone with amplitude 0.4 was measured at the other end at 0.28 RMS (0.4 divided by root 2, as it should be). Speaking flags and the active speaker followed it; silence read 0.
- **Mute:** with the source still loud, muting made the other end read 0 and showed the muted flag; unmuting restored 0.287.
- **Microphone problems:** a refused microphone shows "Microphone access is blocked" and does not join; "Join to listen" works (send slot empty, others see "listening only"); turning the microphone on later needed **zero** new connections.
- **Leaving:** one person leaving closed their connections on both ends; my leave closed everything and removed the audio elements.
- **An abrupt drop:** the panel changed to "Reconnecting…" after about 5 seconds and a new connection replaced the dead one by itself after about 24 seconds, with audio flowing both ways again and no leaked connections.
- **No needless redraws:** during 4 seconds of steady speech, **zero** page changes needed React (the glow and canvas are driven separately).
- **Layouts:** Arctic Night and Arctic Pearl, 375 px phone and 1,360 px desktop, on the real room page too (above the phone tab bar and the music bar). It found and I fixed: a clipped glow, rings cut off at the stage edge, a stray scrollbar, a stale "active speaker" after everyone left (with a test), and small tap targets.
- **Against your real server (migration 9 not run):** "Join to listen" gives "Voice chat is not available yet on this server" and the rest of the room is unaffected; `/api/v1/voice/ice` answers 200 for your rooms (public STUN only, no credentials, never cached), 404 for a room you are not in, 400 for bad input.

### Your 12 checks

| # | Check | Result |
| --- | --- | --- |
| 1 | Two signed-in users in the same room | Rooms and membership are Phase 5 (database tested). **Not tested live with voice.** |
| 2 | Both join voice | Tested with real WebRTC between two engines in one browser; **not with two accounts**. |
| 3 | Both hear each other | Real audio measured both ways through real WebRTC, with a tone source; **not with human voices on two devices**. |
| 4 | Mute and unmute | Proven end to end (above). |
| 5 | Speaking animations follow real audio | Proven: levels come from the analyser of the real stream; visuals checked while a real audio track was speaking and silent. Microphone-fed speech on a device not tested. |
| 6 | A third user joins | Proven with a three-person mesh (6 real connections). |
| 7 | Participants leave independently | Proven. |
| 8 | Connection interruptions | Proven for an abrupt drop; **network switching, Wi-Fi to mobile and sleep/wake not tested.** |
| 9 | Microphone permissions | Denied, missing, busy and unplugged are handled and shown; the real permission prompt was not used (the harness replaces it). |
| 10 | Leaving cleans up the microphone and WebRTC | Proven (tracks stopped, connections closed, timers and audio elements gone). |
| 11 | Music playback still works | Untouched code; the Phase 6 suite and the live room page still pass; **not heard with voice on at the same time.** |
| 12 | Authentication, friends, invitations, rooms intact | The full suite (1,445 tests) passes and the real room page loads. |

---

## 6. How to test with two browser sessions (after migration 9 is run)

1. In the Supabase SQL Editor, run `supabase/migrations/20261214200000_voice_chat.sql` once. Publish the app after that.
2. Use a **YouTube or Spotify room** both of you are in (your brother is already a moderator of the YouTube room "yo. yo").
3. **Person one** (normal browser, signed in): open the room, find the **Voice** row under the Invite and Settings buttons, press **Join voice**, allow the microphone.
4. **Person two** (a different device, or a private window with the other account): do the same.
5. Each should see the other's avatar, a green "Connected", and the rings and glow move when either of you talks. Use **headphones**: speakers will echo.
6. Try: mute and unmute, the microphone list, **Leave voice**, and closing one tab (the other sees them go within a few seconds, at most 45).
7. If someone shows "Couldn't connect", that is the honest sign their network needs a TURN relay (below).

---

## 7. Limitations, and what needs more infrastructure

- **A TURN relay is not set up.** Voice then works on most home and mobile networks (public STUN), but **not** on strict networks (some offices, schools, mobile carriers) where no direct path exists. Those people see "Couldn't connect" with the reason, never a fake "connected". To fix it, run a TURN server (coturn, or a hosted TURN service) and set `VOICE_TURN_URLS` and `VOICE_TURN_SECRET` on the server; no code change.
- **A mesh stops being sensible past about 6 to 8 people** (each person uploads one stream per other person). The limit is 8, enforced by the database. Bigger rooms need an **SFU** (for example LiveKit, which the project had planned); the engine's seams are ready for it, but nothing is built.
- **Your IP address is visible to the other people in voice.** That is how peer-to-peer WebRTC works. A TURN-only mode that hides it is not built.
- **Music echo.** The room's music plays on each person's speakers, and a microphone next to speakers sends it. Echo cancellation helps but does not remove it. Headphones are recommended in the panel.
- **Phones in the background.** Phone browsers pause or stop microphone and audio when the page is in the background or the screen is off. Voice may drop then and reconnect when the page returns.
- **Safari and iPhone.** Safari asks for a tap before it plays someone else's sound when you joined without a microphone; the panel then shows "Tap to hear everyone". **Not tested on a real iPhone or Safari.**
- **Voice and the room video now carry on while you open other pages** (section 9). One room at a time: opening a different room replaces the first one.
- **No moderation.** The host cannot force-mute or remove someone from voice (removing them from the room ends their voice).
- **Not recorded, not stored.** Nothing about the audio is kept. Voice sessions exist only while people are in them.
- **Not tested with real people, real microphones, real networks or real TURN.** See the table in section 5.

## 8. Remaining issues and what I need from you

- Run migration 9 (when you approve), then publish. Order does not matter for safety: the room page works either way.
- Your own two-person voice test (section 6), ideally with your brother on his phone.
- Decide whether to set up a TURN relay now or only if people report "Couldn't connect".

---

## 9. Keeping the room going while you browse (addition, 2026-12-14)

**What was asked:** the music (a YouTube video in the room) and voice used to stop when the person scrolled down or opened Friends, Library or Discover. They should only stop when the person presses stop or leaves.

### Why it stopped

The room page owned three things: the live connection to the room, the YouTube player and the voice controller. Next.js keeps the page you left but switches off its effects, so all three were torn down. Scrolling stopped the video for a different reason: the player paused itself whenever it was less than half on screen.

### The rule that shapes the fix

YouTube allows its player only while it is visible: at least 200 by 200 pixels, nothing in front of any part of it, and never as background audio (this is already in `MUSIC_SOURCES.md`). So "keep the music going" cannot mean "hide the video and keep the sound". It means **the video is always on screen while it plays**: in the page while its box is on screen, and in a small floating window when it is not.

### How it works

- **A room session in the app shell** (`src/features/room-session/`). `RoomSessionProvider` sits in the signed-in layout, above the pages, so it is not thrown away when a page is. The room page tells it "this room's page is open" and the shell part (`ActiveRoom`) runs what has to keep running: the live room connection, the member's YouTube player, the voice controller and the floating voice controls. The page only shows and steers them (`useRoomSession`).
- **One video element that never moves.** Moving an iframe in the page reloads it, so the player lives in one window (`RoomVideoWindow`) in the shell and only its position and size change. *Inline*: laid exactly over an empty box in the room page, in page coordinates, so it scrolls with the page by itself. *Floating*: fixed to the screen, clear of the music bar and tab bar, with its close button outside the video. *Hidden*: no video and the page is out of view. The box counts as "on screen" at 60 percent and stays so until it drops below 50.
- **Voice** is drawn in one place only. On the room's own page it is a section **in the page**, under the buttons, so it can never cover the video. (My first version floated a pill over the corner of the video, which YouTube's rules do not allow. That was visible in your screenshot.) On every other page a floating pill and panel appear **only while you are in voice**. They measure the video window and sit clear of it: above it on a small screen, and the window moves to the top while the panel is open.
- **One thing plays at a time.** Starting a song from your library closes the room video (with a note saying why). Opening a room page still pauses the library player, as before. Voice is never stopped by either.
- **One room at a time.** Opening a different room replaces the session; if you were in voice or watching, a note says what stopped.
- **What ends it:** Leave voice (voice only), the ✕ on the video window (video only), Leave room, being removed from the room, switching rooms, or signing out. Nothing else does.

### Files

Created: `src/lib/rooms/session-rules.ts` (the placement rules), `src/features/room-session/` (`store.ts`, `room-session-provider.tsx`, `active-room.tsx`, `room-video-window.tsx`, `use-room-youtube.ts`, `use-room-session.ts`, `use-media-query.ts`), `tests/unit/room-session-rules.test.ts`, `tests/unit/room-session-store.test.ts`.
Modified: `src/app/(app)/layout.tsx` (the provider), `live-room-view.tsx` and `youtube-room.tsx` (the page now shows what the shell runs; the player code moved out), `voice-panel.tsx` (two placements, takes the controller instead of making one), `use-voice.ts` (now only reads a controller), `player-provider.tsx` (closes the room video when a library song starts), `youtube-api.ts` (the documented `stopVideo` method).

### Tests and results

- **51 new automated tests** (31 for the placement rules, 20 for the session store). Whole project: **62 files, 1,496 tests, all passing**, plus `tsc`, `eslint` and `npm run build`.
- **Real browser, real app shell, real YouTube player** (a temporary preview page with a pretend room and a pretend voice server, deleted afterwards; nothing on your live project was touched):
  - Scrolled far past the video: it kept playing in the floating window, same player, zero reloads.
  - Opened Friends from the menu: it kept playing (the picture changed scene), same player, zero reloads.
  - Came back: inline again, exactly over its box (within a third of a pixel), still "Playing".
  - Joined voice, then opened Friends: voice stayed on (the server still listed the session) and the pill with its mic button appeared.
  - **Found and fixed:** on a phone the pill was hidden *behind* the floating video window. It now sits above it. With the panel open the window moves to the top and they do not overlap.
  - **Found and fixed:** on desktop the window overlapped the music bar by 8 px.
  - Leave voice ended voice only (the video carried on). The ✕ stopped the video (YouTube's state became "cued"); Follow switched off.
  - Phone size (375 by 812): the window is 351 by 234, the video 202 high (YouTube's minimum is 200), clear of the bars.
  - On your real room page (read only): the session starts, the player is built, voice is a row in the page, no floating pill, no console errors, and going to Friends and back gave the same player with zero reloads.

### What I could not check

- **Pressing Play on a library song while a room video is open** (the "one thing at a time" rule): it is wired and unit-tested at the store level, but pressing it in a browser would save a play to your real history, so I did not.
- **Two real people, two real devices**, with real YouTube playback sync between them. Voice and video persistence were proven with one browser and pretend room data.
- **iPhone Safari.** It may refuse to play a video in a window that is not the front page, or pause everything when the screen locks. That is the browser, not the app.

### Limits

- **Spotify rooms:** voice now persists, but Spotify's own playback in the room still stops when you leave the page. Each person plays through their own Spotify player, built inside that page; moving it is the same kind of change and is not done.
- **A hidden browser tab or a locked screen still pauses the video.** YouTube's rule forbids background playback, and phones suspend it anyway. Voice may also drop when a phone's page goes to the background.
- **One room at a time.** You cannot be in two rooms' voice or video at once.
- The floating video window takes about a third of a phone screen. YouTube's 200-pixel minimum makes that the smallest it can be.

