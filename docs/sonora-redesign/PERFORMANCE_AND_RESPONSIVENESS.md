# Speed, screens and accessibility

## Where the app stands today (measured in Phase 12D, lab, not real users)

| | Result |
| --- | --- |
| Public pages on a simulated mid-range phone (slow 4G) | main content in **0.8 to 1.0 s**, no layout shift, blocked 40 to 128 ms. Phones load **no 3D** |
| Home page on a desktop with a real graphics chip | blocked **363 ms** median with the 3D hero, **108 ms** without; one run in five far worse |
| Extra code the 3D costs on desktop | about **270 KB** compressed (script 548 KB against 276) |
| Signed-in pages | 340 to 420 KB of script; speed never measured |

**The honest conclusion:** today's single 3D object is already the home page's one weak spot. A universe of rooms is far heavier unless it is built to these rules from the first day.

## Budgets for Stage 2 (targets, to be enforced by `npm run perf:lab`)

| Measure | Target |
| --- | --- |
| Main content (the poster) visible, phone | ≤ 2.5 s, aim 1.2 s |
| Layout shift | ≤ 0.1 |
| Blocked time, desktop with 3D | ≤ 200 ms median |
| 3D code (loaded after first paint) | ≤ 330 KB compressed |
| Assets before the first station is interactive | ≤ 800 KB; whole journey ≤ 4 MB, loaded as approached |
| Draw calls / triangles on screen | ≤ 150 / ≤ 250,000 desktop; ≤ 70 / ≤ 80,000 tablet |
| Frame rate | 60 aimed on desktop; below 30 for 2 s drops one quality level |

## Device levels

| Level | Who | What they get |
| --- | --- | --- |
| **T3 Desktop** | wide screen, mouse, capable graphics | full universe, particles, parallax, cursor ring; pixel ratio up to 2 |
| **T2 Laptop** | the default for mouse devices | same scenes, fewer particles, pixel ratio up to 1.5 |
| **T1 Tablet** | touch, ≥ 768 px | three rooms, simpler materials, no parallax or cursor, tap to focus then "Join"; pixel ratio up to 1.25 |
| **T0 Phone** | < 768 px | **rendered stills** with light depth on scroll, the same text and buttons, and a **"View this room in 3D"** button that loads one simplified room only when asked |
| **Fallback** | no WebGL, data saver, slow connection, or a 3D error | the stills; everything works |

**A change from your brief, on purpose:** you asked for simplified 3D on phones. The current app deliberately gives phones a still picture because of the weight measured above. "Stills first, 3D on request" gives you 3D on phones without making every visitor pay for it.

## Techniques

- Load the 3D only after the page is usable and only when a scene is near (the app already does this with `SceneFrame` and `scene-policy.ts`; extend it, don't replace it).
- **Prepare shaders a few at a time** (`compileAsync`), which addresses the half-second hitch measured today.
- Instancing for figures, seats, shelves and particles; shared materials; no shadow maps.
- Textures in KTX2, at most 2048 px (most 512); Meshopt geometry.
- Pixel ratio adapts to frame time; the canvas renders **only when something moves**, and not at all when off screen or in a hidden tab.
- Release what is left behind: dispose textures and geometries made by hand, clear loaded models two stations back, and check the renderer's counters in development.
- One canvas for the whole journey. Browsers limit how many 3D contexts may be open.

## Accessibility (part of the design, not an afterthought)

- **Everything in the canvas also exists as real page content:** a list of rooms with links and buttons. The 3D view is a picture of that list; screen readers use the list.
- Keyboard: Tab reaches each room; focus looks like hover; Enter opens; Escape returns.
- Reduced motion: no camera travel, orbit, parallax or particles; cross-fades only.
- Text sits on solid panels, never directly on a moving picture.
- A visible **"Still view"** switch for anyone who prefers no 3D, remembered on the device.

## How it will be checked

Unit tests for the device-level rules; browser tests for keyboard, reduced motion, the fallback and phone size; `perf:lab` budgets; a manual check on a real phone and a real laptop (**never done yet for this app**).
