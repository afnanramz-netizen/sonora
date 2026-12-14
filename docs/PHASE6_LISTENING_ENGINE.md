# SONORA: Phase 6, the real-time listening engine

**Status:** **approved by the owner on 2026-12-14**, published as commit `aada9ed`, with a phone-menu bug fix as `2d0a12e` (section 7). Approval is the owner's decision; some live checks are still unconfirmed (section 5 and 7). You ran migration 8 on the live Supabase project on 2026-12-14 ("Success. No rows returned"); afterwards I confirmed in the dashboard, read-only, that the six new functions exist and that `room_queue_items.sort_key` and `room_playback_state.repeat_mode` exist. Not checked live: function permissions, the triggers' behaviour, and anything with real rooms (the live queue table is empty, so the backfill had nothing to number). The things only a second real account (and real browsers) can prove are listed in section 5, not hidden.

**Numbering note.** In `DEVELOPMENT_PROGRESS.md` the original plan called Rooms "Phase 6" and "Licensed music and synchronized playback" "Phase 10". This brief calls the real-time listening work "Phase 6". The progress table has a new row for it; the old numbering is not rewritten.

---

## 1. What the inspection found (before any code was written)

Phases 1 to 5 and the music-discovery phases already built most of what this brief describes. Nothing below was rebuilt; section 2 is what this phase added.

| Brief section | What already existed |
| --- | --- |
| 3. Music player | The personal player bar: play and pause, previous and next, seek, volume, mute, shuffle, repeat, title, artist, artwork, times, loading and error states. |
| 4. Search and discovery | Search for songs, artists and albums on YouTube and Spotify; artwork and metadata; add to a room queue, add to a playlist, like. Only real results from the providers are ever shown. |
| 5. Synchronized listening (engine) | One shared playback state per YouTube room: current queue item, playing or paused, position, **server-time anchor**, **revision number**. Only the host and moderators write it, with a revision check (a stale press is refused, never merged). A clock-offset measurement, a "follow the host" plan with drift correction, a private Realtime channel with presence, and a safety-net re-read. |
| 6. Shared queue | `room_queue_items`: add (link, search, "Add to a room"), who added each song, remove (own, or anyone's for host and moderators), next. |
| 7. Likes and playlists | Likes, recently played, playlists (create, rename, delete, add, remove, cover, counts), in Supabase under row-level security. |
| 8. Room experience | Cover, avatars with online dots, "N here now", host label, live badge, activity list, YouTube player with a "Follow the host" consent switch. |
| 9. Database and security | RLS on everything above; private Realtime channels with a membership policy; no service-role key in browser code. |

**Fixed by the providers' own rules** (agreed earlier, see `MUSIC_SOURCES.md`; unchanged by this phase):

- **Spotify rooms cannot be synchronized.** Spotify's Developer Policy bans webcasting one source to several listeners. A Spotify room shares a queue; each member listens on their own Premium account. The brief asks for exactly this fallback ("explain the limitation and implement only the permitted experience").
- **YouTube rooms are coordinated, not forced.** Each member's own visible, unmodified YouTube player is steered only after that member switches "Follow the host" on. YouTube forbids hidden or audio-only playback.
- **SONORA Music has no audio.** No licensed tracks exist, so it stays "coming soon". No unlicensed audio is used.

---

## 2. What this phase added

| # | Gap found | What was built |
| --- | --- | --- |
| G1 | No "now playing" card in the room | **Now playing card** (`now-playing-card.tsx`): artwork, title, channel, who added it, a progress bar with elapsed and total time that moves on its own between updates (worked out from the server-anchored state, not read from a player), buffering and "syncing clock" badges. Everyone gets volume and mute for their own browser. |
| G2 | No previous, repeat or shuffle in the room | **Previous** (restarts the song if it has played more than 3 seconds, otherwise goes back one), **repeat** (off, whole queue, one song, shared by everyone), and **Shuffle upcoming** in the queue. |
| G3 | Queue could not be reordered | **Move up and down** for the host and moderators, backed by a database order key and one function that applies one reorder at a time per room. |
| G4 | End of a song only moved the room on | A new **`advance`** command: the song that ended is named, so repeat-one replays it, repeat-all wraps to the top, and a late or doubled report about a song the room already left changes nothing. |
| G5 | No song-change notification | A **toast** for members when someone else changes the song, and a **"Ana started Big Buck Bunny"** line in the activity list (written by the database, so it cannot be forged; the title is looked up live, never stored). |
| G6 | No "Reconnecting" state | The badge now says **"Connection lost. Reconnecting…"** when a connection that worked drops, and falls back to "Refreshing every few seconds" after 15 seconds. The page re-reads the room every 3 seconds meanwhile. |
| G7 | No visualization | **Decorative level bars** that move while the room plays and rest when paused. They are **not** a reading of the sound: a page cannot read the audio of YouTube's player. They are hidden from screen readers and stop under "reduce motion". |
| G8 | Like and playlist missing on room songs | **Like and add-to-playlist** on the current song and on every queue row (the existing buttons, so the same rules and the same private storage apply). |
| G9 | No test of two listeners converging | A **deterministic two-listener simulation** (section 4). |

### Decisions

1. **Queue order is a database order key (`sort_key`), not the time added.** Time added cannot be changed, and a member cannot set it, which is why it was safe before. A reorder needs something changeable that members still cannot write. New songs get "last + 1024" from a trigger (a value sent by the browser is ignored, and the browser has no grant to write the column). A reorder renumbers only what changed.
2. **One reorder at a time per room.** The function takes a per-room lock (`pg_advisory_xact_lock`) and works on the order as it is when the lock is granted. Two people moving songs at once both take effect, in turn; nothing is lost or doubled. "Move after this song" is relative to a neighbour, so a stale button still does something sensible.
3. **Only the host and moderators reorder or shuffle.** The brief says "when authorized". Members can still add, and remove their own songs.
4. **"Shuffle upcoming" is a one-time action, not a mode.** It mixes only the songs after the current one; songs already played, and the current one, stay where they are. A persistent shuffle mode would make the shared queue order mean different things to different people.
5. **Repeat is part of the shared, revision-checked playback state** (`repeat_mode`), so every listener sees the same mode and a stale press is refused like any other.
6. **Volume and mute are per browser.** Nobody can change another person's volume; the room's state does not include it.
7. **Live message only when needed.** Songs added or removed already broadcast through the Phase 5 trigger; migration 8 sends one `queue_changed` message **only when an order really changes**. Nothing is broadcast continuously, and a position is never streamed (it is calculated from the anchor).
8. **Who moves the room on when a song ends:** a host or moderator whose player is following the room (as before, now through `advance`).
9. **Spotify rooms are unchanged** apart from reorder and shuffle in the shared queue.

### Files

**Created:** `supabase/migrations/20261214180000_listening_engine.sql` (migration 8); `src/features/live-rooms/components/now-playing-card.tsx` and `audio-bars.tsx`; `src/features/live-rooms/hooks/live-status.ts` and `use-song-change.ts`; `tests/db/listening-engine-migration.test.ts`; `tests/unit/music-room-playback.test.ts`, `room-listening-simulation.test.ts`, `rooms-live-status.test.ts`.

**Modified:** `src/lib/music/sources/playback-commands.ts` (commands `previous`, `advance`, `repeat`; repeat modes); `src/lib/rooms/types.ts`, `mappers.ts`, `mappers-social.ts`, `queries.ts`, `failures.ts`; `src/lib/validation/rooms.ts`; `src/features/live-rooms/actions.ts` (new `moveQueueItemAction` and `shuffleQueueAction`; repeat and order in `playbackCommandAction`); `src/features/live-rooms/components/youtube-room.tsx`, `queue-panel.tsx`, `live-room-view.tsx`, `activity-panel.tsx`; `src/features/live-rooms/hooks/use-room-live.ts`; `src/app/globals.css` (the level bars); `tests/db/harness.ts`, `tests/db/realtime-stub.sql`, `tests/unit/rooms-merge.test.ts`; and the docs `DATABASE_SCHEMA.md`, `API_CONTRACTS.md`, `SECURITY_PLAN.md`, `DEVELOPMENT_PROGRESS.md`.

The temporary sample-data page used for the browser checks was **deleted** (nothing refers to it).

### Migration 8, and the order things must happen in

`supabase/migrations/20261214180000_listening_engine.sql`. Safe to run twice. It adds:

- `room_queue_items.sort_key` (numbered from the existing order on first run), an index, and a trigger that appends new songs;
- `move_room_queue_item(room, item, after)` and `shuffle_room_queue(room)` (host and moderators, open rooms, one change at a time per room), plus two internal helpers the browser cannot call;
- `room_playback_state.repeat_mode` (`off`, `all`, `one`) and a column permission so managers can change it through the existing revision-checked update;
- a new activity kind `track_started` and a trigger that writes it when the loaded song changes.

**Order matters.** The new app code reads `sort_key` and `repeat_mode`. So:

1. Run migration 8 in the Supabase SQL Editor **first**.
2. Only then publish the app code.

Old app code keeps working against the new database. The reverse (new code, old database) breaks the room page. **You have now run it on the live project, so the app code is the next step** (it waits for your approval). I never ran it myself.

**Realtime configuration changes:** none to the project settings. The new message is sent with Supabase's `realtime.send` on the same private channel (`room:<id>`), so the existing "members receive their room's messages" policy covers it (read from the policy; not tried live). The page's channel handler already re-reads the room on any message it does not recognise.

---

## 3. Provider status, environment, credentials

- **YouTube:** coordinated playback, as above. Needs the existing `YOUTUBE_API_KEY` for titles and thumbnails (without it rows fall back to the video id or a typed title).
- **Spotify:** shared queue only; each member plays on their own Premium account. Needs the existing Spotify client id and redirect settings. Friends must be added under "Users and access" in Spotify's dashboard while the app is in development mode (your step, still open).
- **SONORA Music:** coming soon. No audio, no credentials.
- **New environment variables: none.** Nothing was added to `.env.local`, docs or code.

---

## 4. Tests and results

Final run: **50 test files, 1,211 tests, all passing** (before this phase: 46 files, 1,133). 78 are new. Also clean: `tsc --noEmit`, `eslint src tests --max-warnings=0`, `npm run build` (exit 0).

| New file | Tests | What it proves |
| --- | --- | --- |
| `tests/db/listening-engine-migration.test.ts` | 30 | In an embedded Postgres with migrations 1 to 8: runs twice without harm; existing queues keep their order when upgraded (including songs added "out of order"); new songs go last and the browser cannot write the order; move to front, middle, end; host and moderator may, member and outsider may not; closed rooms refuse; a song from another room is refused; two moves in turn keep every song once; shuffle keeps played and current songs in place and loses none; repeat is revision-checked and only for managers; the "started a song" line is written once per change of song and never for pause, seek, repeat or removal; members see it and outsiders see nothing; anonymous users cannot call the new functions; one live message per real change and none for a no-op. |
| `tests/unit/music-room-playback.test.ts` | 24 | Previous (3-second rule), advance (repeat off, all, one; stale reports ignored), repeat, next with repeat, and that every change raises the revision by exactly one. |
| `tests/unit/room-listening-simulation.test.ts` | 18 | Three listeners with clocks 5 s ahead and 3 s behind and delays up to 600 ms: same song and place after play, over a long stretch, after pause, resume, seek (also while paused), next and previous; a late joiner (also into a paused room); a listener who drops and returns after the host did many things; a listener who is not following is left alone; stale or repeated messages never move a revision backwards; two simultaneous presses leave exactly one change and everyone agreeing; repeat one song loops; repeat all wraps; the repeat mode reaches everyone. |
| `tests/unit/rooms-live-status.test.ts` | 6 | The connection states and which re-read speed applies. |

**The tests were checked for being able to fail.** I broke the real code on purpose and confirmed the tests caught it. In the migration: manager check removed, move landing one place early, shuffle not keeping the current song, event logged on every update, wrong-way backfill. In the sync code: a stale message replacing a newer one, clock offset ignored, repeat-one ignored, drift never corrected, paused listeners never moved. One breakage (paused listeners not moved to a new place) got past the first version of the simulation; two scenarios were added and it is now caught. Every file was restored afterwards.

**Limits of these tests.** The database tests run in an embedded Postgres with a stand-in for Realtime, not on Supabase. The simulation uses a small model of YouTube's player, so it proves the logic converges, not that real players do. In the simulation the "server" mirrors `playbackCommandAction`'s revision check; the action itself is not run.

**Browser checks** (the browser pane, made-up data): the Now playing card driven by the real command rules (play, next, previous, pause, seek by keyboard, repeat, volume; host and member views), and the whole room screen with YouTube's real player loading ("Player: Ready", "Clock synced"), real titles and thumbnails, reorder arrows, and activity lines with titles. Checked at 375, 800 and 1360 pixels wide. Found and fixed: the "In the room" badge clipped on phones, and cramped queue rows on phones. No sideways scrolling at 375.

The browser pane was already signed in (song details loaded, which needs a sign-in). I pressed one server button there ("Move down" on a made-up room); it was refused by input checking before reaching the database ("Some fields are invalid"), because the made-up ids are not real ids. I did **not** press like or add-to-playlist.

### Your 12 checks, honestly

| # | Check | Result |
| --- | --- | --- |
| 1 | Both users can enter the same room | **Not tested live** (needs a second account). Joining and seating are covered by the Phase 5 database tests, unchanged here. |
| 2 | Host can start playback | Command rules, the database write and the control surface tested; **not tried in a real room with a real player**. |
| 3 | Playback synchronization works | **Logic tested** by the simulation; **real players on two machines not tested.** |
| 4 | Pause and resume synchronize | Same: simulation, not real players. |
| 5 | Track skipping synchronizes | Same. |
| 6 | Queue updates reach all participants | The database sends the message and the page re-reads on it (tested up to the message); **not seen arriving in a second browser.** |
| 7 | Room membership updates correctly | Unchanged from Phase 5 (database-tested); not tried live. |
| 8 | Likes persist after refreshing | The existing like button is now on room songs; the storage is the existing, database-tested one. **I did not click it**, so as not to change your real data. |
| 9 | Playlists persist after refreshing | Same. |
| 10 | Unauthorized users cannot access private data | Tested in the database (outsiders and anonymous users get nothing from the new functions, events or order key). Phase 5's live checks (401 and 403) still stand. |
| 11 | Reconnection restores the correct room state | **Logic tested** (the simulation's drop-and-return case; the status rules). The real Realtime reconnect was **not** tested. |
| 12 | Mobile and desktop layouts | Checked at 375, 800 and 1360 pixels. |

---

## 5. Known limitations

- **No real-world sync proof.** The simulation proves the logic; how well two real YouTube players on real networks stay together has not been measured. A gap under about a second is left alone by design (YouTube cannot change speed, so small drift is not "nudged").
- **A finished song only moves the room on if a host or moderator has the room open and is following.** If none does, it waits until one comes back or someone presses next.
- **Browsers that block autoplay** need the member to press play once inside the player; the page says so.
- **The player must stay on screen** (YouTube's rule). Since the Phase 7 addition "keeping the room going", scrolling away no longer pauses it: the video moves into a small floating window that is always on screen. Only a hidden browser tab pauses it. See `PHASE7_VOICE_CHAT.md`, section 9.
- **The visualizer is decorative**, not an analysis of the sound.
- **Each keyboard step on the seek slider is one command** to the room (as in the personal player); holding a key sends several.
- **Spotify rooms never synchronize.** By Spotify's rules.
- **Reorder and shuffle are for the host and moderators only.**

## 6. Remaining issues and what I need from you

- ~~Run migration 8~~ done by you on 2026-12-14. ~~Publishing the app code~~ done (`aada9ed`, `2d0a12e`).
- The rest of your two-account test of the 12 checks (see section 7 for what has been seen so far); I cannot create or sign in as a second account.
- Still open from before: deleting the duplicate Vercel project `sonora`, and the Spotify friends list.

---

## 7. After the launch (2026-12-14)

**Seen live in the database** (read-only) after you started using the YouTube room "Phase 6 test": your brother's account joined and you made it a moderator; "started a song" lines were written for three song starts; the shared playback state reached revision 13 (pause, resume from the same place, play); `repeat_mode` exists and is `off`.

**A bug found by real use, and fixed (`2d0a12e`).** On a phone, the menu's "Sign in" and "Get started" loaded the next page but nothing on it could be tapped. The menu is a native modal dialog; its delayed close was cancelled when Next.js hid the page being left (`cacheComponents` keeps it mounted but pauses its effects), so the dialog stayed open in a page nobody could see, and an open modal blocks the whole document. It was reproduced on the live site, then fixed with a small guard (`use-release-dialog.ts`, used by the menu and the pop-up component) and checked old code against new code on the same server. Phones and touch devices also now keep the still headphones picture instead of loading the 3D scene (phone code 1.8 MB to 0.8 MB). The bug was not in Phase 6's own code; it was older, and Phase 6 testing is what exposed it.

**Still not confirmed live:** the second account hearing the music in step (checks 3 to 5), the queue reaching the second account (6), likes and playlists after a refresh (8, 9), and a real reconnect (11). The room's shared state was playing at last look; on a phone the member must also switch "Follow the host" on and tap play inside the video once (phones will not start sound by themselves).
