# Camera journey and scrolling

Stage 1 design. The numbers are a first layout to be tuned in Stage 2.

## How scrolling works (without taking it over)

The page is an ordinary page with ordinary sections. Behind it sits **one** canvas that stays in view. Scrolling moves the page as usual; the app only *reads* how far you are and moves the camera to match. No wheel capture, no locked sections, no snapping. Scroll bar, keyboard, trackpad, "find in page" and links to a section all behave normally.

Each station owns one slice of the page: the camera **rests** while its text is being read, then **travels** to the next. `station` is the slice you are in (0 to 6) and `local` is how far through it you are (0 to 1).

```
t      = station + smoothstep(clamp((local - 0.3) / 0.7, 0, 1))   // rest for the first 30%, then ease across
camera = spline(t)                                                 // centripetal Catmull-Rom through the stations
shown  = damp(shown, camera, halfLife = 180 ms)                    // never jumps, never lags noticeably
```

## World layout (units ≈ metres; a room is about 6 across)

| Thing | Position (x, y, z) |
| --- | --- |
| Room A, Midnight Sessions | (−7, 0, 0) |
| Room B, Electronic Pulse | (6, 1.5, −6) |
| Room C, Acoustic Lounge | (1, −2.5, −13) |
| Discover gallery | (18, 0, −16) |
| Connections field | (0, −1, −24) |
| Library wall | (−18, 0, −24) |
| Closing sphere | (0, 1, −8), shown only at the end |

## The seven stations

| # | Station | Camera position | Looks at | Lens (vertical field of view) | What happens |
| --- | --- | --- | --- | --- | --- |
| 1 | **The universe** | (0, 6, 26) | (0, 0, −4) | 35 mm (38°) | Three rooms float at different depths; slow drift |
| 2 | **Featured room** | (−4.5, 2.2, 9) | (−7, 0.4, 0) | 50 mm (27°) | Room A comes forward; its figures appear |
| 3 | **Inside a room** | (9, 5, 1) | (6, 1.2, −6) | 35 mm (38°) | Looking down into Room B: the circle, the core, the trails |
| 4 | **Discover** | (15, 1.4, −4) | (18, 1, −16) | 50 mm (27°) | A curved gallery of SONORA's own abstract sleeves |
| 5 | **Friends and connections** | (3, 8, −13) | (0, −1, −24) | 35 mm (38°) | Figures joined by light trails |
| 6 | **Your library** | (−15, 1.3, −14) | (−18, 1, −24) | 70 mm (20°) | A lit shelf wall, quiet and close |
| 7 | **The soundscape** | (0, 3, 30) | (0, 1, −8) | 24 mm (53°) | Pull back: everything, around the sphere and its ring |

Longer lens when the subject is one thing (calm, little distortion), wider lens when the subject is the whole.

## Transitions and visibility

- A station's objects are **mounted** when the camera is within one station of it, **visible** from 70% of the travel towards it, and **released** when two stations away.
- Things that enter rise 0.6 units and fade in over the last third of the travel. Nothing spins to arrive.
- Fog hides the far stations, so loading happens out of sight.
- While the camera is moving fast, particles and orbit motion pause.

## Controls and escape

- A small station list at the side (real links to sections) jumps anywhere and shows where you are.
- "Skip to rooms" is the first focusable item after the header.
- **Reduced motion:** no travel. The camera cuts to each station with a 120 ms cross-fade; no parallax, orbit or particle motion.
- **Phones:** no live camera by default. Each station is a rendered still with light depth on scroll ([PERFORMANCE_AND_RESPONSIVENESS.md](PERFORMANCE_AND_RESPONSIVENESS.md)).

## Public page and signed-in app are different

Stations 4 to 6 (discover, friends, library) are **signed-in areas**. On the public page they are labelled illustrations of what SONORA does, with no names, no counts and no real albums. Inside the app they can later show your own data.

## Mouse

| Behaviour | Limit |
| --- | --- |
| Camera parallax | at most ±3° sideways, ±1.3° up and down, damped (as built in Stage 3) |
| Turn a room | horizontal drag on the room only, ±30°, eases back. Vertical drag always scrolls the page |
| Room hover | room moves 0.6 units toward you in 450 ms; key light +35%; figures grow 8%; panel appears |
| Magnetic buttons | at most 6 px pull, within 48 px, main actions only |
| Cursor | **changed in Stage 3 to your brief:** its own dot and following ring, replacing the system pointer only over the universe. Words: Explore, Preview or View profile, Discover, Drag to rotate, Join room. Mouse devices only; off with reduced motion, high contrast or forced colours |

Every hover has the same result on **keyboard focus** and on **tap**.
