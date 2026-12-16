# Stage 2 report: the main 3D social sound universe

2026-12-16, on the local branch `redesign-universe` (built on Phase 12). **Committed on that branch; not merged, not live.**

## Built

- **Music core:** a silver sphere cut into grooved bands with a moving cyan light inside, three wave-shaped rings and drifting motes.
- **Midnight Sessions:** round black mirror floor on stepped titanium, three curved sheets, a tall ring, a mirror sphere, five figures.
- **Electronic Pulse:** stepped open rings, three turning hoops, a rippling stack of light, a fence of moving bars, two masts, light arcs, eight figures.
- **Acoustic Lounge:** slat wall and open ribbed roof, two curved sofas, a low table, floor lamps, three hanging covers, four seated figures.
- **Around them:** dusk sky, stars, mist, six floating covers, and paths of light from the core to each room.
- **On the home page:** new headline and tagline over the scene, the three rooms named in text and marked as examples, the existing buttons and header unchanged, a "Pause motion" button.

Figures are neutral placeholders with an empty portrait ring. Covers are SONORA's own abstract pictures marked PLACEHOLDER. Nothing shows a person, count, track or artwork that does not exist. The light paths and wave rings run on their own clock; they do not follow any audio.

## Assets

No downloads and no 3D model files. All geometry and textures are made in code when the page runs. Two stills photographed from the scene: 60 KB and 57 KB. No new packages (the glow effect uses the passes that come with three.js).

## Materials and light

Brushed titanium, polished chrome, grooved silver, satin and warm aluminium, matte black, gloss black, woven fabric, and a satin "presence" material with a soft edge light (`materials.ts`). A hand-made studio of light panels for reflections, a silver key, a cool rim, one light per room and one at the core, fog, a restrained glow on capable computers, and a real reflecting floor in Midnight Sessions. No shadow maps.

## Speed (lab, this computer, which was busy with other programs)

| Home page | Before | Now |
| --- | --- | --- |
| Desktop with 3D: time the page is blocked (median of 5) | 363 ms (measured in Phase 12D) | **170 ms** |
| Frame rate at 1440 × 900 | not measured | **60 per second**, no frame over 50 ms in 6 s |
| Phone, slow 4G: main content visible | 1.0 s | **1.7 s** (the still picture is now the main content; limit 2.5 s) |
| Phone: total download | 412 KB | **484 KB** (limit 500 KB) |
| Desktop script | 548 KB | 566 KB |
| Per frame | | 303 draw calls, 292,000 triangles |

**Over my own Stage 1 targets:** draw calls (150) and triangles (250,000) on desktop, because the mirror floor draws the scene a second time. Frame rate is unaffected on this Mac; a weaker laptop drops to the simpler light automatically, **which has not been tried on real weak hardware**.

## Screens checked (emulated)

| Size | What it shows |
| --- | --- |
| 1280 × 720, 1440 × 900, 1920 × 1080 | full scene |
| 820 × 1180, touch | 3D with simpler light, rooms moved closer |
| 390 × 844 phone | still picture, "View in 3D" button (tried: it works) |
| No graphics chip, data saver, no 3D | still picture; the first two may ask for 3D |
| Reduced motion | one still frame, no drift, no tilt |
| Light theme | universe stays dark, the rest of the page follows the theme |

## Checks

Types and style clean; **3,209** unit tests; **286** browser-test runs across Chromium, Firefox, WebKit and phone sizes (5 skipped by design); 0 known vulnerabilities in shipped packages. Eight times away from the page and back: geometry and texture counts constant, memory 17 to 19 MB. Drawing stops when the scene is scrolled away.

The sign-in keyboard test failed twice when the computer was very heavily loaded and passed on the rerun; it touches no code changed here.

## Existing things

Changed files: `hero-section.tsx`, `hero-copy.tsx`, `globals.css` (added block only), `tests/e2e/landing.spec.ts`. No database, authentication, room, player, chat or settings code changed. No migration and no new environment variable.

## Known issues

- One deprecation warning in the console from the 3D library (`THREE.Clock`).
- The site's tab title and sharing picture still use the old tagline.
- Rooms cannot be clicked yet (Stage 3).

## Not verified

A real phone, tablet or weak laptop; a fresh sign-in; a live room with two people on this build; long sessions.
