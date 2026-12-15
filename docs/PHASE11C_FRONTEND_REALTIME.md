# SONORA Phase 11C: frontend and real-time efficiency

**Status:** **Approved by you on 2026-12-15** ("Yes, approve 11C", after trying the live site). Built 2026-12-15. **Committed as `5d7dfc0` and pushed to `main` on 2026-12-15 (you said "Commit and push"); the deploy was seen live (a chunk with the new code is served) and the site answers normally. You tried the live site and said it works well; the two-account and real voice/screen checks listed in section 4 are still open.** This step changes **app code only: no migration, no setting, no new dependency, no new service.** Third of six steps of Phase 11 (see [PHASE11_AUDIT_AND_PLAN.md](PHASE11_AUDIT_AND_PLAN.md)); 11B was approved on 2026-12-15.

## 1. The short version

Every open tab used to make **its own live connection for each page, chat panel, voice panel and heartbeat**, and each of them fetched its own sign-in token. Supabase's Free plan allows **200 live connections at once**, so that was the first thing that would run out as friends arrive (audit finding H3). Now **one tab holds one live connection and asks for one token**, shared by everything, and the part of the app that only rooms need is no longer in the first download.

| | Before | After | How I know |
| --- | ---: | ---: | --- |
| Live connections (sockets) held by a tab on the Friends, Feed or Rooms page | **2** (one for chat plus one for the page) | **1** | your real browser, local copy of the code, real Supabase |
| Token requests when a tab opens the app | **2** | **1** | same |
| Token requests added by moving to Friends, then Feed, then Rooms | **+2 each (6)** | **0** | same |
| A tab inside a room with voice and screen sharing ready (from the stand-in test) | **7 sockets, 18 token requests** | **1 and 1** | tests with the real Supabase library against a stand-in server |
| Dashboard tab with chat, invitations, friends and feed listening (stand-in test) | **4 sockets, 8 token requests** | **1 and 1** | same |
| JavaScript downloaded to open Home or Messages (uncompressed) | 1,520 KB | **1,433 KB (−87 KB)** | your real browser, fresh load |
| The room's own code (live channel, YouTube player, voice, screen sharing) | in every page's first download | **fetched only on a rooms page, or when you point at a room link** (97 KB) | same |

**What this means for the plan's limit, honestly:** each open tab now takes **one** of the 200 connection slots instead of 2 to 7. That is a measured per-tab change; it is **not** a measured capacity. The real ceiling (including Supabase's channel and message limits) is Step 11E, which needs a separate project.

## 2. What was built

1. **One shared connection per tab** (`live-share.ts`, new). Everything that used to open its own connection (the chat hub, the invitations, friends and feed hooks, the room, voice, screen sharing, the voice "who is here" peek and the listening heartbeat) now takes a **lease** on one real connection through the same `openLiveConnection()` call, so none of those callers had to change shape. A lease looks like the old connection, but:
   - closing a lease removes **only the channels that caller joined** and lets go of its hold, so voice ending never cuts the room's channel;
   - the real connection closes only **3 seconds after the last holder lets go** (moving between pages lets go and takes hold again within a moment, so the socket and token survive page changes);
   - **a different signed-in person never reuses the connection or its token**: the page now tells the connection who is signed in, the token route says whose token it is, and a mismatch is refused (nothing is opened);
   - a failed open is not remembered: the next caller tries again.
2. **One token, requested once** (`live-client.ts`). Callers asking at the same moment now make **one** request (before, each client made two at start-up), and the token is renewed in time (checked: a token with 10 minutes left is renewed once and pushed to every joined channel, not once per caller).
3. **One channel per name, many listeners** (`live-topics.ts`, new). The invitations list and the friends list both listen to "user:<me>"; Supabase gives out one channel per name, so whichever left first would have silenced the other. Both now listen through one shared channel, which is joined once and left when the last listener leaves.
4. **Re-joining after leaving is safe** (`dropChannel` now sits with the shared connection and is used by the room, voice, screen and shared listeners): a channel that was just left is gone before the same name is joined again.
5. **A voice or screen connection that is closed while it is still opening** now lets go of the connection at once and joins nothing (before, it would have carried on and left a live socket behind).
6. **Lazy loading:** the part of a room that runs in the app shell (`ActiveRoom`: live channel, YouTube player, voice, screen sharing) is no longer in the first download of every page. It is fetched when you are on a rooms page, or point at, touch or tab to a link to a room (the pointer arrives a moment before the click), and in any case when a room opens.
7. **Images:** six more pictures now load lazily and decode off the main thread (avatars everywhere, search results and queue rows in rooms). The covers and avatars are already re-encoded in your browser to 1280 x 720 and 256 pixels (WebP) before they are uploaded (checked in the code); the 2 MB in the audit is the ceiling for what the server accepts, not the usual size.

## 3. Checks

- **Type check clean, lint clean (no warnings), production build succeeds, 2,873 tests in 114 files, all passing** (before this step: 2,819 in 112; **54 new tests**: 48 in two new files and 6 in the voice and screen test files).
- **Real library, stand-in server** (`tests/unit/live-sockets.test.ts`, 19 tests): the **real** Supabase Realtime client runs against a stand-in that counts sockets, token requests and joined channels (`fake-realtime.ts`). It proves: one socket and one token for a dashboard tab and for a room with voice and screen sharing; leaving voice leaves only voice's channels; the socket closes only after the last holder has gone and a short while has passed; moving between pages keeps the socket; **a dropped network brings every channel back exactly once and each message still arrives once**; closing and re-opening the same channel straight away, also with a slow network, leaves exactly one join; every channel the app joins is **private**; one request when several callers ask together; token renewal; and a token that belongs to another person is refused.
- **Fast edge-case tests** (`tests/unit/live-share.test.ts`, 29 tests): lease accounting, closing twice, a failed open, a different person or server, listeners that leave while a message is being handed out, late listeners, waiting for a slow-leaving channel.
- **Deliberate-break checks:** I broke the new code **61 ways** in four rounds (the sharing key, the delay, the channel bookkeeping, the token request, the checks for a closed backend, the private-channel setting, the waiting for old channels, and more). The first round of 41 left **15** unnoticed, which showed real gaps in my tests (for example nothing proved channels are private, or that a closed voice backend gives up its connection, or that a listener who left hears nothing); I added tests until each was caught. Two pairs of guards are **deliberately doubled** (each alone is covered by the other) and are caught only when removed together; I checked that combination by hand and it is caught. One piece of unreachable clean-up code was removed instead of tested.
- **Your real browser, real Supabase, read-only** (a local copy of this code on port 3401 with your existing sign-in; nothing was written or clicked): cold start into the app: **1 socket, 1 token**; moving across Friends, Feed, Rooms, Messages: **still 1 and 1**; the real server accepted every private channel (inbox, user, feed, then in your room "yo. yo": its live channel, chat, screen and screen-signal) on that one socket and acknowledged each leave.
- **The real-browser check found a real bug the tests could not:** the room page's own settings did not say who was signed in, so the sharing layer took it for a different person, closed the connection and opened a new one (**3 sockets** for one room, two left open). Fixed (callers that do not say are now treated as "same person", callers that do say are still kept apart; the room hook now says), tests added for exactly that case, and the room check repeated: **1 socket, 1 token**.

## 4. What is implemented but NOT tested for real

- **Two people at once, and a long session.** Everything above was one tab on one machine. Whether live updates still arrive between two real accounts, and what happens after a token has aged an hour (the renewal is proven against the real library and the stand-in, not against Supabase's real expiry), are Phase 10's open two-account test and Step 11E.
- **Voice and screen sharing between real browsers.** I did not start a call or a share (that would mean microphone and screen prompts and a second person). The code paths are proven by the stand-in tests and by joining their channels in your real room; the audio and video themselves were not exercised.
- **A phone.** Not tested.
- **Other pages' weight.** I measured Home, Messages and the room page; the other pages follow the same pattern (all share the same shell).
- **Compressed sizes.** The numbers are uncompressed bytes; over the network they are roughly a third.

## 5. Limitations and notes

- **First room open can wait a moment** if you open a room without having touched a link to it (for example by typing the address): its code (97 KB) is fetched then. It is invisible when you click a link.
- **The shared connection keeps one socket per tab for as long as the app is open** (chat's inbox always listens), as before; it only no longer multiplies.
- **Not changed, on purpose:**
  - **`motion` (animations) is still loaded whole** (about 100 KB at first, 54 KB later). Three screens (rooms, invitations, feed) animate layout changes, which needs the full set, so a lazy version would save little and risk the animations you asked me to keep.
  - **`zod` (105 KB) is in the first download** because shared client code validates answers with it; replacing it means rewriting those checks, not worth the risk now.
  - **Each page load asks the database for the unread summary twice** (once to check chat is set up, once for the numbers). Replacing the first call with a lighter one would halve the app's most-called query; it touches the chat engine and its tests, so I left it for you to decide (it is small).
- **Ceilings not measured here:** channels per connection and messages per second on Supabase's Free plan.

## 6. Files

New: `src/features/live-rooms/hooks/live-share.ts`, `live-topics.ts`; `tests/unit/live-share.test.ts`, `live-sockets.test.ts`, `fake-realtime.ts`. Changed: `live-client.ts`, `use-user-live.ts`, `use-room-live.ts`, `messaging/engine/channels.ts` (now re-exports `dropChannel`), voice and screen `supabase-backend.ts`, `room-session-provider.tsx`, `(app)/layout.tsx` (passes the signed-in person's id), `api/v1/realtime/token/route.ts` (also returns `userId`), six image tags, and the voice and screen backend tests.

## 7. What I need from you

- Approve 11C, or tell me what to change.
- **To make it real:** there is no migration this time. Say **"Commit and push"** and it goes live with your normal publish. Because it changes the live connection your friends use, I recommend you try it yourself on the live site first (open the app, move around, open a room) and tell me if anything looks off; the previous version stays one revert away.
