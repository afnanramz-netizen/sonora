# Stage 6 report: Discover, Friends and Library as three connected places

2026-12-16, local branch `stage-6-destinations` (on top of Stage 5). **Not committed, not pushed, not live.** Stage 6 is **built, tested, and seen working on the three real pages (look only), but not marked complete**: the Friends ring has never been seen with real friends (the account used has none), and no real phone, tablet or screen reader was used (section 10).

The Stage 7 brief arrived while Stage 6's last checks were running. Stage 6 was finished and checked on its own first; everything in this report was measured **before** any Stage 7 code was written, except where a line says otherwise.

## 1. What was built

Each of the three signed-in pages now opens with a **band showing that page's own place in the universe**, directly under the page heading. The page itself (search, results, friend lists, requests, tabs, playlists, the player) is unchanged underneath.

| Page | Place | What is real in it | What you can do in it |
| --- | --- | --- | --- |
| `/discover` | **A music gallery**: four tall gateway pylons with warm light strips, five lit panels on an arc, a dark sphere banded by a moving wave | Nothing is claimed: the panels are SONORA's own abstract patterns, not tracks | Click the sphere: the cursor goes into the page's search box. Click a panel: the page scrolls to the results below |
| `/friends` | **A ring of people** round a small chrome core | The figures are **your real friends** from the page's own data, in the page's order, eight at most. The caption counts all friends and waiting requests | Point at a figure: name and @username. Click: their profile. Click the core: the page's own "Add a friend" form opens |
| `/library` | **A curved wall of five shelves** | One shelf for each real section of the page (Liked songs, Recently played, Playlists, Albums, Artists). The open one glows | Click a shelf: the page switches to that section, exactly as its tab does |

Each band also carries three small links, **Discover · Friends · Library**, with the current one marked, so the three places point at each other.

## 2. What was deliberately not done, and why

- **No search results, tracks, playlists or artwork in 3D.** Spotify's rules forbid tilting, cropping or overlaying its artwork, and the page's real list already shows results properly. The gallery is architecture; the real music stays in the page below it.
- **No "online" or "listening now" on friends.** The Friends page does not have that information (only the Feed page reads who is listening). Nothing was invented and no new request was added to fetch it.
- **No counts on the library shelves.** The page loads one section at a time, so the number of items in the other four is not known. Shelves look the same full or empty; only the open one is marked.
- **No rebuilt search, friends or library features.** The band calls the page's existing actions (focus the search box, open the add-friend form, switch the tab). It adds no database call, no request and no realtime connection (a unit test checks this).

## 3. Components

| File | What it is |
| --- | --- |
| `src/features/universe/destinations/destination-stage.tsx` | **new** The band: device tier, lazy 3D, pause button, "View in 3D" on phones, links between the three places, the hint line |
| `src/features/universe/destinations/destination-data.ts` | **new** Real friends to figures (eight at most), the friends caption, the two Discover actions |
| `src/components/three/universe/destination-scene.tsx` | **new** The three scenes: gallery, ring, shelves |
| `friends-view.tsx`, `library-home.tsx`, `search-home.tsx` | one band added under each page heading; nothing else changed |
| `interaction/targets.ts`, `preview-card.tsx` | a new thing to point at: a shelf |
| `interaction/store.ts` | a place may be turned only a little (0.4 radians), so its panels keep facing you |
| `artwork/floating-album.tsx`, `textures.ts` | panels without the word "placeholder" for the gallery; **fix:** a cover's pointing area now stays still while the cover lifts, so a hovered cover can no longer flicker (this also steadies the covers on the home page) |
| `universe-canvas.tsx`, `layout.ts` | the canvas can draw a destination; its framing |
| `tests/unit/destinations.test.ts` | **new** 9 tests |

Reused from earlier stages without change: the canvas, camera, lighting, materials, figures, pointer system, device tiers, error boundary.

## 4. Screens and fallbacks

| Device | What it gets |
| --- | --- |
| Desktop with a mouse | Full 3D band, 336 px tall, scene at the right, words at the left |
| Tablet (touch) | Simpler 3D without being asked; first tap shows what a thing is, second tap does it |
| Phone | A slim 64 px strip with the caption and **View in 3D**; no 3D code is loaded until asked. Asked: a 256 px band, words under the scene |
| Reduced motion | One still 3D picture, no pause button needed |
| No graphics chip, data saver, 3D failure | The band stays as a quiet dark backdrop with its caption and links; the page works as before |
| Keyboard and screen readers | The 3D is decoration to them. Everything it does is on the page as an ordinary control (search box, Add friend button, tabs, friend list); the three links in the band are real links |

## 5. Performance (Chromium, this computer, production build)

| Scene | Draw calls | Triangles | Frame rate | Geometries and textures before → after about 20 s of pointing, clicking and pausing | Frames drawn while scrolled off screen |
| --- | --- | --- | --- | --- | --- |
| Discover | 56 | 18,718 | 60 | 57 → 57, 29 → 29 | 0 |
| Friends (5 figures) | 31 | 22,592 | 60 | 29 → 29, 19 → 19 | 0 |
| Library | 57 | 5,778 | 60 | 58 → 58, 19 → 19 | 0 |

No new package. The 3D code is the same lazy download the room page already uses; a phone that never asks for 3D never downloads it.

## 6. Tests

| Check | Result |
| --- | --- |
| Type check, lint | clean |
| Unit and database tests | **3,265 passed** (138 files; 9 new) |
| Browser tests, Chromium (`npm run e2e`) | **206 passed** |
| Package audit | 0 vulnerabilities |
| Production build | succeeds |
| Stage 6 acceptance script on a temporary test page, production build | **21/21 Chromium, 21/21 WebKit, 20/20 Firefox** (Firefox cannot emulate the tablet check); no console errors |
| The cross-browser suite (`npm run e2e:cross`: Firefox and Safari's engine, desktop and phone size) | **314 passed**, 10 skipped by design. Run at the end of Stage 7, on Stage 6 and 7 together (see the [Stage 7 report](STAGE_7_REPORT.md)) |

The temporary test page (stand-in friends with made-up names) existed only on this computer and was deleted before the full checks; it is not in the project.

## 7. The three real pages (your account, local production build, look only)

| Page | What was seen |
| --- | --- |
| `/friends` | 3D band 1.6 s after loading. **0 figures, caption "No friends yet"**, matching the page (0 friends). Pointing at the core showed "Add a friend"; clicking it opened the page's own form, which was closed with Cancel. **Nothing was typed or sent.** |
| `/discover` | 3D band 1.5 s after loading. Clicking the sphere put the cursor in the search box (empty; nothing was searched). Pointing at a panel showed "See what is below". |
| `/library` | 3D band 1.6 s after loading, "Liked songs" marked. Clicking the fourth shelf switched the page to **Albums**; caption, shelf and tab all agreed. |

No console errors on any of the three. On the very first visit in that browser pane the band took noticeably longer to switch from backdrop to 3D (over 14 s once); on every reload after that it took about 1.6 s. The pane may have been in the background at the time; it could not be reproduced.

## 8. Acceptance, by theme

| Theme | State |
| --- | --- |
| Three distinct places, one visual language | built; **how they look is your judgement** |
| Real data only; nothing fabricated | checked (unit tests and by reading the pages) |
| Discover search, results and track actions still work | page code untouched; browser tests pass; search itself **not exercised** on the real account |
| Friends: real profiles, requests through existing functions, privacy | figures come from the page's own friend list; the add form is the existing one; **never seen with real friends** |
| Library: sections, playlists, existing management | sections switch from the shelves; playlist management untouched and **not exercised** |
| Connected navigation; one pointer system | the three links; the Stage 3 pointer system reused (no custom cursor on these pages, as on the room page) |
| Responsive, reduced motion, 3D fallback | checked by emulation |
| Performance, no leaks | measured in Chromium |
| No console errors; lint, types, build | checked |

## 9. Screenshots (the Friends picture uses stand-in names from the temporary test page, not real people)

- ![Discover](screenshots/stage6-discover-desktop.jpg)
- ![Friends](screenshots/stage6-friends-desktop.jpg)
- ![Library, Playlists open](screenshots/stage6-library-desktop.jpg)
- ![Tablet](screenshots/stage6-tablet.jpg)
- ![Phone, strip](screenshots/stage6-phone-strip.jpg)
- ![Phone, 3D asked for](screenshots/stage6-phone-3d.jpg)

## 10. Not verified, and limits

- **Real friends in the ring**: the account has no friends, so real figures, their names on hover and the jump to a real profile were only seen with stand-in data.
- **Searching, playing, liking, playlists** on the real account: not pressed (they write or play; their code did not change).
- **A real phone, tablet, trackpad or screen reader**: not tried. Emulation only.
- **Light theme**: the band stays dark in both themes, like the room header. Deliberate, but your call.
- **Memory** was measured in Chromium only.
- The 3D things in the band cannot be reached with the keyboard; the same actions are ordinary controls on the page.
- Earlier open items still stand (migrations 21 and 22 not run live, no real two-person test, Stages 4 and 5 not pushed).
