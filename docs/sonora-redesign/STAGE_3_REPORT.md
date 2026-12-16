# Stage 3 report: mouse interaction

2026-12-16, branch `redesign-universe`, on top of Stage 2. **Committed on that branch; not merged, not live.**

## What you can do now

| With | Action | Result |
| --- | --- | --- |
| Mouse | point at a room | it rises toward you and grows a little, a light moves to it, ripples cross its floor, its listeners and path brighten, a card names it |
| | drag a room sideways | it turns (limited), keeps turning briefly after a flick, and faces forward again when left alone |
| | click a room | it opens: a panel, a broken ring of light round its floor, and the view leans toward it |
| | point at a listener | it steps forward and brightens, its line to the centre lights up, a small preview appears |
| | point at a cover | it tilts toward the pointer, grows and catches the light; click goes to Discover |
| | point at or drag the music core | waves surge on click; it spins when dragged |
| | move anywhere over the scene | the view shifts a few degrees; motes move out of the pointer's way |
| Buttons | come close | they lean up to 6 px toward the pointer |
| Keyboard | Tab to a room, Enter | same panel; arrows turn, Home resets, Escape closes; listener places are buttons |
| Touch | tap a room, swipe sideways | opens, turns; a vertical swipe still scrolls the page |

**Cursor:** a dot exactly at the mouse, a thin silver ring that follows, a short trail, and a word (Explore, Preview, Discover, Drag to rotate, Join room). It replaces the system pointer **only over the universe**; elsewhere the normal pointer is back, so nothing sits over a video player. It is off for touch, reduced motion, high contrast and forced colours.

## Where it differs from the brief, and why

| Brief | Built | Why |
| --- | --- | --- |
| Avatar label "VIEW PROFILE" | "PREVIEW" for the example figures | there is no profile behind a placeholder. "View profile" and the link appear for a person with a username (tested, not yet fed real data) |
| Button label "JOIN ROOM" | only on "Find a room to join", which opens the real Rooms page | example rooms cannot be joined, and nothing pretends to |
| Album click opens a track or album | opens Discover | the covers are placeholders with no track |
| GSAP | not added | the existing tools cover it |

## New and changed

New: `src/features/universe/interaction/` (picking, rotation, shared state, magnetic), `hooks/` (interaction, pointer, magnetic, enhancements), `components/` (cursor, room buttons, room panel, preview card); `interaction-manager.tsx`, `pointer.ts`, `rooms/room-node.tsx`; tests `universe-interaction.test.ts`.

Changed: camera, canvas, rooms' shared pieces, listeners (headphones, lines, hover), covers (glass case), particles (shader), connection paths, music core, hero section, `landing-actions.tsx`, `globals.css` (cursor styles). Also `reveal.tsx` and `fade-in.tsx`: an older mismatch between server and browser for reduced-motion visitors, found while testing, is fixed.

No database, sign-in, room, player or chat code changed. No new package.

## Tested

- Mouse: **39 of 39** checks in Chromium, Firefox and WebKit, with real mouse movement.
- Keyboard, touch (emulated tablet and phone), reduced motion, existing navigation: **26 of 26** (Chromium).
- **3,224** unit tests; **198** browser tests; **291 of 292** across all engines. The one failure is a sign-in keyboard test in WebKit that passes alone and failed occasionally before the redesign.
- 30 visits away and back: listeners, textures and geometry counts constant; memory levels off near 22 MB.

## Speed (lab, this computer, median of 5)

| Home page | Stage 2 | Now |
| --- | --- | --- |
| Desktop: blocked while loading | 170 ms | 55 ms |
| Frame rate while moving and dragging | 60 | 60, none over 50 ms |
| Phone, slow 4G: main content | 1.7 s | 1.7 s |
| Phone: total download | 484 KB | **492 KB (limit 500, little room left)** |

The faster blocked time may partly be a quieter computer.

## Known limits

- Figures and covers are placeholders; there are no real people, tracks or profiles in the universe yet.
- The system pointer is hidden over the universe. Someone using an enlarged system pointer loses it there; say if you would rather keep it and show only the ring.
- With several things overlapping, the small one in front wins; very small covers need a steady hand.
- The phone budget is nearly full.

## Not verified

A real touch device, trackpad or screen reader; a weak laptop; a fresh sign-in; a live room.

## Remaining for Stage 4

Real rooms and people through the same data shapes, what each viewer may see (the two privacy questions in the roadmap), Join for real rooms, and a room exploration view.
