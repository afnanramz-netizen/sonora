# Stage 8 report: the final scene

2026-12-16, local branch `stage-8-finale` (on top of Stage 7). **Not committed, not pushed, not live.**

**Approved by you as built on 2026-12-16.** What section 15 lists as untried is still untried; the approval does not change that.

Stage 8 is **built and tested on this computer in three browser engines, and not yet marked complete.** Every one of the brief's 22 acceptance tests was run (section 13); all 22 passed, in Chromium (46 of 46 checks), Safari's engine (45 of 45) and Firefox (42 of 42). What keeps it from "complete" is what a computer on a desk cannot show: a real phone and tablet, a real listening room playing while the footer is used, and whether the scene *feels* like the ending you had in mind (section 15).

One thing to say first: the brief mentions "the previously discussed Offline Footer reference". **I did not have that reference** in the material of this session, so I worked from what the brief says about it (a power button that turns the scene off, interaction with a meaning). Nothing of it could have been copied. If you send it, I can check the result against what you liked in it.

## 1. Creative concept: the heart of the universe, alone at night

At the end of the Stage 7 journey the camera pulls up and away until the whole world is in one picture, with the music core in the middle. The footer is where that camera would land: **at the core itself, grown to its full form.**

- **The sound sculpture** is the universe's own music core: the same silver sphere cut into grooved bands, with the same living ice-cyan light inside. Here it is carried in **four machined rings**, like the rings of an old navigator's instrument, each at its own angle and turning slowly.
- It floats over **a round black mirror** on stepped metal. At the mirror's front edge, between the sculpture and you, stands **the power control**: a dial on a short post, leaning back to face you.
- **Switching it off is the ending.** The instrument comes to rest, its rings fold into one plane, its light goes, the metal turns to thousands of grains, and the grains pour into the dial. The dial is the last point of light, and the wordmark is lit by it.
- **Switching it on is the beginning again,** the same thing backwards.

It is recognisably SONORA's own object because it *is* the object at the centre of the home page, and nothing in it is borrowed: no landscape, no computer, no screen.

## 2. The 3D sculpture

Everything is built from simple shapes in code (no downloaded model), in `src/components/three/universe/finale-scene.tsx`.

| Part | What it is |
| --- | --- |
| Sphere | eight bands of a grooved silver shell with gaps between them (the home core's own bands, reused), some turning slowly; inside, the home core's moving cyan light |
| Four rings | radius 1.6 to 2.9; each is a brushed band between two polished edges. Two carry a fine scale of marks (72 and 120, with every sixth longer), drawn in one go each |
| Light in the structure | a short arc of light runs round the inside of each ring, each at its own speed and direction |
| Sound | two wave-shaped ribbons circle the sphere (the same "picture of sound, not a measurement" as on the home page) |
| Micro-particles | a slow cloud of motes round the sculpture, pushed aside by the pointer |
| Platform | a black mirror 8.4 across on a stepped titanium and matte base, with thin traced circles that repeat the rings above, and a line of light tucked underneath |
| Power control | a titanium post and dial with a polished rim, a gloss face and the power symbol in light |

On a mouse-driven computer the scene is about 134 draw calls and 103,000 triangles with the sound on, and about 70 and 33,000 with it off.

## 3. Materials and lighting

- **The palette is the brief's, exactly:** Obsidian `#05080D`, Deep Space `#0A111A`, Midnight `#101B27`, Ice Cyan `#75D8ED`, Metallic Silver `#B7C8D4`, Soft White `#F0F4F6`. They were already the universe's own colours (`materials.ts`).
- **The metals are the universe's own** (brushed titanium, polished chrome, grooved silver, matte and gloss black). The sculpture uses copies of three of them that can *dissolve grain by grain* instead of turning see-through, so the metal keeps mirroring its surroundings until the last grain.
- **Light:** the same small "studio" of light panels that every room's metal mirrors, the same key and rim lights, and three things of this scene's own: a cyan light inside the sculpture, a faint cone of light from above with a soft glow in the dark behind it, and the dial's own light.
- **Reflection:** on a mouse-driven computer the platform really mirrors the sculpture (a second, blurred drawing of the scene, as in the Midnight room). On tablets and phones it is a dark gloss.
- **Restraint:** the glow pass is the existing one, on light lines only, on capable computers only. No new effect was added.
- **Shadows, honestly:** like the rest of the universe this scene has **no cast shadows** (shadow maps were ruled out in Stage 2 for speed). The sculpture is tied to the floor by its mirror image, by a soft shade under it and by the pool of its own light.

## 4. Camera integration

**It is the same camera.** `camera-controller.tsx` gained one thing: it can be handed the views of a journey instead of always using the home page's seven stations. The final scene hands it two:

1. **Arriving:** high and far back, looking down, where the journey's closing view left off.
2. **At rest:** level with the sculpture, the platform's edge and the power control in the foreground.

How far along it is comes from **how far the footer has scrolled into view**: nothing as its top edge comes up from the bottom of the window, all the way once it nearly fills it. The same rules as the journey apply: it rests, then eases; it follows the page with a short delay; it never moves the page. The scene is fitted between the site's header and the brand's words, whose height is measured, so it works on any window.

**The link from the journey:** the closing station ("One universe") has a second link, **See where it ends**, which goes straight to the footer. A link to `/#finale` opens the home page there.

**What this is not** (section 15): the home page's hero and the footer are two separate 3D pictures with ordinary page content between them. The camera does not fly through the page from one to the other.

## 5. The power control

- **A real button.** It says "Turn off the sound universe", then "Restore the sound universe". It works with a mouse, a finger, Enter and Space, shows a focus ring, and tells a screen reader what happened ("The sound universe is off.").
- **It lies exactly over the dial drawn in 3D:** the scene reports where the dial is on screen every time it moves, and the button follows. So what you press is what you see, and it is still an ordinary button.
- **One number drives everything.** The transformation is a single value from 0 (on) to 1 (off). A press only changes which way that value is heading. Everything on screen is worked out from it, so pressing again half-way simply turns the whole thing round from where it is. It cannot be left half-done, and nothing can get out of step. (Thirteen presses at odd moments, and 3,000 random ones in a unit test, end in the state last asked for.)
- **It answers the press** with a short flash of its own light, whichever way it is going.
- **It is only a picture.** It makes no sound, and it touches no player (section 13, tests 15 and 16).

Switching off takes 5.6 seconds, restoring 4.6.

## 6. The particle transformation

| When (of 5.6 s) | What happens |
| --- | --- |
| 0 to 1.3 s | the sculpture's movement slows to a near standstill |
| 0.3 to 1.9 s | the rings fold into one plane |
| 0.8 to 2.4 s | the ice-cyan light fades |
| 1.8 to 3.1 s | fine grains appear lying on the metal, and the metal goes, grain by grain |
| 2.5 to 5.2 s | the grains travel to the power control, the outer rings first, the sphere last |
| 3.9 to 5.6 s | the control becomes the last point of light |
| 2.1 to 5.4 s | the scene sinks into a deeper night |
| 4.3 to 5.6 s | the wordmark is lit |

- **14,000 grains** on a mouse-driven computer, 6,000 on a tablet, 3,000 on a phone.
- **The graphics chip moves them, not the page:** each grain knows its place on the sculpture and its own small differences; one short program on the chip works out where it is from the one number. The page does no work per grain, and all of them are one draw call.
- Each grain lifts off outward, swings round and falls into the dial along one smooth curve, shrinking as it arrives.

## 7. The restoration

The same number, heading back to 0, in 4.6 seconds: the point of light flashes, grains come out of the dial and travel outward, settle on the sculpture's shape, the metal returns under them, the rings open to their own angles, the light comes back and the movement picks up. Because it is the same thing backwards, the restored sculpture is exactly the one that was switched off (its brightness after a full cycle was measured: 93 and 107 against 103 before; the difference is its own moving light).

## 8. Footer content and navigation

| | |
| --- | --- |
| Brand | **SONORA**, "The Social Sound Universe", and the closing line "Every room is a world. Every listener is a connection." |
| Explore | Home, Discover, Rooms, Friends, Library (the existing routes) |
| Account | Sign in, Create account, Settings, Profile |
| Project | Build status, Your dashboard |
| Legal and help | Privacy Policy, Terms of Service, Community Guidelines, Cookies, Copyright and music, Contact and support (the site's own list) |
| Honesty note | the existing early-access paragraph, unchanged |
| Copyright | "© 2026 SONORA", the project's existing form. No company, address or registration was invented |
| Social links | **none**: SONORA has no social accounts configured, so none are linked |

All 17 links were requested and answered with a real page (signed-in pages by way of sign-in). The words are light on dark in both power states and in both themes.

## 9. Responsive implementation

| Device | What it gets |
| --- | --- |
| Computer with a mouse, home page | the full scene by itself as the footer comes near: real mirror, glow, 14,000 grains, pointer response |
| Tablet (touch), home page | the lighter scene by itself: gloss floor, no glow, 6,000 grains |
| Phone | **a picture of the sculpture**, photographed from the real scene, with the power control laid over the dial in it. The control switches to a picture of the other state. "View in 3D" brings the lighter scene with 3,000 grains |
| Every page but the home page | the same picture, with "View in 3D" on offer. A text page does not download the 3D code because someone scrolled to its footer |
| No graphics chip, data saver, a 3D error | the picture |

On a phone the scene is only as tall as its picture and its words. In a short window the wordmark shrinks with the height.

## 10. Accessibility

- The power control is a button with a name that says what it will do; Tab reaches it; Enter and Space work; the focus ring is drawn round the dial.
- Its state is spoken ("The sound universe is off.") without moving focus.
- **Less motion:** the state changes at once, both ways; the camera stands at rest; no fades. There is no "Pause motion" button because nothing moves.
- **Pause motion** stills the scene's own drift; the control still works.
- Nothing depends on hovering: the hint about the sculpture also appears after a tap.
- The control is at least 64 px across; links are 14 px.
- All footer links are ordinary links in reading order, present without scripts.
- High-contrast mode: the wordmark falls back to plain text.

## 11. Performance

- **What every public page loads is small:** the footer's words, its styles and one small script (about 3 KB compressed: 1.9 KB of script and 1.3 KB of styles). No 3D code.
- **The live scene is fetched only when the footer is within one screen of view,** and the 3D only on the home page (where the hero has already downloaded it) or on request.
- **The pictures** (40 KB and 35 KB; the "off" ones 11 KB and 9 KB) load lazily, and the "off" one only after the control has been pressed.
- **Off screen, nothing is drawn** (0 frames measured).
- **One program for all grains;** materials are shared with the universe's; marks on the rings are drawn in one go each.
- **Nothing piles up:** the scene holds 69 geometries and 25 textures before and after four more full off-and-on cycles and a trip to the top of the page and back, in Chromium and in Safari's engine (68 and 12 in Firefox, which was on the lighter scene); memory in Chromium 38 MB.
- **Frame rate** during the transformation: 59 to 60 a second in Chromium with this computer's graphics chip. Switching off took 5.8 s by the clock against 5.6 s designed. A slow computer still gets it at its real length: Firefox here drew only 21 frames a second (it draws 3D with the processor on this computer) and took 5.8 s too.

Lab page speed (signed out, pretend slow phone):

| Page (phone profile) | Largest paint | Blocked time | Script | Total download | Budget |
| --- | ---: | ---: | ---: | ---: | --- |
| Home `/` | 1,336 ms | 29 ms | 288.6 KB | **491.3 KB** | passes |
| `/login` | 836 ms | 30 ms | 295.5 KB | 427.4 KB | passes |
| `/signup` | 840 ms | 27 ms | 280.6 KB | 416.3 KB | passes |
| `/status` | 816 ms | 15 ms | 289.3 KB | 429.0 KB | passes |
| `/privacy` | 868 ms | 13 ms | 288.6 KB | 439.6 KB | passes |
| `/cookies` | 848 ms | 14 ms | 288.6 KB | 430.4 KB | passes |

The limits for a phone page are 2,500 ms, 300 ms, 350 KB of script and 500 KB in all; layout shift is 0 on every page. The three plain desktop pages the lab also limits pass too: `/privacy` 439.6 KB, `/status` 469.5 KB and `/cookies` 471.0 KB of 500. The last two are short pages whose footer is on screen at once, so they load its picture (41 KB) straight away; that is where their extra 44 KB comes from. The desktop home page (reported, not limited) is 809 KB, 8 KB more than before.

**The phone home page and its budget.** I told you after Stage 7 that the phone home page had about 1 KB left of its 500 KB limit. The new footer's words, styles and script cost about 2.8 KB, which took it to 501.6 KB: over. I made room by saving the phone's still picture of the universe at a slightly lower quality (57 KB to 47 KB; I compared them and could not see a difference). The page is now 491.3 KB, with about 8.7 KB to spare.

## 12. Components created or modified

**New**

| File | What it is |
| --- | --- |
| `src/components/three/universe/finale-scene.tsx` | the 3D scene: sculpture, platform, power control, grains, light, night |
| `src/features/universe/finale/timeline.ts` | the transformation as one number: when each step begins and ends |
| `src/features/universe/finale/finale-store.ts` | the wanted state, the number, and the camera's arrival |
| `src/features/universe/finale/views.ts` | where things stand, and the camera's two views |
| `src/features/universe/finale/finale-stage.tsx` | the small part every page loads: picture, button, brand |
| `src/features/universe/finale/finale-live.tsx` | the part fetched near the footer: decides on 3D, mounts it, joins page and scene |
| `src/features/universe/finale/labels.ts` | the control's words |
| `scripts/capture-finale-stills.mjs` | photographs the real scene for the four pictures |
| `public/universe/finale-*.webp` | the four pictures |
| `tests/unit/finale.test.ts`, `tests/e2e/finale.spec.ts` | 17 unit tests, 8 browser tests |

**Changed**

| File | Change |
| --- | --- |
| `site-footer.tsx` | the footer is the final scene; "Home" added to Explore; same links otherwise |
| `globals.css` | one block, "The final scene" |
| `camera-controller.tsx` | can be handed a journey's views (4 lines) |
| `universe-canvas.tsx` | can draw the final scene |
| `music-core.tsx` | its bands and inner light are shared with the sculpture; the light can be dimmed and dissolved (both unused on the home page) |
| `particle-field.tsx`, `sound-wave-rings.tsx`, `room-architecture.tsx` | motes and wave ribbons can be dimmed; the light cone's program is shared |
| `interaction-manager.tsx` | **a fix that also helps Stages 3 to 7:** what a finger's tap showed is no longer wiped the instant the finger lifts (section 13) |
| `journey/stations.ts`, `journey-captions.tsx`, `journey-root.tsx` | the closing station's second link, "See where it ends" |
| `public/universe/universe-tall.webp`, `scripts/capture-universe-stills.mjs` | the phone's still picture saved smaller (section 11) |
| `tests/unit/journey.test.ts`, `tests/e2e/journey.spec.ts` | two tests read "the styles from the journey to the end of the file", which now includes this stage: scoped to the journey's own block. One loop takes a station's first link |

No package was added. No database, API, sign-in, room or player code was touched.

## 13. Tests executed and results

| Check | Result |
| --- | --- |
| Type check (`tsc`), lint (`eslint`) | clean |
| Production build | succeeds |
| Unit and database tests | **3,308 passed** (140 files; 17 new) |
| Browser tests, Chromium (`npm run e2e`) | **229 of 230 passed**, 2 skipped by design. The one failure is an older test of the sign-in form by keyboard, on a page that has no footer: see the note under the tables |
| Browser tests, Firefox and Safari's engine, desktop and phone size (`npm run e2e:cross`) | **337 passed**, 11 skipped by design |
| Lab page speed (`npm run perf:lab`, in its two halves) | passes all its budgets |
| Package audit | 0 vulnerabilities |
| Stage 8 acceptance script, production build, real graphics chip | **Chromium 46/46, Safari's engine 45/45, Firefox 42/42**; no console errors |

The brief's 22 acceptance tests:

| # | Test | Result | How it was checked |
| ---: | --- | --- | --- |
| 1 | Footer loads correctly | pass | brand, closing line, links and copyright on `/`, `/privacy` and `/status`; three engines |
| 2 | The 3D sculpture renders correctly | pass | 134 draw calls, 103,000 triangles; in a real screenshot the middle of the scene is far brighter (103) than the empty night beside it (16) |
| 3 | Materials and lighting match SONORA's design system | pass, as far as a test can say | the scene uses only the universe's palette and materials (code); on the page the ground is obsidian, the tagline ice cyan, the words soft white (measured). *How it looks is yours to judge* |
| 4 | Stage 7 transitions into the footer correctly | pass | "See where it ends" at the last station lands on the scene; the camera's arrival rises from 0 to 1 with the scroll and never goes backwards; `/#finale` opens there |
| 5 | Power symbol is keyboard accessible | pass | reached with Tab (Option+Tab in Safari's engine, as Safari does it), has a name, shows a focus ring, Enter and Space both work |
| 6 | Clicking the power symbol triggers the off transformation | pass | runs from 0 to 1 in 5.8 s |
| 7 | Particle movement is smooth | pass | never backwards; largest step in a fifth of a second is 4% of the whole; 59 fps in Chromium |
| 8 | Powered-off state renders correctly | pass | where the sculpture was, brightness 18 (it was 103); the control is the brightest thing in the picture; its words and the spoken status change |
| 9 | Clicking again restores the sculpture | pass | back to 0, brightness back |
| 10 | Repeated interactions do not corrupt animation state | pass | thirteen presses at odd moments end in the state last asked for; turned round half-way twice it still comes back whole; 3,000 random presses in a unit test |
| 11 | Mouse interaction works | pass | pointing is recognised and a hint appears; dragging turns it, no further than its limit; over the power control the sculpture is not pointed at |
| 12 | Touch interaction works | pass (emulated) | phone: a tap switches the picture; with 3D asked for, taps switch it off and on; a tap on the sculpture shows what it is; tablet the same |
| 13 | Footer navigation links work | pass | all 17 links answered with a real page |
| 14 | Legal links point to real existing routes | pass | the six pages of the site's own list |
| 15 | No automatic audio plays | pass | no audio context, no media element, no call to play (counted from before the page's own code runs) |
| 16 | Active room playback is not interrupted | pass **with a stand-in** | a silent video kept playing through off and on; the footer's code never mentions a player or a room. *No real room was used* |
| 17 | Reduced-motion behaviour works | pass | the state changes at once, both ways; the camera stands at rest; no transitions |
| 18 | Mobile layout works | pass (emulated) | nothing wider than the screen; control 64 px; links 14 px |
| 19 | No critical console errors occur | pass | none in any run |
| 20 | No significant memory leaks occur | pass | counts identical after four cycles and a trip away and back, three engines; memory in Chromium only |
| 21 | Linting and type checking pass | pass | |
| 22 | Production build succeeds | pass | |

Also checked, beyond the 22: the page never moves and the address never changes through keys, clicks, quick presses, pausing and dragging (0 scroll events); "Pause motion" does not stop the control working; the light theme keeps the footer dark; a browser with no graphics chip gets the picture and a working control; another page (`/privacy`) offers the 3D instead of loading it.

Faults the checks found, all fixed before this report:

- **A tap's hint vanished the moment the finger lifted.** Browsers tell a page that a finger "left" as it lifts, and the shared pointer code treated that like a mouse leaving. So on a touch screen the "first tap shows what a thing is, second tap does it" of Stages 3 to 7 could never reach its second step. Found while testing taps on the sculpture; fixed in one place for every scene. Checked in emulation only.
- **"See where it ends" stopped short of the footer:** it glided as if to a neighbouring station. It now jumps straight there.
- **The phone home page went 1.6 KB over its size budget** (section 11).
- **Two Stage 7 unit tests failed** because they read the stylesheet "from the journey's block to the end", which now includes this stage's block. Their meaning is unchanged; they are scoped to the journey's own styles.
- **The fallback picture for upright screens was cut off** by my own capture script (the page was still settling when it took the photograph). The script now waits until the scene stays put.

**One older test is unsteady, and this stage made it show more often.** `keyboard.spec.ts` walks the sign-in form with the Tab key. That page has no footer and none of its code changed. Run by itself the test passes every time (15 of 15). In a full Chromium run, with every test going at once, it failed in 5 of 6 runs since this stage's 16 tests were added: the second Tab finds the focus gone. With the new tests left out it still failed in 1 of 2 full runs (a neighbouring Tab test that time), and it failed once in Stage 7's runs too. So it is a matter of how busy the computer is while the sign-in page starts, not of the footer; but more tests make it busier. I tried making the test wait for the page to settle; that made it worse and I undid it. I have not found what takes the focus away, and it would mean looking into the sign-in page, which is outside this stage. Firefox and Safari's engine pass it.

Other things worth knowing about how the checks were run:

- **The test tool moved the page, not SONORA.** Its "click this element" first asks the browser to bring the element into view, and Chromium sometimes answered by centring the power control, which shifted the page by 140 to 240 px. A person's click never asks for that. With plain mouse clicks at the control's place (39 of them, with pausing and quick presses) the page did not move once. The checks and the pictures now press it that way.
- **Firefox drew the scene with the processor** on this computer and was moved to the lighter scene by the existing "too slow" switch, as designed. Its frame rate (21 a second) is printed, not judged.
- **A slow computer got a slower transformation.** Each frame could carry the transformation at most a twentieth of a second forward, so at 14 frames a second it took 8 s. It may now carry it a tenth of a second, so it keeps its real length down to 10 frames a second.

## 14. Screenshots (production build)

Desktop, 1440 × 900:

| | |
| --- | --- |
| Arriving: the camera comes down from high above | ![arriving](screenshots/stage8-arriving-desktop.jpg) |
| The sound universe, on | ![on](screenshots/stage8-on-desktop.jpg) |
| Pointing at the sculpture | ![hover](screenshots/stage8-hover-desktop.jpg) |
| Switching off: the rings fold into one plane | ![aligning](screenshots/stage8-aligning-desktop.jpg) |
| The metal turns to grains | ![dissolving](screenshots/stage8-dissolving-desktop.jpg) |
| The grains pour into the power control | ![travelling](screenshots/stage8-travelling-desktop.jpg) |
| Off: one point of light, and the wordmark | ![off](screenshots/stage8-off-desktop.jpg) |
| Restoring | ![restoring](screenshots/stage8-restoring-desktop.jpg) |
| The links underneath | ![links](screenshots/stage8-links-desktop.jpg) |
| A text page (`/privacy`): the picture, with 3D on offer | ![text page](screenshots/stage8-text-page.jpg) |
| The light theme: the page sinks into the night | ![light](screenshots/stage8-light-theme.jpg) |
| A short laptop window (1366 × 660) | ![short](screenshots/stage8-short-window.jpg) |

Mobile (emulated):

| | |
| --- | --- |
| Phone: the picture of the sculpture | ![phone on](screenshots/stage8-phone-on.jpg) |
| Phone: switched off | ![phone off](screenshots/stage8-phone-off.jpg) |
| Phone: the links | ![phone links](screenshots/stage8-phone-links.jpg) |
| Phone, 3D asked for | ![phone 3d](screenshots/stage8-phone-3d.jpg) |
| Phone, 3D: the grains travelling | ![phone 3d travelling](screenshots/stage8-phone-3d-travelling.jpg) |
| Tablet: on | ![tablet on](screenshots/stage8-tablet-on.jpg) |
| Tablet: the grains travelling | ![tablet travelling](screenshots/stage8-tablet-travelling.jpg) |
| Tablet: off | ![tablet off](screenshots/stage8-tablet-off.jpg) |

## 15. Known limitations

**Not verified**

- **No real phone, tablet, trackpad or screen reader.** Everything "mobile" and "touch" above is browser emulation on this computer.
- **"Active room playback is not interrupted" was tested with a stand-in:** a silent video element kept playing through off and on, and a unit test confirms the footer's code never mentions a player, a room or anything that makes sound. No real listening room was used. Also: the footer is only on the public pages (home, legal, status, contact). The room page has no footer at all.
- **The Offline Footer reference** was not available to me.
- **How it feels** (the length of the transformation, the look of the grains, the camera's arrival) is your judgement. The times are in one small file.
- **Nothing was looked at with your signed-in session in this stage.** The footer is the same for everyone: it reads nothing about the visitor

**Limits of what was built**

- **Two 3D pictures, not one.** The hero and the footer are separate, with the page's ordinary sections between them. The journey reaches the footer by a link and by scrolling; the footer's camera then makes its own arrival. One continuous flight through the whole page would mean one 3D picture fixed behind all of it, which Stage 7's brief warned against and which every text page would pay for.
- **No cast shadows** (section 3).
- **The 3D is automatic only on the home page.** Elsewhere the picture shows and "View in 3D" is one press away.
- **The pictures are photographs of today's scene.** If the scene is changed, `scripts/capture-finale-stills.mjs` has to be run again, and it prints two numbers (where the dial is) that are copied into the stylesheet by hand.
- **The wordmark is page text, not a 3D object.** It is sharp, selectable and readable by a screen reader; it is lit by a glow, not by the scene's light.
- **Two buttons with the same name** can be on the home page at once: "View in 3D" on a phone and "Pause motion" on a computer, one for the hero and one for the footer.
- Frame rates outside Chromium are from browsers that draw 3D with the processor on this computer, so they say little about a real Safari or Firefox.

**Still open from earlier stages:** migrations 21 and 22 not run; no real two-person test; the duplicate Vercel project; Stage 8 is on this computer only.

**Not started:** Stage 9.
