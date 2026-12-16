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
| **7. The camera journey** | the home page's hero as one scroll-driven camera journey through seven stations (entrance, rooms, Discover, Friends, Library, listening, the whole world), with the three places and lit walkways added to the world; scrolling is only read, never taken over | **approved by you as built, 2026-12-16.** Built and tested in three browser engines (all 22 acceptance tests of the brief); a real phone, tablet, screen reader and listening room are still untried (see below; [report](STAGE_7_REPORT.md)) |
| **8. The final scene** | the site's footer as the SONORA sound sculpture over a mirror platform, with a power control that turns it into grains of light and back; the brand's closing words and the footer's links; reached from the journey's last stop | **approved by you as built, 2026-12-16.** Built and tested in three browser engines (all 22 acceptance tests of the brief); a real phone, tablet, screen reader and listening room are still untried (see below; [report](STAGE_8_REPORT.md)) |
| **9. Final audit, optimization and production readiness** | a full audit (security, page states, accessibility, code, 3D cost, deployment); 15 findings fixed; the 3D drawn at about half its former cost; the deployment guide and the final summary | **approved by you as built, 2026-12-17.** Built and tested; what the table below calls untried or yours is still untried or yours (see below; [report](STAGE_9_REPORT.md), [deployment guide](PRODUCTION_DEPLOYMENT_GUIDE.md), [final summary](FINAL_PROJECT_SUMMARY.md)) |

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

## Stage 7: what still stands between "built" and "complete"

| Criterion | State |
| --- | --- |
| Home page, scroll-driven camera, all seven stations, links, direct addresses, Back and Forward, refresh | checked in Chromium, Firefox and Safari's engine on the production build |
| Existing rooms, room panel, the three bands, the room page header, routes, sign-in protection | checked (their own tests, and the temporary test page); **no real listening room was opened in this stage** |
| Camera never covers a control; mouse still works; nothing piles up; no console errors | checked (a real mouse click on every station's button; object counts compared in three engines; memory in Chromium only) |
| Phone form, touch, ordinary scrolling on a phone | checked **in emulation only**: no real phone or tablet |
| Less motion, Pause motion, keyboard | checked in emulation; **no screen reader tried** |
| Type check, lint, unit tests, browser tests in three engines, production build | pass |
| Page-speed budgets | pass; **the phone home page is about 1 KB under its 500 KB limit** |
| How the journey **feels** (speed, rests, fades, the views themselves) | **approved by you, 2026-12-16** |

Stage 7: you approved it as built on 2026-12-16. Every line above that says "emulation only", "not tried" or "no real listening room" is still exactly that. Stages 6 and 7 are not committed or pushed.

## Stage 8: what still stands between "built" and "complete"

| Criterion | State |
| --- | --- |
| Footer on every public page; sculpture drawn; journey leads to it; power control off and on; repeated presses; mouse; links; no sound; less motion; no console errors; nothing piles up | checked in Chromium, Firefox and Safari's engine on the production build |
| Materials and lighting match the design system | the palette and the universe's own materials are used (checked in code and on the page); **how it looks is your judgement** |
| Touch, phone layout | checked **in emulation only**: no real phone or tablet |
| "Active room playback is not interrupted" | checked with a stand-in media element and by reading the code; **no real listening room was used** (the footer is not on the room page) |
| Keyboard and screen reader | keyboard checked; **no screen reader tried** |
| Type check, lint, unit tests, browser tests in three engines, production build, page-speed budgets | pass (the phone's still picture of the universe was saved smaller to keep the home page inside its budget) |
| The reference the brief calls "the previously discussed Offline Footer" | **not available to me**: built from the brief's own description |
| Whether it **feels** like the ending you wanted | **approved by you, 2026-12-16** |

Stage 8: you approved it as built on 2026-12-16. Every line above that says "emulation only", "stand-in", "not tried" or "not available" is still exactly that. Stage 8 is not committed or pushed.

## Stage 9: what still stands between "built" and "complete"

| Criterion | State |
| --- | --- |
| Full audit, with findings ranked | done: no critical finding; 4 high, 12 medium, 13 low |
| Critical and high findings fixed | 2 of the 4 high ones fixed (dropped connections during actions; the unsteady keyboard test). The other 2 are yours: a rate limit or CAPTCHA on sign-in, and migration 21 |
| 3D optimized without a visible change | done and measured: about half the triangles, a quarter to a third fewer draw calls, same frame rate |
| All automated checks | pass on the final code, in three browser engines |
| Regression of sign-in, rooms, music, chat, social | by automated tests and by looking at the signed-in pages; **not** by live sign-up, a second person, or live calls to the music services |
| Real devices, branded browsers, a screen reader | **not tried** |
| Deployment guide and final summary | written |
| Production readiness | ready to publish as the hidden early-access site it is; **not** ready for an open launch: the launch check's six blockers are all owner items |

Stage 9: you approved it as built on 2026-12-17. That closes the nine-stage roadmap as built. It does not change the readiness line above: the two open high findings, the migrations, the launch check's six blockers and everything marked "not tried" are still open. Stage 9 is not committed or pushed, and Stages 4 to 9 are not merged: the live site still shows Stages 1 to 3.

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
