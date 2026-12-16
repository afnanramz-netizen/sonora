# Stage 4 report: interactive room exploration with real rooms

2026-12-16, local branch `stage-4-room-exploration` (from `main`). **Committed on that branch; not pushed, not live.** Stage 4 is **built and tested but not marked complete**: joining a real room with a real account has not been tried (section 12).

## 1. What was built

- The three 3D environments now hold **real rooms**: the public, open rooms from the same list the Rooms page uses. A room appears in the environment that fits it (section 4).
- **Hover** an environment: its name, a true status line ("2 rooms · 2 listening now", "No open rooms yet", "Sign in to see rooms") and the cursor word "Explore room".
- **Click** it: a preview of a real room with its name, category, music source, description, cover, host, members and capacity, who is listening, friends there, tags, and the other rooms in that environment.
- **Join room** runs the app's existing join. **Open room** appears instead for a room you are already in. A full room says so and has no Join.
- **Create your own room** opens the existing dialog; closing it returns to the scene.
- **Figures in the scene** are only people the list really names: the host, co-hosts and your friends in the room shown. An empty environment has no figures.
- **A guest** (not signed in) can read no rooms at all (the database refuses), so they see the labelled example scene and are asked to sign in.
- Each room answers the pointer in its own way: Electronic Pulse's rings and bars quicken, Acoustic Lounge warms and its covers come forward, Midnight Sessions takes the travelling light.

## 2. Components

| New | What |
| --- | --- |
| `src/features/universe/rooms/adapter.ts` | Pure rules: which environment a room goes in, who may be drawn, status lines, what the scene shows |
| `rooms/rooms-store.ts`, `hooks/use-universe-rooms.tsx` | Shared room data; loads it with the existing hook, only when signed in |
| `components/universe-viewer.tsx`, `viewer-signal.tsx` | The server tells the scene whether someone is signed in |
| `components/universe-slots.tsx` | Loads the preview and the custom cursor only when needed |

Changed: `room-panel.tsx` (rewritten as the real preview), `room-selector.tsx`, `preview-card.tsx`, `universe-stage.tsx`, `universe-cursor.tsx`, `hero-section.tsx`, the three room scenes, `social-universe.tsx`, `types.ts`, and tests.

## 3. Existing backend reused (nothing duplicated)

| Need | Existing piece |
| --- | --- |
| Room list | `useDiscover` hook → `GET /api/v1/rooms/discover` → `discoverRooms()` → database function `discover_rooms` |
| Join | `joinRoomAction` → database function `join_room` (checks login, privacy, closed, full) |
| Create | `CreateRoomButton` → the existing "Create a room" dialog → `createRoomAction` |
| Who is signed in | `getViewer()` on the server, the same check the header makes |
| Display | `RoomCover`, `SourceBadge`, `ActivityIndicators`, `TagChips`, `Avatar` |

No new API route, no new table, no service-role key, no direct database call from the universe (a test checks this).

## 4. Data used

From `discover_rooms` (tables `rooms`, `room_members`, `profiles`, `listening_sessions`, `room_events`, friendships and privacy settings behind it): id, name, description, category, tags, music source, cover, host (name, username, picture), member count, capacity, has space, am I a member, listening now, joined in the last day, co-hosts, friends there.

Environment rule (visual only, nothing stored): a telling tag wins (acoustic, jazz, lofi → Lounge; electronic, house, techno → Pulse; night, ambient → Midnight); otherwise Music and Focus → Midnight Sessions, Chill → Acoustic Lounge, Party and Gaming → Electronic Pulse.

**Not available from outside a room, so not shown:** the current track and its artwork, the full member list, who is online. The preview says "Playing: shown once you are inside". The floating covers remain labelled placeholders.

## 5. Migration

**None is required.** One optional migration is provided separately and **has not been run**:

`supabase/migrations/20261216100000_discover_block_filter.sql` (migration 22). Today the room list still shows a room whose host you blocked (or who blocked you), with their name and picture. This removes such rooms from your list. It changes one function and no data; rollback is next to it. Tested in an embedded database: the gap before, the fix after, unchanged columns, and an exact rollback. Some setup texts still say "21 migrations".

## 6 to 8. Preview, join and sign-in behaviour

| Situation | What happens |
| --- | --- |
| Guest opens an environment | "Sign in to see rooms" → `/login?next=/` (returns here); "Create your own room" → `/login?next=/rooms` |
| Signed in, room has space | Join room → server checks again → on success a notice and `/rooms/<id>` |
| Join refused (session ended, full, closed, gone, network) | The server's message is shown, nothing navigates, the list is asked again |
| Room full | "This room is full (20 of 20)", no Join; cursor says "Room unavailable" |
| Already a member | Open room → `/rooms/<id>` |
| No rooms in an environment | "No open rooms here yet" + Create your own room |
| List cannot be loaded | Says so, with Try again |
| Private or closed rooms | Never listed: the database leaves them out |

Dragging or clicking in 3D never joins: joining is only the button (a test counts server calls while exploring: zero).

**Freshness:** there is no live feed for rooms you have not joined. The list loads once, and again when you return to the tab after a minute, when you open a preview after 30 seconds, and after a refused join.

## 9. Screens

Desktop and laptop: full 3D with cursor. Tablet: tap a 3D room. Phone: still picture, tap an environment's name, the same preview in the page with a full-width Join. Keyboard: Enter opens, Tab reaches everything, Escape closes and returns focus. Reduced motion: no custom cursor, everything still works.

## 10. Performance

| Home page (lab, median of 5) | Stage 3 | Now |
| --- | --- | --- |
| Desktop blocked while loading | 55 ms | 139 ms (target 200) |
| Frame rate while moving | 60 | 60, none over 50 ms |
| Phone main content, slow 4G | 1.7 s | 1.7 s |
| Phone total download | 492 KB | 492 KB (limit 500) |

The preview (with join, cover and badges) and the custom cursor are loaded only when needed, so phones download neither until a preview is opened. A guest makes no room request; a signed-in visitor makes one. Eight visits away and back: geometry, texture and listener counts constant.

## 11. Tests run

| Check | Result |
| --- | --- |
| Types, style | clean |
| Unit and database tests | **3,246 passing** (was 3,224): room rules, store, preview words, migration 22, its rollback rehearsal |
| Browser tests | **206 passing** in Chromium; **304** across Chromium, Firefox and WebKit (5 skipped by design) |
| Acceptance run with real mouse movement | **43 of 43** Chromium, 39 of 39 WebKit, 38 of 38 Firefox |
| With the owner's real account on the local build (read only) | three environments say "No open rooms yet", no figures, Create dialog opens and closes back to the scene, no console errors |
| `npm audit` | 0 vulnerabilities |

**How rooms were tested without a test account:** the browser tests change the server's "guest" signal to "member" on its way to the browser and answer the room-list request with a fixed list. Everything else is the real app, including the join action, which really runs on the server and really refuses because nobody is signed in.

## 12. Not verified, and limits

- **A successful join of a real room has never been performed.** No public room exists in the database and creating one would write to the real account. The refusal path is proven; the success path is the existing action, unchanged.
- Real rooms were shown only from a stand-in list (the real account has none public). The real host picture and real cover were therefore never seen in the preview.
- Only public rooms appear. Your private rooms (all YouTube rooms are private) do not; "See your rooms" links to the Rooms page.
- Only the first 12 rooms of the list are used.
- No real phone, tablet or screen reader.
- A blocked host is still listed until migration 22 is run.
- The three reference pictures of this stage were used for mood only; no interior was rebuilt to match them.

## 13. Screenshots

The room pictures use the stand-in list ("Test Host", "Late Shift"): they are not real people or rooms.

| | |
| --- | --- |
| Guest hovering an environment | ![](screenshots/stage4-desktop-guest.jpg) |
| A room preview | ![](screenshots/stage4-desktop-room-preview.jpg) |
| A full room | ![](screenshots/stage4-desktop-full-room.jpg) |
| Phone | ![](screenshots/stage4-phone-room-preview.jpg) |
