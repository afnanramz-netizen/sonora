# SONORA Phase 8: real-time screen sharing

**Status:** built, published (commit `0c1fe4c`, migration 10 run live) and **confirmed working in a live test with a second person on 2026-12-14**. Supabase's logs back it: a share started, one viewer set up a connection, and heartbeats ran for about four minutes, all successful. The logs cannot show the picture itself; that rests on the testers' word. **Approved by you on 2026-12-14.** The small follow-up in section 9 (the Screen card looks again by itself) is published too (commit `44199d5`). What needs two real people on two real devices, and what needs the browser's own screen picker (which only a person can operate), is listed in section 6, not hidden.

Screen sharing inside a listening room: one member shares a screen, window or browser tab and the other members watch it live, while the music and voice chat carry on untouched.

---

## 1. What the audit found

- **Voice (Phase 7) cannot carry the screen.** A person can watch a share without being in voice, and leaving voice must not stop a share (and the reverse). So the screen gets **its own connections**, separate from the voice mesh. The voice connection class is audio-specific (one slot that both sends and receives, Opus limits), so screen sharing has its own small one-way video classes. What is reused is the *pattern*: a database function stamps the sender of every signal, private live channels carry only what is addressed to you, and the connection states are honest.
- **Reusable as it is:** `is_room_member`, `room_is_open`, the role column on `room_members` (`host`, `co_host` shown as "Moderator", `member`), the ICE route `/api/v1/voice/ice` (members of an open room only, STUN always, TURN when configured), the reconnect delays and ICE-restart timings, the signal validators (SDP and candidate shapes), the live connection helper, the room session in the app shell (Phase 7 addition), and the design components (glass cards, badges, buttons, avatars).
- **The room session already lives in the app shell**, so a share keeps running when the presenter opens another page. That matters here more than for voice: to share a window or tab, the presenter has to leave the SONORA tab.
- **Nothing in the browser can be faked or skipped:** `getDisplayMedia` always shows the browser's own picker, needs a click, and gives the person a browser-level "Stop sharing" button. SONORA has no source list of its own and says nothing that implies it could pick a source for you.
- **Phones cannot share.** Neither iPhone Safari nor Android Chrome offers `getDisplayMedia`. Phones can watch.

## 2. Architecture

### 2.1 One presenter at a time, sent to each viewer separately

The presenter holds **one one-way video connection per viewer** (a star, not a mesh), made only after a viewer presses Watch. Viewers connect to nobody but the presenter. This is a peer-to-peer design and it has an honest limit: the presenter uploads one copy per viewer.

- **At most 6 viewers at once.** The seventh is told the presenter's connection is full. The number is enforced by the presenter's own browser, because it is the presenter's upload that is being protected.
- **The picture adapts to the number of viewers.** A fixed upload budget (about 6 Mbps) is split between the viewers, between 0.6 and 3 Mbps each, so one viewer gets sharp 1080p text and six viewers still get a watchable picture.
- **Beyond that you need an SFU** (a media server that receives one copy and sends it on). The project already has LiveKit helpers in `src/lib/livekit/`; nothing in screen sharing depends on them. The engine talks to small interfaces so a media server could replace the star later without changing the panel, the room list or the signalling rules. **This phase does not claim scalable group sharing.**
- **Why one presenter, not several:** it matches the way people use it ("look at this"), keeps the upload bounded, and makes the rules simple. A second person can start as soon as the first stops. Two presenters at once would double everyone's download and is not built.

### 2.2 Who is sharing: a database table, not a browser claim

`screen_shares` has one row per room (the primary key is the room), written only by database functions. A row means "this person, in this browser tab, is presenting". Members can read it; the signal counters are hidden by a column grant.

- Starting is refused while someone else is presenting (and the row is fresh). A second tab of the same person **takes over** from the first, and the first finds out when its heartbeat is refused.
- A heartbeat every **5 seconds** keeps the row alive; a row with none for **20 seconds** is stale and removed by whoever next looks. (Shorter than voice's 45, because a dead presenter should free the room quickly.)
- Leaving the room, being removed from it, or the room closing ends the share at once (triggers).
- **A moderator (host or Moderator role) can end someone else's share.** Any member can present when nobody else is. There is no per-room switch to forbid sharing in this phase.

### 2.3 Signalling: a database function stamps the sender

Same rule as voice: a browser can type any name it likes, so nothing in a signal is trusted from the browser. `send_screen_signal` reads `auth.uid()`, checks that both people are members of the same open room, that **exactly one of them is the current presenter**, that the direction is allowed, and the size and rate, and then sends with `realtime.send` to a private topic that only the receiver can listen to.

| Message | Who sends it | To |
| --- | --- | --- |
| `watch`, `unwatch` | a viewer | the presenter |
| `offer` | the presenter | a viewer |
| `answer` | a viewer | the presenter |
| `candidates`, `hangup` | either | the other |

The presenter is always the one who makes the offer, so there is no clash to resolve. Each connection attempt has a link id, so a late message from an older attempt cannot disturb a newer one. The receiving browser validates every message again before it goes near a peer connection.

Live channels (private): `screen:<room>` (members hear "the share changed") and `screen-signal:<room>:<user>` (only that user). Browsers cannot send on either.

Rate limit: 600 signals a minute **per person per room**, in a small table that browsers cannot read or write (a viewer is not a row in `screen_shares`, and one person's flood must not use up another's budget).

### 2.4 Capture

- Started only by pressing **Share screen** (the browser also requires a click). Nothing is ever captured automatically.
- `getDisplayMedia` with video only. **No audio is captured:** the music is already played by each person's own player, and sharing system audio would play it twice and echo.
- Up to 1080p at 30 frames a second, cursor shown, the SONORA tab itself excluded from the picker where the browser supports that (sharing it would show the video inside itself). The picture is marked as "detail" (sharp text first); under a tight upload the frame rate drops before the sharpness does.
- The browser's own **Stop sharing** ends the track; the `ended` event stops everything cleanly (database row, connections, tracks).
- Honest errors: the person closed the picker (no message, they chose), the browser cannot share (phones), a policy blocked it, the source could not be read, not a secure page.

### 2.5 What the person sees

- **On the room's page**, a "Screen" card: an empty state when nobody shares; the presenter (avatar, name, "Live", what they are sharing) with a **Watch** button; then a large dark presentation canvas with a glass control dock (full screen, presentation layout, stop watching), a connecting animation, a "Reconnecting" state, and a clear "ended" state. A collapsible list of who is in the room and in voice. For the presenter: a status card (what is being shared, who is watching and how each connection is) and **Stop sharing**.
- **Everywhere else in the app**, while presenting, a small always-visible "You are sharing your screen" pill with Stop (nobody should ever share without a visible reminder).
- Watching is **opt-in** (press Watch). That saves the presenter's upload and a phone's data, and it is a user action for video that arrives with sound off. Leaving the room's page pauses watching and coming back resumes it; the choice is remembered for the session.
- **Presentation layout** makes the picture fill the browser window (the page behind it stops scrolling; Escape leaves it). The room's YouTube video, if there is one, floats in its own window above it. **Full screen** is the browser's own and shows nothing else, so the YouTube video pauses until it ends.

### 2.6 Coexistence with music and voice

Separate peer connections, separate channels, separate tables. The screen code never touches the microphone track, the voice sessions, the YouTube player or the shared player. Leaving voice does not stop a share; stopping a share does not touch voice.

## 3. Decisions

1. **A star, capped at 6 viewers, with adaptive bitrate; no SFU yet.** Documented as a limit, not hidden.
2. **One presenter per room**, database-enforced, with take-over by the same person's other tab and moderator end.
3. **Opt-in viewing**, remembered for the session.
4. **No audio in the share.**
5. **The ICE route is reused as it is.** Its name says "voice" but it only checks room membership and returns ICE servers; renaming it would touch a working, tested route for no benefit.
6. **Events are shown as they happen** (notes, status lines, the presenter card), not added to the room's activity list: that list is a database table with a fixed set of event kinds, and changing it would touch Phase 5.
7. **Screen sharing needs migration 10.** Until it is run, only the Screen card says it is not available yet; everything else works.

8. **The presentation layout and the full screen are two different things.** The presentation layout fills the browser window and keeps the room's YouTube video visible above it. The browser's own full screen shows nothing else, so the YouTube video pauses until it ends (YouTube allows its player only while visible). Both are offered; the page says nothing it cannot keep.
9. **No audio.** Capturing system or tab audio would play the music twice and echo. The picker is asked for video only, and a viewer's stream was measured to carry zero audio tracks.

---

## 3. What was built

### Files created

- **Database:** `supabase/migrations/20261214210000_screen_share.sql` (migration 10)
- **Rules without a browser** (`src/lib/screen/`): `constants.ts`, `signals.ts` (the six signal kinds and their validation, reusing voice's SDP and candidate validators), `bitrate.ts` (the upload budget split between viewers, the viewer cap), `capture-errors.ts` (why the picker gave nothing, and whether this browser can share at all), `errors.ts` (database errors in plain words), `surface.ts`
- **Engine** (`src/features/screen/engine/`): `types.ts` (the seams), `screen-link.ts` (the presenter's and a viewer's one-way connections), `screen-engine.ts` (the whole share), `supabase-backend.ts`
- **Controller and hooks:** `src/features/screen/screen-controller.ts`, `hooks/use-screen.ts`, `hooks/use-screen-toasts.ts`
- **Interface:** `components/screen-panel.tsx` (the Screen card), `screen-stage.tsx` (the presentation canvas and control dock), `screen-sharing-pill.tsx` (the always-visible "you are sharing" reminder)
- **Tests:** `tests/db/screen-share-migration.test.ts`, and in `tests/unit/`: `screen-support`, `screen-signals`, `screen-engine`, `screen-backend`, `screen-controller` (`.test.ts`) plus the stand-ins `screen-fakes.ts`

### Files modified

`src/features/room-session/` (`active-room.tsx`, `store.ts`, `room-session-provider.tsx`, `use-room-session.ts`, `use-room-youtube.ts`: the room session now also owns the screen controller, publishes it, and knows when the shared screen covers the page), `src/features/live-rooms/components/live-room-view.tsx` (the Screen card is mounted, about 15 lines), `src/lib/rooms/session-rules.ts` (a share counts as "in use" when switching rooms), `src/app/globals.css` (the presentation canvas, the loading ring, the glass dock), `tests/db/harness.ts`, and three tiny Phase 7 changes so screen sharing reuses its code instead of copying it: `src/lib/voice/signals.ts` (exports the SDP, candidate and link validators), `src/features/voice/engine/supabase-backend.ts` (exports `subscribeChannel`), `src/features/voice/voice-controller.ts` (exports `fetchIceServers`).

Voice, the music player and the YouTube player were **not** changed, apart from those exports and the one new "stand down while the browser is full screen" input to the room's YouTube hook.

### Database changes (migration 10, not yet run)

| Added | What it is |
| --- | --- |
| `screen_shares` | At most **one row per room**: who is presenting, from which tab, what kind of source, since when. Members can read the public columns; nobody can write it from a browser. |
| `screen_signal_budget` | Each person's signal count per room. No grants, no policies: browsers cannot read or write it. |
| `start_screen_share`, `stop_screen_share`, `screen_share_heartbeat`, `get_screen_share`, `end_screen_share` | The share lifecycle. Starting is refused while someone else presents; the same person's other tab takes over; a heartbeat every 5 s, dropped after 20 s without one; a host or moderator can end someone else's share. |
| `send_screen_signal` | `watch`, `unwatch`, `offer`, `answer`, `candidates`, `hangup` between the presenter and ONE other member. The database stamps the sender and the share's session, checks that exactly one of the two is the presenter, checks the direction, the size (16 KB, 25 candidates) and 600 messages a minute per person. |
| Triggers | Leaving or being removed from the room, and a room closing, end the share at once. |
| Live-channel policies | A member may receive `screen:<room>`; a person may receive **only** `screen-signal:<room>:<their own id>`. No browser can send on either. |

Safe to run twice. **Nothing was run on the live project.** Until it is run, only the Screen card says "Not available yet on this server".

### Security changes

- **Nothing is trusted from a browser.** Who is presenting comes from the database; every signal is stamped with the real sender and the real share session by `send_screen_signal`; the receiving browser validates every message again (kind, shape, size, ids) and ignores anything from an older share or an unknown person.
- **Presenter permission:** any room member may present when nobody else is; a host or moderator may end someone else's share (confirmed in a dialog); an ordinary member who tries is refused by the database, and the engine says so in words.
- **No hidden capture, ever.** The picker opens only from a button press; every share has an always-visible "You are sharing your screen · Stop sharing" reminder on every page; every captured track is stopped when the share ends, on Stop, on the browser's own Stop sharing, when another tab or a moderator ends it, when the room is left, and when the page closes.
- **No service-role key** anywhere in the browser or the new code. All calls are made with the member's own login.
- **Membership everywhere:** the database functions, the live-channel policies and the ICE route all check that the person is a member of an open room.

### WebRTC architecture in one page

1. A person presses **Share screen**. The browser's own picker opens (SONORA has no source list of its own). When they pick, the engine marks the picture "sharp text first", tells the database "I am presenting" and starts a heartbeat.
2. Everyone in the room is told (live channel plus a safety re-read). Each person sees the presenter and a **Watch** button. Nothing is sent to anyone yet.
3. A viewer presses **Watch**. Their browser makes one connection and sends `watch` to the presenter, naming the connection attempt. The presenter makes a one-way connection to that viewer, puts the screen on it and sends an offer; the viewer answers. ICE candidates travel in small batches.
4. The picture is capped per viewer (a 6 Mbps upload budget split between viewers, 0.6 to 3 Mbps each) and rebalanced as viewers come and go. At most **6** can watch at once.
5. Honest states: "connected" only when the browser says so. A drop gets an ICE restart (presenter side) and then a rebuild by the viewer after 1, 2, 4, 8 and 15 seconds, then "Couldn't connect" with a Try again button. A presenter who vanishes is dropped by the database after 20 seconds and viewers see "stopped sharing".
6. Leaving the room's page pauses watching (the presenter's upload is freed); coming back resumes it by itself.

**Do not read this as scalable group sharing.** The presenter uploads one copy per viewer, so this is built for a handful of viewers. Rooms that want a bigger audience need a media server (an SFU); the engine talks to small interfaces so one could replace the star later, but none is built or claimed.

### Environment variables

None new. The ICE route (STUN, and TURN when `VOICE_TURN_*` is configured) is shared with voice and unchanged.

---

## 4. Tests and results

Final run: **68 test files, 1,687 tests, all passing** (191 more than before this phase), plus `tsc --noEmit`, `eslint src tests --max-warnings=0` and `npm run build` clean.

| File | Tests | What it proves |
| --- | --- | --- |
| `tests/db/screen-share-migration.test.ts` | 55 | In an embedded Postgres with migrations 1 to 10: runs twice; one presenter per room; take-over by the same person's other tab and refusal of a stale tab; a stale share disappearing; moderator end; leaving or closing the room ends the share; every direction rule for signals; stamping of the real sender; size, shape and per-person rate limits; who may receive each live message; browsers cannot write the tables or send on the channels; voice and screen do not disturb each other. |
| `screen-support` | 28 | The picture quality per viewer, the viewer cap, why the picker gave nothing (a cancel is silent; an operating-system block is explained), whether a browser can share, the labels, database errors in plain words. |
| `screen-signals` | 11 | Every incoming message validated; hostile or malformed ones dropped. |
| `screen-engine` | 58 | The engine's real code with a fake browser and server: nothing starts by itself; the picker is asked at the click, before any waiting; video only, never audio; the database refusing releases the picked screen; heartbeats; every way a share ends; viewers connecting, the cap of six, quality rebalancing; recovery, backoff and giving up; a presenter or viewer vanishing; a moderator ending a share; hostile and out-of-date messages. |
| `screen-backend` | 17 | The Supabase adapter against a fake client: two private channels, validated signals, the right function names and arguments, no sender ever sent, page-close request. |
| `screen-controller` | 15 | Nothing starts until the room session starts it; it can be stopped and started again (React runs effects twice in development); everything is released when it goes away. |
| `room-session-store`, `room-session-rules` | +11 | A share counts as "in use" when switching rooms; the cover flags reset. |

**The tests were checked for being able to fail.** I broke the real code on purpose, one way at a time, and confirmed the tests caught it: **11 ways in the migration** (sender not stamped, direction checks removed, two presenters allowed, stale after 200 s, anyone may end a share, rate limit 10 times bigger, the two cleanup triggers, anyone may receive other people's signals, recipient need not be a member) and **14 ways in the engine** (audio captured, screen not released, no viewer cap, lost heartbeat ignored, the browser's Stop button not noticed, old shares believed, watching without pressing Watch, no "ended" state, quality never rebalanced, retries that never stop, screen kept after a refusal, presenter watching themselves, a stale hang-up closing a good connection, no pause when the page is hidden). Three engine breaks slipped through at first; each showed a gap in my tests, which I closed and re-checked.

### Real browser, real app shell, real WebRTC

Fake objects prove logic, not that browsers carry a picture. So a temporary page (since deleted) ran the **real room page, the real Screen card, the real engine and real `RTCPeerConnection`s**, with real YouTube and a pretend voice server. Only two things were stand-ins: the screen picker (an animated canvas with a frame counter, because the picker needs a person) and the database (nothing on your live project was touched). Checked, with real clicks where the tool allowed:

- **Sharing and watching:** a viewer received **1280 by 720 at 30 frames a second**, the sampled colours matched the presenter's picture, and the stream carried **one video track and no audio**.
- **Three viewers at once:** each got 26 to 29 frames a second; each sender was limited to exactly **2 Mbps** (6 Mbps divided by 3) with "keep text sharp" on; the presenter's card listed all three by name.
- **Music, voice and the share together:** with the YouTube video **playing**, voice **joined** and a share running to 3 viewers, muting and unmuting worked, leaving voice left the share running (still 30 frames a second), and stopping the share left voice and the video running.
- **The viewer interface:** the stage, presenter chip, "Live" badge and dock; **Stop watching** released everything; the **presentation layout** fills the window (page scrolling locked, Escape leaves it) with the YouTube video **above** it, fully on screen, 560 by 315, nothing in front of it; the browser's full screen is wired to pause the video and resume it on exit.
- **Endings:** the presenter's Stop; the browser's own Stop sharing (simulated by the track's own "ended" event); a moderator ending someone's share with a confirmation dialog; a presenter whose connections died with no goodbye (the viewer showed "Reconnecting…" after about 6 seconds, then "stopped sharing" once the database dropped the share); a new presenter starting as soon as the old one stopped.
- **Navigation:** leaving the room's page stopped the picture and freed the presenter's upload; coming back resumed it by itself.
- **Layouts:** dark and light themes; a phone (375 by 812), where the dock buttons are 44 px; no horizontal scrolling.
- **Your real room page** (read only): with migration 10 absent the Screen card says "Not available yet on this server" and nothing else changes. The one 404 in the console is that single probe.

**Found and fixed by the browser check** (none of these were visible to the automated tests): the screen controller did nothing after React's development double start; the presentation layout did not fill the window (two position classes fighting, and a blurred card around it); the sharing reminder was squeezed to half width; the dock buttons were 36 px; a member who tried to end someone's share was told "you need to be in this room".

### The 14 checks from your brief

| # | Check | Result |
| --- | --- | --- |
| 1 | User A starts sharing | Tested with the stand-in picker, real WebRTC. **The browser's real picker was not used** (it needs a person). |
| 2 | User B sees the live screen | Real frames measured (1280 by 720, 30 a second). **Not with two real accounts.** |
| 3 | A whole screen | **Not tested**: needs the real picker. The "monitor" label is tested. |
| 4 | A browser tab | **Not tested**: needs the real picker. The "browser" label is tested and was used in the browser run. |
| 5 | User A stops sharing | Tested. |
| 6 | User B sees the ended state | Tested, with the person's name. |
| 7 | Voice continues during sharing | Tested with a pretend voice server in the real shell. **Not with real microphones.** |
| 8 | Music continues | Tested: the real YouTube video kept playing throughout. |
| 9 | Mute and unmute | Tested with real clicks. |
| 10 | The browser's own Stop sharing | Simulated with the track's "ended" event. **Not with a real browser Stop button.** |
| 11 | The presenter disconnects unexpectedly | Tested (connections killed with no goodbye). |
| 12 | A new presenter | Tested. |
| 13 | The mobile viewer | Tested at a phone size in the browser pane. **Not on a real phone.** |
| 14 | Phases 1 to 7 intact | The whole suite passes; your real room page loads with voice, YouTube and live updates working. |

---

## 5. Browser and device limits

- **Phones and tablets cannot share a screen** (neither iPhone Safari nor Android Chrome offers the capability). They can watch. The Screen card says so instead of showing a broken button.
- **Tab audio and system audio are never shared** (decision 9).
- **Choosing "Entire screen"** is available in Chrome, Edge and Firefox; Safari on a Mac offers screens and windows. Tab capture is Chrome and Edge. SONORA does not decide this: the browser's picker does.
- **On a Mac, the browser needs "Screen Recording" permission** in System Settings, Privacy and Security. Without it the picker fails; the message says exactly where to look.
- **Excluding the SONORA tab from the picker** (so it cannot show itself) is a Chrome and Edge feature; other browsers will list it.
- **iPhone Safari watching** has not been tested on a real iPhone. It may ask for a tap to start the picture (the stage handles that), and Safari makes only a `<video>` full screen, which the stage tries.

---

## 6. Known limits, and what needs more infrastructure

- **At most 6 watchers.** Peer to peer: the presenter uploads one copy per viewer. A bigger audience needs a media server (SFU); none is built.
- **A TURN relay is not set up** (the same as voice). On strict networks (some offices, schools, carriers) a viewer may see "Couldn't connect". Setting `VOICE_TURN_URLS` and `VOICE_TURN_SECRET` on the server fixes it for voice and screen together, with no code change.
- **One presenter at a time.** A second person can start as soon as the first stops.
- **The presenter's connection is the limit.** A weak upload gives viewers a softer, slower picture; the engine lowers the frame rate before the sharpness.
- **A hidden browser tab, a locked phone or a sleeping computer** can pause a viewer's picture or freeze a presenter's capture; browsers decide that.
- **Events are not added to the room's activity list.** That list has a fixed set of event kinds in the database (Phase 5). Screen events are shown as notes and in the card; adding them to the activity list would change Phase 5's table.
- **The site's headers already allow screen capture** for SONORA's own pages (`Permissions-Policy: display-capture=(self)`), and no content-security policy exists yet that could block it. **When one is added later, it must allow the picture** (a `<video>` playing a live stream, which needs `media-src` to permit `mediastream:` and `blob:`) **and the Supabase live connection** (`connect-src`), or sharing and watching will silently stop.
- **Two more live channels per room session**, and one more connection to Supabase, are used to hear who is sharing from the moment a room opens.
- **Not tested:** real two-device sharing, the real picker, iPhone and Android, TURN, strict networks, and Realtime delivery of the new messages on the live project (migration 10 is not there yet). The migration's rules and the live-channel policies are tested only in the local database, with a stand-in for Realtime.
- **Phase 7 is still waiting for its own two-device voice test.** Phase 8 builds on its room session and was checked beside it, but the real voice test you and your brother do is still open.

## 7. How to test with two people (after migration 10 is run and the code is published)

1. In the Supabase SQL Editor, run `supabase/migrations/20261214210000_screen_share.sql` once.
2. Both of you open the same room (a YouTube room is best; you can also play the video). Use a **computer** to share; a phone can only watch.
3. **Person one:** in the **Screen** card press **Share screen**. The browser opens its own picker: choose **Chrome Tab**, **Window** or **Entire Screen**, then Share. You should see "You are sharing…" and a small reminder pill at the top of every page.
4. **Person two:** the Screen card shows who is sharing. Press **Watch**. The live screen appears with the sharer's name and "Live".
5. Try, while it runs: join voice and talk; mute and unmute; press play on the room's YouTube video; open another page (the share and the pill carry on); press the **presentation layout** button; press **Stop watching** and **Watch** again.
6. **Person one:** press **Stop sharing** (or the browser's own "Stop sharing" bar). Person two sees "stopped sharing".
7. Person two presses **Share screen**; person one can watch. If you are the host, try **End their share**.
8. If someone sees "Couldn't connect", tell me the network they were on (that is the sign a TURN relay is needed).

## 8. What I need from you

- Approve Phase 8 or tell me what to change.
- Run migration 10 (I will put the SQL on your clipboard if you ask; I never run it myself), then say when to commit and publish.
- The two-person test above, ideally with your brother on his computer (and on his phone to watch).
- The Phase 7 voice test with him is still open.

---

## 9. Found in the live test: "Not available yet" that never went away

**What happened:** one tester's Screen card said "Not available yet on this server" although migration 10 was in place. Supabase's logs showed why: that page had been opened before the migration was run, asked the server once, was told "no", and never asked again. Every page opened after the migration worked (the logs show successful requests from the live site from 19:07). A reload fixed it.

**The trap:** the same thing would catch anyone who has the room open when a database update is run. So the card now looks again by itself, without hammering the server:

- when the tab comes back into view, or the network returns, **but never more than once every 5 seconds**;
- never on a timer (a server without it is not asked over and over);
- when someone presses **Check again**, a small link that appears next to the "not available" words;
- it does nothing if the server already has screen sharing, and stops watching as soon as it works;
- the half-opened connection from a failed look is closed each time, so nothing is left behind.

Voice does not have this trap: pressing Join always tries again.

**Tests:** 14 more (12 for the engine, 2 for the controller); the five new behaviours were checked by breaking them on purpose (a connection left open, no pause between looks, watching forever, looking when it is not needed, never waking when the tab returns). Whole project: **68 files, 1,701 tests passing**. This follow-up is **not committed or published yet**.

