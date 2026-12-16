# Roadmap

Each stage ends with something you can look at, a report and your approval before the next. Updated after Stage 2, following your Stage 2 brief (which replaced the order proposed in Stage 1).

| Stage | What | Status |
| --- | --- | --- |
| 1. Identity, design and architecture | the documents in this folder | **approved** |
| **2. Main 3D social sound universe** | music core, three rooms, figures, covers, connections, lighting, first camera, on the home page | **built and checked; not yet marked complete** (see below) |
| **3. Mouse interaction** | hover and focus on rooms and listeners, room rotation, information and preview panels, cursor, magnetic buttons, click a room to open it | **built and checked in three browser engines; not yet marked complete** (see below) |
| **4. Interactive room exploration, with real rooms and people** | real public rooms in the three environments, room preview, the existing Join and Create, real hosts and friends as figures | **built and tested; not yet marked complete**: a successful join of a real room has not been performed ([report](STAGE_4_REPORT.md)) |
| **5. The immersive listening room** | the room's own 3D environment as the header of the real room page, with the members who are here and the room's real playback state; existing player, chat and queue kept | **built, tested, and seen working in one real room (look only); not yet marked complete**: a playing room and several people at once not seen for real ([report](STAGE_5_REPORT.md)) |
| **6. Discover, Friends and Library as three connected places** | a 3D band on each of the three real pages: a gallery, a ring of your real friends, a wall of shelves for the library's sections; each calls the page's own actions | **built, tested, and seen working on the three real pages (look only); not yet marked complete**: never seen with real friends, no real phone or tablet ([report](STAGE_6_REPORT.md)) |
| 7. The camera journey | the stations in CAMERA_AND_SCROLL_ARCHITECTURE.md, joined by one scroll-driven camera | in progress |

## Stage 2: what still stands between "built" and "complete"

| Criterion | State |
| --- | --- |
| Scene renders; core visible; rooms distinct; figures placed; covers shown; effects move; camera steady | checked in Chromium, Firefox and WebKit on this computer |
| Materials look realistic; lighting balanced | **your judgement** |
| No TypeScript errors; no console errors; no leaks over repeated visits | checked (memory measured in Chromium only) |
| Navigation, routes, sign-in protection | checked; signed-in Rooms page opened with an existing session |
| Sign-in itself and live room features | **not exercised**: no code of theirs changed, their tests pass, but nobody signed in or joined a room on this build |
| Responsive | checked by emulation (390, 820, 1280, 1440, 1920 wide); **no real phone or tablet** |

## Stage 3: what still stands between "built" and "complete"

| Criterion | State |
| --- | --- |
| Cursor, labels, hover, open, drag, inertia, previews, covers, particles, magnetic, camera | checked with real mouse movement (39 checks, three engines) |
| Touch, keyboard, reduced motion, existing navigation, no console errors, no leaks | checked in emulation (26 checks) |
| How it **feels** | **your judgement** |
| A real touch device, trackpad and screen reader | **not tried** |
| Sign-in and live rooms | not exercised; their code did not change |

Stage 2: you sent the Stage 3 brief after seeing it; it is treated as accepted to build on, with the same items still untried.

## Stage 4: what still stands between "built" and "complete"

| Criterion | State |
| --- | --- |
| Environments render, hover, cursor words, preview opens | checked in three browser engines |
| Preview data, host, counts come from the backend; nothing invented | checked with a stand-in list through the real loading code; with the real account only the empty state could be seen (no public room exists) |
| Private rooms respected; guests see no rooms | by the database (existing tests) and checked: a guest's browser never asks |
| Join uses the existing action; signed-out and refused paths | checked (the action really runs and refuses) |
| **Join succeeds and lands in the room** | **not performed**: needs a real public room and a signed-in account |
| Create opens the existing dialog and returns | checked, including with the real account (nothing submitted) |
| Phone, keyboard, reduced motion, no console errors | checked in emulation |

## Still open from before Stage 4

| What | Who |
| --- | --- |
| Hide blocked people's rooms in `discover_rooms` | **written and tested as migration 22; you run it** (`supabase/migrations/20261216100000_discover_block_filter.sql`) |
| Decide what a room's member list shows about private or blocked people | you |
| Label or remove the invented "Friends online" and "Recommended rooms" on Home | me, on your word |

## Small follow-ups

- The browser tab title and sharing picture still say "Listen together. Stay connected."
- The old chrome-headphones hero is no longer used (the sign-in pages keep their own accent). Remove it once you are sure.

## Decisions taken so far

Faceless figures, not invented people; phones get a still picture with 3D on request; artwork in 3D is only SONORA's own (provider artwork stays flat on a page panel); the universe is dark only; no new libraries.
