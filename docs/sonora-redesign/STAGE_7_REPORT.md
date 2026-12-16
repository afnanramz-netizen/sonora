# Stage 7 report: the camera journey

2026-12-16, local branch `stage-6-destinations` (Stages 6 and 7 together, on top of Stage 5). **Not committed, not pushed, not live.**

**Approved by you as built on 2026-12-16.** What section 14 lists as untried is still untried; the approval does not change that.

Stage 7 is **built and tested on this computer in three browser engines, and not yet marked complete.** Every one of the brief's 22 acceptance tests was run and passed (section 11). What keeps it from "complete" is what a computer on a desk cannot show: a real phone and tablet, a real listening room, and how the movement *feels* to you (section 14).

## The idea in one paragraph

The home page's hero is now a journey. On a wide screen the hero is about six screens tall and its picture stays in view; as you scroll, **the same camera that has drawn the universe since Stage 2** travels from the entrance to the rooms, out along lit walkways to Discover, Friends and the Library, back into a listening room, and finally up and away until the whole world is in one picture. Scrolling is never taken over: the page only *reads* how far you have scrolled. Each stop shows a few words and one button that opens the **real page**. Nothing of the app was copied into the journey, nothing joins a room by itself, and every page still opens directly from the header, a link or its address.

## 1. Camera architecture

There is still **one camera component** (`camera-controller.tsx`), used by the home page, the room page header and the three destination bands. Stage 7 added a second way of telling it where to stand; nothing was duplicated.

| | Standing still (room page, Discover / Friends / Library bands) | On a journey (home page) |
| --- | --- | --- |
| Where the view comes from | one fixed view for the scene | the page's scroll position, turned into a point between seven views |
| Mouse tilt (a few degrees), lean toward a room | as before | the same code; the lean fades out after the rooms |
| First arrival | a gentle move in; on a band, a small swing from the side you came from | a gentle move in at the entrance |
| Less motion asked for | one still picture | stands at the station whose words are showing; never travels |

How the journey view is worked out, in order:

1. **How far along** (0 to 6) comes from the scroll position and where the seven invisible markers sit on the page.
2. **Rest, then travel.** For the first 28% of each stretch the camera stays put while the words are read, then eases across (it starts and stops with no jolt). It never moves at constant speed.
3. **The view between two stations** is a blend of everything at once (what to look at, from which side, how far down, how much to keep clear), so the path is one curve. Between two places that stand far apart the camera also **draws back** in the middle and closes in again, so you see where you came from and where you are going instead of empty sky.
4. **Fitting the picture.** The scene is fitted into what is left of the screen after the site's header, the station's words and, in the closing view, the journey's list. These are measured in real pixels, so a short laptop window and a tall tablet both work.
5. **Following.** The camera follows that target with a short delay (it closes half the gap every 0.14 s), which smooths out a jerky mouse wheel.
6. **Limits.** It never stands further back than 60 units, which keeps it inside the sky and in front of the stars. Where the closing view is too wide for that (roughly, any screen narrower than 16:9), the **lens widens** a little instead (from 32° up to at most about 46°; on a tablet on its side about 42°, on a 1440 × 900 screen about 34°, on a 16:9 screen not at all). No other view changes the lens.

The numbers live in two small files with no 3D code in them, so they are covered by ordinary unit tests: `journey/stations.ts` (the stations and the scroll arithmetic, which every device needs) and `journey/views.ts` (the camera's views, which only the 3D scene loads).

## 2. Scroll-driven journey implementation

- **The page stays an ordinary page.** The hero section is made taller by CSS (`max(100svh, 46rem) + 6 × 90svh`) and its picture is `position: sticky`. There is no scroll snapping, no wheel or touch handler, nothing calls `preventDefault`, and the page is never moved while you scroll. A unit test reads the source and fails if any of that appears.
- **One passive scroll listener**, read at most once per frame, tells a small store how far along you are. The camera reads the store inside its own drawing loop, so scrolling causes no React re-rendering except when the station changes.
- **The words** for the six stops are ordinary headings, text and links that are always in the page. CSS shows the one for the current station (a short fade); the others are hidden. Nothing depends on the 3D having loaded.
- **The address follows the station** (`/#journey-friends`), written with `replaceState` after a short pause, so refreshing or sharing the link opens the same view and the Back button is not flooded with entries.
- **Three forms of the same hero**, chosen from the screen and from whether 3D will be drawn:

| Form | When | What you get |
| --- | --- | --- |
| **scroll** | at least 768 px wide and 640 px tall, and 3D is coming | the journey described above |
| **select** | a phone, or a window too short | the hero as before, then the six places as a list of cards. If 3D is on, a row of buttons moves the camera from place to place **without scrolling the page** |
| **list** | wide enough, but no 3D (no graphics chip, data saver, an error) | the still picture, then the six cards; decided well within a second of opening (measured: 0.66 s) |

- **Arriving by a link.** The browser normally jumps to `#journey-friends` by itself. The home page first shows a brief loading screen, though, and on a busy computer the browser gave up before the real page was there (found by the cross-browser tests: about one run in six in Safari's engine). So once the page is there, and only if it is still at the very top, the journey finishes the jump the link asked for. This is the one place the page is moved by code; a unit test pins it down.

## 3. Scene and destination arrangement

One world, seen from different places. The three rooms and the core stand where they always have; the three places from Stage 6 now also stand in this world, behind the rooms, each joined to the nearest room by a walkway.

```
                    Friends
                       |
                     (ring)
                       |
   Library --(ring)-- rooms + core --(ring)-- Discover
                       |
                    entrance (you start here, looking in)
```

| # | Station | The camera | Words and button |
| --- | --- | --- | --- |
| 0 | Universe | the entrance: three rooms round the core (unchanged from Stage 2) | the hero's own headline and buttons |
| 1 | Rooms | a little lower and to one side of the rooms | "Listening rooms" → Browse rooms (`/rooms`) |
| 2 | Discover | the gallery, out to the right | "Discover" → Open Discover (`/discover`) |
| 3 | Friends | the ring of figures, furthest back | "Friends" → Open Friends (`/friends`) |
| 4 | Library | the wall of shelves, out to the left | "Your library" → Open your library (`/library`) |
| 5 | Listening | close on one room, people round its core | "Listening together" → Find a room (`/rooms`) |
| 6 | Everything | high and far: the whole world in one picture | "One universe" → Back to the start |

- **The places are the Stage 6 scenes**, reused as decoration: the same gallery, ring and shelves, drawn once each. In the journey they show **illustrations**, and each of the three stops says so in words ("The 3D view here is an illustration. Your own friends page is behind the button."). No names, counts, tracks or activity are shown or invented.
- **Walkways**: a dark deck between two lines of light, with a ring half way. They are not there at the entrance, which looks exactly as before; they extend from the rooms as the camera leaves, tied to the camera's position and not to a clock.
- **Station 5 does not join anything.** It looks at one of the example rooms; its button goes to the rooms page.
- **Station 6 is the hand-over to Stage 8**: a view of the finished world. Nothing of Stage 8 was started.
- On an upright screen the places stand closer together, and Friends is seen from well round its side, so that no place stands in front of another (a unit test projects every place into every view to make sure).

## 4. Navigation integration

- **The journey's list** (right edge, wide screens): seven real links, the current one marked (`aria-current="step"`), plus **Skip the journey**, which lands on the page below at once. A link to a neighbouring station glides; a link further away jumps, and the camera fades, cuts and fades in.
- **Every destination is still direct.** The header's Discover, Rooms, Friends and Library links, the buttons at each station, and the addresses themselves all open the real pages. Nobody has to scroll through anything.
- **Clicking a place in 3D** opens its real page (a guest is asked to sign in first, by the existing sign-in protection).
- **Back, Forward, refresh, shared links**: checked in three engines. Back from a real page returns to the same station, drawn again.
- **The way home.** Each Stage 6 band (Discover, Friends, Library) gained a **Universe** link before its three place links, and going from one band to another now swings the camera in from the side the other place lies on.
- No route was added, renamed or removed. No page of the app was copied.

## 5. Camera transition behaviour

| Move | What happens | Measured |
| --- | --- | --- |
| Scrolling from station to station | rests, eases across, draws back between distant places | camera went 0.00 → 6.00, never backwards; biggest step between two samples 0.26 of a station; 60 fps |
| A link one station away | the page glides, the camera flies | camera, words, address and marker agree afterwards |
| A link several stations away, or a dragged scroll bar | 0.2 s fade to dark, cut, 0.42 s fade in | no in-between places flashed past |
| Phone buttons | a slower flight (half the gap every 0.42 s) | reaches the place; the page does not move |
| **Pause motion** | no flight: each station is a short fade to the next view | stood at 2.00, then 3.00 |
| **Less motion** (system setting) | no travel and no fades: the view of the current station | camera only ever at whole stations; 0 s transitions |

The camera never covers the page's controls: the scene is fitted *around* the words, and each station's button was clicked by a real mouse click at its own position in the tests (nothing lay over it).

## 6. Mouse and touch interaction behaviour

- **Mouse, at the entrance and the rooms**: exactly as in Stages 3 and 4. Pointing shows what a thing is, clicking a room opens its panel, dragging turns it. A room's panel closes by itself when the camera leaves for the places.
- **Mouse, at the places**: pointing at a place shows its name; a click opens the real page.
- **Parallax**: the same few degrees of tilt as before, everywhere on the journey.
- **Touch (tablet)**: scrolling is the browser's own. The first tap on a thing says what it is, the second does it, as in Stage 3.
- **Touch (phone)**: nothing in the hero stops a swipe: a finger dragged over the picture scrolls the page (checked with an emulated swipe). With 3D switched on, the row of place buttons moves the camera.
- The wider lens of the closing view does not confuse pointing: all three places, the rooms, the core and the covers were found under the mouse where they are drawn, and a click on Discover there opened the real page.

## 7. Performance improvements

Measured on the production build in Chromium with this computer's graphics chip (1440 × 900):

| Station | Draw calls | Triangles | Frame rate |
| --- | ---: | ---: | ---: |
| 0 Universe (the entrance) | 343 | 317,000 | 60 fps |
| 1 Rooms | 383 | 338,000 | 60 fps |
| 2 Discover | 180 | 174,000 | 60 fps |
| 3 Friends | 121 | 153,000 | 60 fps |
| 4 Library | 173 | 140,000 | 60 fps |
| 5 Listening | 310 | 216,000 | 60 fps |
| 6 Everything | 567 | 425,000 | 60 fps |

Travelling the whole journey in 9 seconds: 59 fps, and no task longer than 50 ms on the way back.

What keeps it that way:

- **Nothing new is loaded or drawn at the entrance.** The places and walkways are added only once you start to scroll, in four small steps 40 ms apart, so there is no stutter at the first movement.
- **A place is drawn only when it can be seen**: near its own station and in the closing view. That is why the middle stations draw *less* than the entrance.
- **The 3D stops drawing** once the hero has scrolled away (0 frames drawn afterwards, measured), including after "Skip the journey".
- **Scrolling does no work in React.** One passive listener, one number, read in the drawing loop.
- **Phones download no camera code.** The camera's arithmetic was split from the list of stations, so a phone showing the still picture gets only the stations and their words.
- **Nothing piles up.** Over three trips there and back the scene holds 324 geometries and 54 textures before and after. The first time a room is pointed at or opened it is given a few small pieces of its own (older behaviour, from Stage 3), so once everything has been used the total is 336; it is still exactly 336, with 54 textures, after four more rounds of pointing at everything, opening every room and travelling the journey, in Chromium, Safari's engine and Firefox. Memory in Chromium: 69 MB before, 69 MB after over three extra round trips.

The lab page-speed test (`npm run perf:lab`, signed out, pretend slow phone):

| Page (phone profile) | Largest paint | Layout shift | Blocked time | Script | Total download | Budget |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Home `/` | 1,584 ms | 0 | 128 ms | 286.7 KB | **498.8 KB** | passes |
| `/login` | 868 ms | 0 | 143 ms | 293.6 KB | 424.9 KB | passes |
| `/signup` | 852 ms | 0 | 126 ms | 278.7 KB | 413.7 KB | passes |
| `/status` | 828 ms | 0 | 19 ms | 287.4 KB | 425.5 KB | passes |
| `/privacy` | 880 ms | 0 | 21 ms | 286.7 KB | 436.1 KB | passes |
| `/cookies` | 872 ms | 0 | 49 ms | 286.7 KB | 426.9 KB | passes |

The limits for a phone page are 2,500 ms, 0.1, 300 ms, 350 KB of script and 500 KB in all. The three plain desktop pages the lab also limits pass too (about 60 ms, nothing blocked, 425 to 436 KB). The desktop home page is reported, not limited, because its 3D is what the numbers are about: first paint 120 ms, 801 KB (the 3D code included). Blocked time on the phone home page was 36, 60 and 128 ms in today's three runs; the last was taken while another page was open in the app's browser pane.

**One number to know:** the phone home page is 498.8 KB against a budget of 500 KB. It was about 492 KB before this stage: the six stations' words, their styles and the small journey script cost about 7 KB. It passes, with little room left (section 14).

## 8. Mobile implementation

- **Phone (default)**: the still picture and the hero as before, then **six cards**, one per place, each with its words and its real link. No 3D code is downloaded. The page is an ordinary page: nothing is sticky, it is not made taller, and it does not scroll sideways.
- **Phone, after "View in 3D"**: a row of seven buttons (Universe, Rooms, Discover, Friends, Library, Listening, Everything) under the picture. A tap flies the camera there; the page stays where it is.
- **Tablet held upright**: the scroll journey on the simpler 3D tier, with each station's words *under* the scene instead of beside it. The places stand closer together there, and Friends is seen from its side.
- **Tablet on its side and small laptop windows**: the scroll journey; in the closing view the lens widens so the whole world still fits beside the list.
- **A short window** (for example 1366 × 660): the journey still runs. The picture slides a little way up under the site's header, the camera fits the scene into what is still in view, the room names stay on screen and the journey's list is drawn tighter. Below 640 px of height the hero becomes the plain form.

## 9. Accessibility support

- **Everything the journey says is real text with real links**, in the page from the start, in reading order: it works with 3D off, with scripts slow, and in "find in page".
- **Keyboard**: the journey's list is seven links and "Skip the journey", reached with Tab, with a visible focus ring (checked with real Tab presses in three engines). The existing "Skip to main content" link is untouched.
- **Screen readers**: the list is a labelled navigation ("Journey through the universe") and marks the current station. The hero's own headline is hidden, and taken out of the tab order, once the camera has left the entrance, so nothing invisible can be focused.
- **Less motion**: no travel, no fades, no pause button needed; the picture simply shows the current station.
- **Pause motion**: now also stops the camera's flights.
- **Limit to know**: on the scroll journey only the *current* station's words are exposed to assistive technology at any moment (the others are hidden until you reach them). The list of links gives direct access to all seven, and the phone and no-3D forms show all six cards at once.

## 10. Components created or modified

**New**

| File | What it is |
| --- | --- |
| `src/features/universe/journey/stations.ts` | the seven stations (words, links, addresses) and the scroll arithmetic |
| `src/features/universe/journey/views.ts` | the camera's seven views, the blend between them, the fit to the screen, the lens |
| `src/features/universe/journey/journey-store.ts` | how far along the journey is, shared between the page and the camera |
| `src/features/universe/journey/journey-root.tsx` | the hero as a journey: reads scrolling, picks the form, keeps the address in step |
| `src/features/universe/journey/journey-nav.tsx` | the list of stations (wide screens) and the row of buttons (phones with 3D) |
| `src/features/universe/journey/journey-captions.tsx` | the six stations' words and links |
| `src/components/three/universe/journey-world.tsx` | the three places in the world, and the walkways |
| `tests/unit/journey.test.ts` | 26 tests |
| `tests/e2e/journey.spec.ts` | 5 browser tests |

**Changed**

| File | Change |
| --- | --- |
| `camera-controller.tsx` | the journey branch, fades for long leaps, the lens, "Pause motion" stops flights |
| `universe-canvas.tsx`, `universe-stage.tsx` | pass the journey to the camera, draw the journey's world, report where the camera is |
| `hero-section.tsx` | the hero is wrapped in the journey; its content is unchanged |
| `globals.css` | one block, "The camera journey" |
| `interaction/store.ts`, `interaction/targets.ts`, `preview-card.tsx`, `interaction-manager.tsx` | a place can be pointed at; hidden things are skipped; "will 3D be drawn?" is known early |
| `destination-scene.tsx`, `avatar-orbit.tsx` | the Stage 6 scenes can be drawn as decoration |
| `destination-stage.tsx`, `destination-data.ts` | the "Universe" link and the arrival swing on the bands |
| `tests/e2e/landing.spec.ts`, `tests/unit/landing.test.ts` | updated for the six new station headings and the hero's new wrapper |

No package was added. No database, API, sign-in or room code was touched.

## 11. Tests executed and results

Everything in this table was run again on the **final code**, after the last change, except the one line marked "earlier build". One of my own runs was aimed at the development server by mistake; it was thrown away and repeated against the production build.

| Check | Result |
| --- | --- |
| Type check (`tsc`), lint (`eslint`) | clean |
| Production build | succeeds |
| Unit and database tests | **3,291 passed** (139 files) |
| Browser tests, Chromium (`npm run e2e`) | **214 passed**, 2 skipped by design (two journey tests are for one kind of device each) |
| Browser tests, Firefox and Safari's engine, desktop and phone size (`npm run e2e:cross`) | **314 passed**, 10 skipped by design. This is also the cross-browser run promised in the Stage 6 report |
| Lab page speed (`npm run perf:lab`) | passes its budgets, run in two halves (see below) |
| Package audit | 0 vulnerabilities |
| Stage 7 acceptance script, production build, real graphics chip | **Chromium 39/39, Safari's engine 37/37, Firefox 32/32**; no console errors |
| Stage 6 bands and the room page header, on a temporary test page | **9/9 in each of the three engines** (earlier build, on the development server: before the last change, which those pages do not use). The test page was deleted afterwards and is not in the project |
| A link to a station, opened 24 times per engine, six at once | lands on the station every time: 24 of 24 in Safari's engine, in Firefox, in Chromium with a graphics chip, and in Chromium without one (where the right card is brought into view) |
| "Does anything pile up" over many rounds | 336 geometries and 54 textures after the first round and after each of four more, in all three engines |
| The real Discover, Friends, Library and home pages with your signed-in session, looking only | bands, links and the journey seen working on the build before the last change; after it only partly (section 14) |

The brief's 22 acceptance tests:

| # | Test | Result | How it was checked |
| ---: | --- | --- | --- |
| 1 | Homepage loads correctly | pass | 3D drawn, at the entrance, headline shown; three engines |
| 2 | All existing environments remain functional | pass | a room opens its panel; the three bands and the room header 9/9; all earlier browser tests |
| 3 | Scroll-driven camera movement works | pass | camera goes 0 → 6 with the scroll |
| 4 | All destinations are accessible | pass | each station shows its words with a link that a real click reaches |
| 5 | Camera transitions are smooth | pass | never jumps or goes backwards; 60 fps. *How it feels is yours to judge* |
| 6 | Discover navigation works | pass | list link, click on the place, station button → `/discover` (guest: sign-in first) |
| 7 | Friends navigation works | pass | list link; camera, words, address, marker agree |
| 8 | Library navigation works | pass | list link and button → `/library` (guest: sign-in first) |
| 9 | Room exploration remains functional | pass | panel opens and closes; Stage 4 tests pass |
| 10 | Listening-room routes remain functional | pass | room header drawn with four members and "playing" on the test page; route tests pass. *No real room was opened in this stage* |
| 11 | Direct URL navigation initializes the correct environment | pass | `/#journey-library` opens at station 4; real pages open directly |
| 12 | Browser back and forward navigation work | pass | between stations, and back from a real page |
| 13 | Page refresh preserves the correct destination | pass | station 4 after refresh |
| 14 | Camera movement does not interfere with UI controls | pass | every station's button clicked with nothing over it |
| 15 | Mouse interactions remain functional | pass | pointing at a room and at a place; clicking a place |
| 16 | Mobile touch navigation works | pass (emulated) | taps on the place buttons move the camera; cards link to pages |
| 17 | Normal mobile scrolling remains usable | pass (emulated) | an ordinary page; a swipe over the picture scrolls it (Chromium's touch emulation) |
| 18 | Reduced-motion behaviour works | pass | camera only at whole stations, no animation |
| 19 | No significant memory leaks occur | pass | counts identical after repeated use, three engines; memory in Chromium only |
| 20 | No critical console errors occur | pass | none in any run |
| 21 | Linting and type checking pass | pass | |
| 22 | Production build succeeds | pass | |

Faults the checks found, all fixed before this report:

- A link to a station could land at the top of the page when the computer was busy (section 2).
- Without a graphics chip, the same link put the right card just out of view.
- On a tablet on its side the closing view cut off the two side places, and Discover sat under the journey's list; on an upright tablet Discover was half under it. The closing view now keeps room for the list and widens its lens (section 1).
- On upright screens (a tablet held upright, a narrow browser window, a phone with 3D on) the Friends view had one of Discover's pillars standing in front of the ring, because the camera stood right behind Discover. Found in the last look through every station in a nearly square window. Friends is now seen from further round its side there, and a new unit test checks that no place stands between the camera and another on ten shapes of screen. Wide screens were not affected.
- The lab page-speed test takes about ten minutes by design, which is its own time limit, and timed out without measuring anything wrong. It was run in its two halves (phone, then desktop), which its own settings allow. Its limit is worth raising one day.
- One "does anything pile up" reading in Safari's engine was 3 higher than its baseline. It was the check's fault: a room is given three small pieces the first time the mouse meets it (older Stage 3 behaviour), and a room drifted under the waiting mouse during the count. A longer run in all three engines showed a fixed total (section 7).

## 12. Desktop screenshots (1440 × 900, production build)

| | |
| --- | --- |
| The entrance, unchanged | ![entrance](screenshots/stage7-entrance-desktop.jpg) |
| Rooms | ![rooms](screenshots/stage7-rooms-desktop.jpg) |
| On the way from the rooms to Discover | ![travelling](screenshots/stage7-travelling-desktop.jpg) |
| Discover | ![discover](screenshots/stage7-discover-desktop.jpg) |
| Friends | ![friends](screenshots/stage7-friends-desktop.jpg) |
| Library | ![library](screenshots/stage7-library-desktop.jpg) |
| Listening together | ![listening](screenshots/stage7-listening-desktop.jpg) |
| One universe | ![everything](screenshots/stage7-everything-desktop.jpg) |
| A short laptop window (1366 × 660) | ![short window](screenshots/stage7-short-window.jpg) |
| A Stage 6 band with its new "Universe" link (test page with stand-in data, earlier build) | ![band](screenshots/stage7-band-universe-link.jpg) |

## 13. Mobile screenshots (emulated)

| | |
| --- | --- |
| Phone: the hero as before | ![phone](screenshots/stage7-phone-entrance.jpg) |
| Phone: the places as cards | ![phone list](screenshots/stage7-phone-list.jpg) |
| Phone with 3D: Discover | ![phone discover](screenshots/stage7-phone-3d-discover.jpg) |
| Phone with 3D: Friends | ![phone friends](screenshots/stage7-phone-3d-friends.jpg) |
| Phone with 3D: Library | ![phone library](screenshots/stage7-phone-3d-library.jpg) |
| Phone with 3D: everything | ![phone everything](screenshots/stage7-phone-3d-everything.jpg) |
| Tablet upright: Friends | ![tablet friends](screenshots/stage7-tablet-friends.jpg) |
| Tablet upright: one universe | ![tablet everything](screenshots/stage7-tablet-everything.jpg) |
| Tablet on its side: one universe | ![tablet landscape](screenshots/stage7-tablet-landscape-everything.jpg) |

## 14. Known limitations and unfinished work

**Not verified**

- **No real phone, tablet, trackpad or screen reader.** Everything "mobile" above is browser emulation on this computer. Touch scrolling was checked with Chromium's emulated swipe only.
- **No real listening room was opened in this stage**, and nobody signed in or joined a room on this build during the tests. The room page's code was not changed; its 3D header was checked on a test page.
- **The real Discover, Friends and Library pages**: opened once with your signed-in session on the local production build, **looking only**. Each shows its band with the new Universe link first. On Library I switched the band to 3D (a view switch: nothing is saved to your account), followed the band's Friends link (the ring swung in from the Library's side) and then its Universe link home, where the signed-in home page ran the journey to Friends and to the closing view. That was on the build before the last change. After it, the app's browser pane was hidden, and a hidden pane does not draw: I could only confirm on your signed-in home page that the place buttons appear and that Friends becomes the current station, not see the corrected picture there. It was seen in the test browsers (section 13). `/insights`, `/achievements` and room pages were not opened.
- **How the journey feels** (speed, the rest before each move, the fades) is your judgement. The numbers are in one place and easy to change.
- **Memory** was measured in Chromium only; the other engines do not report it. Counts of what the scene holds were compared in all three.
- The Friends ring has still never been seen with real friends (from Stage 6).

**Limits of what was built**

- **The phone home page is within 1.2 KB of its 500 KB size budget.** Anything more added to the home page will need something else trimmed (the still picture, at 57 KB, is the biggest single item), or the budget reconsidered.
- On the scroll journey, only the current station's words are exposed to assistive technology at a time (section 9).
- At the three place stations the journey's list still lies over a little of the scene's right edge on narrower screens. Only the closing view keeps clear of it.
- On an upright tablet two views are busier than I would like, though nothing is hidden and the words stay readable on their soft shadow: at **Listening**, the words lie over the room that stands below the one being shown; at **Library**, the ring of its walkway stands in the foreground behind the words. Changing either means moving the rooms themselves on upright screens, which I left alone.
- The still picture shown without 3D is the Stage 2 picture: it does not show the places or walkways.
- A shared link to "Skip the journey" (`/#journey-end`) opened on a phone lands at the top of the page, since a phone has no journey to skip.
- The lab page-speed test needs its time limit raised to run in one piece again.
- The journey's places are illustrations for everyone, signed in or not. Showing your own friends or library there would need data the home page does not load, and was not attempted.

**Still open from earlier stages**: migrations 21 and 22 not run; no real two-person test; the duplicate Vercel project; Stages 4 to 7 are on this computer only.

**Not started**: Stage 8.
