# SONORA: Music discovery and personal library

Status: **Phases A (real search), B (liked songs, Library, recently played), D (SONORA's own player and queue), E (artist and album pages, saved albums, followed artists) and F (listening-room integration) approved on 2026-12-13. Phase C (playlists) is built and waiting for your approval. Phase G (hardening, signed-out checks, privacy review, final report) was done on 2026-12-13 and is waiting for your approval; its live two-account test is NOT done (section 13 says why and gives you the script). Everything after the first commit (49ae623) is uncommitted.**

This file records what was built, the provider rules it follows, and what is still missing. Provider rules were read from the providers' own pages in December 2026 and must be re-checked before launch; the pages are listed in [MUSIC_SOURCES.md](MUSIC_SOURCES.md).

## 1. The phases

| Phase | What | Status |
| --- | --- | --- |
| A | Real search over SONORA ("coming soon"), Spotify and YouTube; filters; recent searches; open-in-provider links; Discover is real | **Approved** |
| B | Migration 3 (you run it); liked songs; real Library; recently played | **Approved** (migration 3 not yet run) |
| C | Migration 4 (you run it); playlists: private / link-only / public, reorder, duplicate, share links, mixed providers | **Built, waiting for approval** |
| D | Provider-aware persistent player and personal queue (no migration) | **Approved** |
| E | Migration 5 (you run it); artist and album pages, saved albums, followed artists | **Approved** (migration 5 not yet run) |
| F | Listening-room integration: "Add to a room" from any song or album, "Find songs" inside a room (no migration) | **Built, waiting for approval** |
| G | Hardening, signed-out checks, privacy review, final report (live two-account test is yours to run) | **Done, waiting for approval** |

## 2. What Phase A does

- `/discover` is a search page. One box, four tabs (Songs, Artists, Albums, Playlists) and four source filters (All, SONORA, Spotify, YouTube). Typing waits 600 ms after the last key before searching; Enter or a recent-search chip searches at once. The address (`?q=&type=&source=`) always reflects the search, so it can be shared and Refresh and Back work.
- **All** shows three labelled sections (Spotify, YouTube, SONORA), each previewing 5 results with "See all". A single source shows a full list with "Load more". Each source keeps its own results, so switching filters or tabs back never repeats a request.
- Every result shows which service it comes from and links to it ("Open in Spotify", "Watch on YouTube"). Songs have a **Play** button (Phase D, section 10); a YouTube video whose owner does not allow it outside YouTube has none and only opens on YouTube.
- States that are handled and shown in plain language: loading skeletons, no results, SONORA "coming soon", Spotify not connected / connection ended / not allowed / rate limited / unavailable, YouTube not switched on / allowance used up / unavailable, "YouTube has no artists or albums", network failure with "Try again", and a failed "Load more" that keeps the results already on screen.
- With nothing typed, Discover shows recent searches (stored only in this browser, never sent to SONORA) and, once a YouTube key exists, YouTube's own most-popular Music chart for the configured country. The chart is labelled as YouTube's, not SONORA's.
- The old demo page is kept at `/discover/sample`, labelled demo.

## 3. Architecture

```
Browser (features/music-search)  ->  /api/v1/music/search  ->  searchProvider()  ->  adapters
                                                                   |- sonora   (coming soon)
                                                                   |- spotify  (member's own token, Web API /search)
                                                                   '- youtube  (server key, Data API v3)
```

- `src/lib/music/search/types.ts`: the one normalized result type (`TrackResult`, `ArtistResult`, `AlbumResult`, `PlaylistResult`) with `provider`, `providerId`, title, subtitle, artwork, external link and a `providerMeta` block that keeps provider-specific data (Spotify URI and artist ids; YouTube channel, embeddable flag, "Topic" channel). A `ProviderSearchPage` carries `status`, `items`, `nextCursor` and a plain-language `message`.
- `src/lib/music/search/query.ts`: validation (query 2 to 100 characters after cleaning; known source and type; each provider's own cursor shape, so a paging value is never passed on unchecked).
- `src/lib/music/search/service.ts`: `searchProvider()` is the only place that chooses an adapter. Adding a provider means adding an adapter and one case here.
- `src/lib/music/search/route-guard.ts`: same-site check, signed-in check, and a per-member limit of **40 searches a minute** (in memory; see "Known limits").
- `src/lib/music/providers/{spotify,youtube,sonora}/`: one adapter each. Every item is validated individually with zod; one bad entry is skipped, not fatal.
- `src/features/music-search/`: pure state (`search-state.ts`, `recent-searches.ts`, unit tested), hooks and components.

### API

`GET /api/v1/music/search?source=spotify|youtube|sonora&type=track|artist|album|playlist&q=...&cursor=...` (signed in, same-site, never cached).

Expected states return **HTTP 200** with `data.page.status` (`ok`, `coming_soon`, `not_configured`, `not_connected`, `reconnect`, `not_allowed`, `rate_limited`, `unsupported`, `unavailable`), so the page can explain them. Real faults use the usual envelope: `400 validation_failed`, `401 unauthenticated`, `403` (not same-site), `429 rate_limited` with `Retry-After`.

`GET /api/v1/music/youtube/popular` (signed in, same-site): `{ page, regionCode }`.

## 4. Provider rules this phase follows

**Spotify** (Developer Terms and Design Guidelines)
- **Only Spotify ids are ever stored** (Phases B and C will keep ids only). Names, covers and artists are read live and not saved: the terms forbid keeping a copy of Spotify content beyond a temporary cache, and SONORA keeps none at all.
- Spotify data is shown with the Spotify name and a link back to Spotify. Only Spotify's own artwork is shown, unaltered. Results are grouped per provider (never mixed into one list next to a "similar service").
- Search needs the member's **own** Spotify connection (PKCE has no client secret, so there is no anonymous Spotify search). The token goes in a request header and is never logged, cached or placed in a URL.
- Removed by Spotify and therefore not offered: artist top tracks, new releases, browse categories, popularity numbers, generic library writes. SONORA does not fake any of them.
- Search returns at most 10 per request; paging is by offset up to 1,000.
- The "Personal tier" limits (owner needs Premium; owner plus 5 users; one account-level quota) mean a public launch needs Spotify's extended access. Not applied for.

**YouTube** (API Services Terms, quota page, player rules)
- Search uses the official Data API v3 with a server-side key sent in the `x-goog-api-key` header, never in a URL. The key is never sent to the browser.
- Default quota is about 100 searches a day for the whole site. To protect it: searches shorter than 2 characters are not sent, typing is debounced, identical searches are remembered for 10 minutes, and the mostPopular chart for 1 hour. A used-up allowance is shown as a plain message, not an error.
- Only video ids are kept by later phases (API data may not be stored beyond 30 days).
- Whether a video can be embedded is read from the API (`embeddable`) and shown ("Opens on YouTube only"). "Auto-generated by YouTube" is shown only for YouTube's own "Topic" channels. SONORA never calls a channel "official".
- YouTube has no artists or albums, so those tabs say so instead of returning guesses.
- Not offered, because no legitimate source exists: "trending searches", "recommended artists", Spotify "popular/new releases/genres".

**SONORA Music** has no licensed catalogue. It answers every search with "coming soon" and returns no result, so no unlicensed audio can appear.

## 5. YouTube API key: steps for the owner

1. Open Google Cloud Console and create a project (or pick one).
2. Under APIs and Services, enable **YouTube Data API v3**.
3. Under Credentials, **Create credentials, API key**.
4. Edit the key: **API restrictions, Restrict key, YouTube Data API v3 only**. (Website restrictions do not work for a server-side key. Keep the key secret instead.)
5. Put it in `.env.local` yourself as `YOUTUBE_API_KEY=...` (optionally `YOUTUBE_REGION_CODE=GB`, a two-letter country code; the default is `US`).
6. Restart the dev server. In production, add the same variable in the host's environment settings, never in the repository.

Do not paste the key into chat or into any file that is committed.

## 6. Tests

- Unit tests (`tests/unit/music-search-*.test.ts`, 51 tests): query and cursor rules; limiter and cache; recent-search helpers; search state (stale answers ignored, duplicates removed, failed "Load more" keeps results); Spotify mapping and every error status; YouTube mapping, key placement, caching, quota versus key errors, unsupported types; the popular chart; service statuses.
- Live (2026-12-13, Browser pane, signed in, Spotify connected): real Spotify search for songs, artists, albums and playlists; filter and tab switching without repeat requests; "Load more" (10 then 18 unique results); URL state; recent searches saved; signed-out requests refused (`403`, `401`, and `/discover` redirects to sign-in). The notices for not connected, reconnect, not allowed, rate limited, network failure and "no results" were checked by temporarily answering the page's own requests with those states (the live Spotify account is connected and not limited, so they could not be triggered for real).
- YouTube search and the most-popular chart were tested live on 2026-12-13 once the key was added: 10 real results for "daft punk" with durations and embedding status, and 12 chart rows labelled "(US)". Only two searches were spent (about 200 of the default 10,000 units).
- **Not tested live: two separate accounts**, other browsers. A production build was run (it compiles).

## 7. Known limits

- The per-member limiter and the YouTube/chart caches are in the server's memory. On a serverless host each instance has its own, so they reduce load but are not a hard guarantee. A shared store is a Phase G decision.
- Spotify's search returns fuzzy matches even for nonsense text, so "no results" appears mostly for YouTube or very odd queries.
- Spotify's guideline of at most 20 items per content set is applied as 5 in the All view and 10 per page elsewhere; whether "Load more" is acceptable is unconfirmed.
- The official Spotify logo is not added (text badge only); you would download Spotify's brand assets yourself.


## 8. Phase B: liked songs, your Library, recently played

### What it does
- **Heart** on every Spotify and YouTube song in Discover. It fills at once, is saved, and goes back (with a plain message) if saving fails. The same song shows the same heart everywhere in the signed-in area.
- **Your Library** (`/library`): tabs Liked songs, Recently played, Playlists, Albums and Artists (Playlists is Phase C, Albums and Artists are Phase E, section 11; each said "Coming soon" until it was built, with no invented content). Liked songs can be filtered by source (All / Spotify / YouTube), sorted (Recently added / Oldest first) and searched by title, artist or album. The old demo Library is kept at `/library/sample`, labelled demo.
- **Recently played** records a song when it actually starts in a Spotify or YouTube listening room (the only real playback in SONORA today). Repeats of the same song within 15 seconds are ignored, the newest 50 are kept, and the member can clear them. SONORA's own player (Phase D) feeds the same list: a song is recorded when it really starts playing there.
- Every list loads 20 at a time with "Load more" (which also keeps Spotify lists within Spotify's 20-items-per-set guideline).

### What is stored, and what is not
Only `provider` and the provider's `track id` (plus when). **Title, artist, album, cover, length and provider link are not stored**: Spotify forbids keeping copies of its content and YouTube requires API data to be refreshed or deleted within 30 days. Instead, each Library page loads the saved ids first, then asks Spotify (with the member's own connection, one request per track because Spotify removed its batch call; 4 at a time) and YouTube (one call for up to 50 videos, remembered 10 minutes) for the current details, and shows them with the provider's name and a link back. This departs from the brief's list of fields to retain; it follows the "ids only" decision accepted before Phase A.

What that means in practice:
- A song whose details cannot be read still appears. It says why in a sentence ("Connect Spotify...", "YouTube is not switched on...", "No longer available"), can still be opened on its provider by id, and can still be removed.
- Searching your library searches the songs **loaded so far** (details are not stored, so there is nothing to search server-side). The page says "3 of the 20 songs loaded so far match..." and offers "Load more".
- A Spotify song can only show its details to a member who has connected Spotify.

### Parts
- `supabase/migrations/20261213190000_liked_and_recent_tracks.sql`: tables, limits, `record_recent_play()`, Row Level Security (see DATABASE_SCHEMA.md section 3 notes and SECURITY_PLAN.md 14d).
- `src/lib/library/`: `track-ref.ts` (the id rules, shared by browser and server), `failure.ts` (plain-language database errors and row cleaning, tested), `db.ts` (server-only queries).
- `src/lib/music/library/resolve.ts` with `providers/spotify/lookup.ts` and `providers/youtube/lookup.ts`: the live detail lookups.
- Routes under `src/app/api/v1/library/` and Server Actions in `src/features/library/actions.ts` (API_CONTRACTS.md 9d).
- `src/features/library/`: shared likes store (`likes-provider.tsx`, inside the signed-in layout so it is discarded on sign-out), `like-button.tsx`, `use-track-collection.ts` and `collection-state.ts` (pure, tested), `track-collection.tsx`, `library-home.tsx`, `record-play.ts`.
- Small additions to existing code: the heart in `result-row.tsx`; one `recordPlay` call each in `spotify-room.tsx` (after Spotify accepts a play) and `youtube-room.tsx` (when the player reports playing); `LikesProvider` in the signed-in layout; the YouTube video-list reader shared with the chart (`youtube/videos.ts`).

### Run migration 3 (you do this; I never run it)
See [SUPABASE_SETUP.md](SUPABASE_SETUP.md) section 2c. Until it is run, the Library and the hearts say "Your library is not set up on this server yet".

### Tests
- **Database** (`tests/db/library-migration.test.ts`, 29 tests, embedded Postgres): can be run twice; RLS on both tables; no provider text columns; two different members cannot read, add, change or delete each other's likes or history; a signed-out visitor can do nothing; ids must match their provider; duplicates are one like; the 5,000 limit; direct writes to history are refused; repeat plays update one row; only 50 kept; deleting an account removes its library.
- **Unit** (`tests/unit/library-*.test.ts`): id and key rules; Server Action input; database-error wording; the list state (stale answers ignored, repeats removed, failures keep what is on screen); the Spotify and YouTube live lookups (concurrency, 401/403/429 stop further calls, removed tracks, wrong id returned, caching, key only in a header); the resolver. One real bug was found and fixed by these: a YouTube answer with no `items` list used to read as "these videos no longer exist".
- **Live** (browser pane, signed in, 2026-12-13): the Library page and its notices; live YouTube search (10 results with hearts, one batched status request); the heart's fill, refusal, message and revert; the YouTube chart; `resolve` with a real Spotify track and a real YouTube video; bad inputs refused; and the whole Library screen driven by a pretend list of saved ids with **real live details** from both providers (mixed order, "Liked today / yesterday / 5 days ago", a removed video shown as "no longer available", filter by text, correct request addresses for source and sort, Playlists "Coming soon").
- **Not tested live: saving and reading real likes and plays**, because that needs migration 3 on your Supabase project, and the second account for privacy checks on the live database. The SQL itself is proven locally; the app talking to the live tables is not.

### Known limits and open questions
- "Recently played" fills from listening rooms and, since Phase D, from SONORA's own player.
- Sharing Liked Songs and adding liked songs to playlists were built in Phase C (section 9).
- A member who disconnects Spotify keeps their liked Spotify ids (see SECURITY_PLAN.md 14d).
- A used-up YouTube allowance shows YouTube songs without details (still saved, still removable).

## 9. Phase C: playlists

### What it does
- **Playlists tab** in the Library (`/library?tab=playlists`): your playlists as cards (cover, name, visibility, song count), a search box for names, and "New playlist". Each opens `/playlists/<id>`.
- **Playlist page**: a mix of Spotify and YouTube songs in your order. The owner can edit the name, description and who can open it, add all their liked songs, copy the link, duplicate, delete (after a confirmation), remove a song, and **reorder by dragging the handle or with the Up and Down arrow keys** (the new place is announced for screen readers). Moves and removals appear at once and go back with a message if saving fails. Anyone else sees the songs and "Save a copy to my playlists".
- **Add to playlist** button (next to the heart) on every Spotify and YouTube song in Discover, the Library and playlists: pick a playlist or make a new one inline. Messages appear inside the dialog.
- **Liked Songs** tab: "Add to playlist" copies your liked songs (all, or only the source chip that is on) onto a playlist you have; "Share liked songs" makes a **new** playlist from them (link-only or public) and gives you the link.
- **Who can open a playlist**: *Private* (only you, the default), *Link only* (unlisted: any signed-in SONORA member who has the link) and *Public* (any signed-in member who has the link). Making it private again closes it at once.
- Limits: 100 playlists per member, 1,000 songs per playlist, one entry per song in a playlist.

### What is stored, and what is not
Same rule as Phase B: a playlist song is only `provider` + the provider's `track id` + its place + when it was added. **No titles, artists, covers or lengths are stored**; they are read live when the page opens (Spotify with the viewer's own connection, YouTube with the server's key). A viewer who has not connected Spotify sees Spotify songs as rows saying "Connect your Spotify account to see this song's details", still in order. Covers of playlists are made by SONORA (a colour gradient from the playlist's id), never a collage of provider artwork: Spotify only allows its artwork unaltered and not stored.

### Design decisions you should know about
- **Link-only means "signed-in members with the link".** The playlist's id is the secret; it is not guessable (a random UUID) and cannot be found by listing. Signed-out visitors are sent to sign in first. Public playlists are not yet listed or searchable anywhere (no public discovery); that needs a decision on moderation and is not in this phase.
- **Sharing Liked Songs makes a copy** as of now, not a live window onto your likes. Your Liked Songs page itself always stays private.
- **Reordering without a library**: pointer events and arrow keys, kept small. A song moves into the slot of the song it is dropped on; others shift by one.
- **Owner name** is shown on a shared playlist only, never on a private one, and only through one database function (members cannot read each other's profiles).
- Collaborative/room playlists are left to Phase F.

### Parts
- `supabase/migrations/20261213210000_playlists.sql` (migration 4): `playlists`, `playlist_tracks`, Row Level Security, and functions `get_playlist`, `list_playlist_tracks`, `add_playlist_tracks`, `move_playlist_track`, `remove_playlist_track`, `add_liked_to_playlist`, `create_playlist_from_liked`, `duplicate_playlist` (all `security definer`, `search_path = ''`, signed-in members only). Songs change **only** through these functions. Needs migration 3 (it reads `user_liked_tracks`).
- `src/lib/playlists/` (`schema.ts` and `failure.ts` pure and tested; `db.ts` server-only; `duration.ts`), routes under `src/app/api/v1/playlists/`, Server Actions in `src/features/playlists/actions.ts` (API_CONTRACTS.md 9e).
- `src/features/playlists/` (components for the tab, page, dialogs, reorder list, cover, copy-link, liked-songs actions) and the page `src/app/(app)/playlists/[playlistId]/page.tsx`.
- Shared with Phase B: `src/features/library/` collection state and hook now also serve playlist lists (`removed`, `moved`, `adjustCursor`), `require-member.ts`, `api-client.ts`, `tabs.ts`.
- Small changes to existing code: row slots (`leading`, `actions`) and the add-to-playlist button in `result-row.tsx` and `saved-track-row.tsx`; `library-home.tsx` (Playlists tab, Liked-songs actions, `?tab=`); `library/page.tsx`.

### Run migration 4 (you do this; I never run it)
Run migration 3 first if you have not, then migration 4: see [SUPABASE_SETUP.md](SUPABASE_SETUP.md) section 2d. Until then the Playlists tab, the dialogs and the playlist page say "Playlists are not set up on this server yet" and name the file.

### Tests
- **Database** (`tests/db/playlists-migration.test.ts`, 57 tests, embedded Postgres): runs twice; RLS on; no song-text columns; signed-out gets nothing; create/rename/validation; 100-playlist limit; two members for private, link-only and public (who can read, who can change); adding with duplicates skipped, id shapes, direct writes refused; owner-only add/move/remove; move semantics including gaps; the 1,000-song cap rolls back; adding liked songs (newest first, only chosen provider, truncation); sharing liked songs as a snapshot; "no liked songs" creates nothing; duplicating (private copy, same order, 100-limit).
- **Unit** (`tests/unit/playlists-core.test.ts` 28 tests, `library-collection-state.test.ts` 22): input rules, wording of database errors, row cleaning, durations, the Library tab in the address; the list state for remove, move and "Load more" after removals (this also fixed a Phase B bug: after unliking songs, "Load more" could skip a song).
- **Live** (browser pane, signed in, 2026-12-13, **migration 4 not run, so the database side is not tested live**): all playlist addresses answer `503 unavailable` with the migration sentence, and bad ids/cursors/refs answer 400/404; the Library tab opens from `?tab=playlists`; with pretend playlist data the tab shows cards, filter and long names cut off (checked at desktop width; the Liked tab and the playlist page were also checked at phone width, with no sideways scrolling); the Liked-songs dialogs show your playlists and both report the migration notice inside the dialog; the playlist page with pretend songs and real live Spotify and YouTube details shows handles, remove buttons, add-to-playlist buttons, drag and arrow-key reordering (the order moved at once, then **went back with a message** because saving was refused), removal (same), the shared-with-you view (no owner controls, "Save a copy") and the add dialog (marks the playlist a song is already in).
- **Not tested live**: creating, reading, reordering, sharing and deleting real playlists; two accounts (a second member opening your link, being refused a private one). The SQL for all of it is proven locally.

### Known limits and open questions
- Not built: custom playlist cover upload (needs storage rules), a cover made from artwork (not allowed for Spotify), public playlist discovery, collaborative playlists, touch dragging was not tried on a real touch device (the arrow keys and the buttons work without it).
- Spotify songs in a shared playlist appear as "Connect your Spotify account to see this song's details" to viewers without a connection.
- The total length shown on a playlist appears only when every song's length is known (a removed or unreadable song hides it), because lengths are not stored.

## 10. Phase D: SONORA's own player and your queue

### What it does
- **Play on any Spotify or YouTube song**: Discover, the Library (Liked songs, Recently played), playlists and the player itself. The Play button sits next to the heart, never over the cover (Spotify forbids controls on its artwork). The same button pauses the song that is playing. A **menu next to it** offers *Play next* and *Add to queue*.
- **Play and Shuffle for a whole list** on a playlist, on Liked songs (with the source chip that is on) and on Recently played: up to 200 songs go into the queue and the first one starts. Spotify and YouTube songs can be mixed in one queue; each plays with its own provider and the player switches by itself.
- **The player bar** (computer: along the bottom; phone: a compact mini-player above the tab bar): cover, title, artist, previous / play-pause / next, progress (drag or arrow keys), volume and mute, shuffle of the waiting songs, repeat (off, all, one), like, add to playlist, a link back to the song on its own service, the queue and *close the player*. On a phone the mini-player shows the controls that fit; tapping it opens the full player.
- **The full player and queue** (a panel on a computer, a full screen on a phone): large cover (or the video), what is playing, *Up next* with Play now, Up and Down (announced for screen readers) and Remove for every song, *Clear queue* (asks "Yes, clear / Keep"), a collapsed *Played earlier* list, and *Stop and close the player*.
- The queue **comes back after a refresh** (paused; it never starts by itself) and survives moving between pages. It is kept in this browser only, per member, as `provider + id` (see below).
- **Honest controls.** What a provider cannot do is not offered: a YouTube video that cannot be embedded has no Play button; if Spotify is not connected the bar says so and offers "Connect Spotify"; if a browser cannot run Spotify's player the bar says that in words instead of showing a button that does nothing. Errors stay on screen until something plays.
- Feeds **Recently played**: a song is recorded once, when it really starts playing (not when it fails).
- Inside a **listening room** (`/rooms/...`) SONORA's own player stops and hides: the room keeps its own player. Joining the two is Phase F.
- The old demo bar only shows when someone presses a song on a *demo* page, and never while a real song is queued.

### What is stored, and what is not
Nothing new in the database (**no migration for this phase**). The queue is saved in this browser's `localStorage` under `sonora:queue:v1:<member id>` as `[["s"|"y", id], ...]`, the current place and the repeat mode, and the volume under `sonora:player:volume:v1`. No titles, artists or covers are stored anywhere: they are read live, exactly as in Phases B and C. A queue is not synced between devices.

### How YouTube and Spotify play
- **YouTube** plays in YouTube's own IFrame player (its documented methods only: load, play, pause, seek, volume). The video lives in a window that stays **at least 200 by 200 pixels**, is shown only while a YouTube video is current, has its close button **outside** the video, and is never covered: it sits above SONORA's bar and tab bar (and the page's toasts lift out of its way), and inside the full player it moves to the top of the panel. The full player is a plain panel, **not a modal dialog**, for exactly this reason (a modal backdrop would sit in front of the video). Only one YouTube player exists at a time and it starts only from a press by the member (a Play button or a queue action), so the "visible and playing on purpose" rule holds.
- **Spotify** plays in Spotify's Web Playback SDK, in the member's own Spotify account (Premium needed). SONORA creates a device called "SONORA (this browser)" and starts one song at a time on it; it is created from a press (browsers require that). Spotify's end of a song is not announced by the SDK, so SONORA recognises the paused-at-the-start / at-the-end state and moves to the next queued song. Cover art is shown unaltered with no control over it; the Spotify logo and "Play on Spotify" link appear wherever a Spotify song is playing, including the phone mini-player.
- **Switching providers** pauses the one and starts the other; the YouTube player is destroyed when a Spotify song starts, so the two never play together.

### Provider rules this phase follows (and what is still open)
- Spotify: attribution (logo and a link back), artwork unaltered, nothing overlaid on it, metadata as given, Spotify songs are not played without cover art and metadata, no crossfade or mixing, no broadcasting to several listeners from one player (not built). Spotify's wording on playback controls (only play/pause recommended) is followed loosely: previous/next/shuffle/repeat move through **SONORA's own queue**, not Spotify's.
- YouTube: minimum player size, nothing in front of the player, one player, no background playback, referrer kept (`strict-origin-when-cross-origin`), no audio-only extraction or caching.
- **Open: Spotify's "like" rule.** Spotify's guidelines say a like button on Spotify content should save to the member's Spotify library; SONORA's heart saves to SONORA's own Liked songs (ids only). This is a decision for you before a public launch (add a separate "Save to Spotify" action, or rename the heart).
- **Open (unverified): YouTube terms link and "Made for Kids" videos.** YouTube asks apps using its player to link to its Terms of Service and to treat videos marked Made for Kids specially. Neither is implemented; both need checking against YouTube's current developer policies before launch.
- Spotify's policy page names a revision effective 7 January 2027; re-read it before launch.

### Parts
- `src/lib/music/player/`: `queue.ts` (the queue as pure, tested rules: play now, play all, play next, enqueue, jump, restart, remove, move, clear, shuffle with a seeded generator, repeat, hydrate), `queue-storage.ts` (strict reading and writing of the saved queue), `playback.ts` (the status/error state machine), `capabilities.ts` (what each provider can do and its link), `spotify-state.ts` (end-of-song detection).
- `src/features/player/`: `player-provider.tsx` (one provider for all signed-in pages: the queue, the two engines, progress, details), `engines/spotify-engine.ts` and `engines/youtube-engine.ts`, `entry-view.ts`, `fetch-refs.ts`, and components `player-bar`, `queue-sheet`, `video-dock`, `player-chrome`, `transport`, `seek-slider`, `player-art`, `spotify-logo`, `provider-link`, `track-actions` (Play + queue menu), `play-all-buttons`.
- Mounted in `src/app/(app)/layout.tsx`. Small changes to existing code: `result-row.tsx` and `saved-track-row.tsx` (Play, queue menu, button group that wraps on phones), `playlist-view.tsx` and `library-home.tsx` (Play/Shuffle), the demo `player-provider.tsx` / `music-player.tsx` (demo bar gating), `toast-provider.tsx` (toasts lift above the video), `live-rooms/spotify-sdk.ts` and `youtube-api.ts` (more of the SDK types).

### Tests
- **Unit** (`tests/unit/player-queue.test.ts`, 50 tests): every queue action and its edge cases (empty queue, limits of 200 waiting songs, removing the current song refused, moving only waiting songs, repeat modes, shuffle repeatability), strict parsing of a saved queue (malformed, oversized, wrong id shapes, duplicates), capabilities and links, the playback state machine, Spotify end-of-song detection.
- **Live, in Chrome with the member's own Spotify and YouTube (2026-12-13)**: YouTube plays in its window (the window never covered, at least 200 px high), pause/resume, progress moves, a finished song moves to the next queued one by itself, replay after the end, *Add to queue* / *Play next* from the row menu, the full player opens and closes (Escape too) and moves the video into the panel, closing the video, closing the player (bar gone, queue emptied), the queue returns after a refresh (paused), moving between pages keeps playing. **Spotify** plays (progress runs, pause holds the position, resume continues), *Next* from Spotify to YouTube and *Previous* back to Spotify (the YouTube player is gone, only Spotify's frame remains), and jumping to the end of a Spotify song moves on to the next queued song. *Play* on Recently played queued the 5 songs; those songs appear in Recently played after being played; a video that fails to start (the owner does not allow embedding: Rick Astley's and Daft Punk's official videos here) shows a plain message and a "Watch on YouTube" link and is not recorded as played.
- **Live, built-in browser at phone width (375 px)**: the mini-player for YouTube and for Spotify (logo and link, close), the video window above it, the full-screen player, no sideways scrolling; in this browser Spotify cannot run (no protected-media support) and the bar says so in words.
- **Not tested live**: Spotify when the member has **not** connected (the "Connect Spotify" path is in the code and shown for an auth failure, but was not provoked); a non-Premium Spotify account; shuffle and repeat while playing (unit-tested only); *Play* on a playlist (migrations 3 and 4 are not run); keyboard-only use and a screen reader; a real touch device; two accounts.

### Known limits and open questions
- The queue is per browser, not per account: another device starts empty. Making it follow the member needs a table and a decision on what may be stored (Phase F or later).
- At most 200 waiting songs and 20 "played earlier"; a longer list is cut with a message.
- Because Spotify's web player cannot run in every browser (it needs protected-media support), some members will only see "open in Spotify".
- YouTube's data says "embeddable" for some videos that YouTube then refuses to play outside its site (the official videos tried here); the member sees the plain message and the link. There is no way to know in advance.
- A browser may block a song from starting by itself when the previous one ends in a background tab; the bar then asks the member to press play.
- Spotify's SDK leaves its invisible frame in the page after the player is closed, until the page is refreshed.
- No Content-Security-Policy exists yet; when one is added it must allow YouTube's player and Spotify's SDK (SECURITY_PLAN.md 14f).
- Not built: crossfade (not allowed for Spotify), casting to other devices, lyrics, a sleep timer, media-key / lock-screen controls (the Media Session API is not wired yet), queue sync between devices.


## 11. Phase E: artist and album pages, saved albums, followed artists

### What it does
- **Album page** (`/albums/<Spotify id>`): cover, name, artists (each one links to their page), release date as Spotify gives it, number of songs and total length, and the **song list with every length**. **Play** and **Shuffle** put the album in SONORA's queue (Phase D) and start it; every song has the same buttons as anywhere else (play and queue menu, heart, add to a playlist). **Save album** adds it to your Library. **Open Spotify** (with Spotify's logo) links back to the album on Spotify. An album with more than 250 songs says so and points to Spotify.
- **Artist page** (`/artists/<Spotify id>`): name and picture, **Follow**, **Open Spotify**, and the artist's **albums, singles and EPs** (10 at a time, "Show more"; singles and EPs get their own heading once they appear). Each album is a card that opens its page and can be saved from the card.
- **Search results** (Discover → Albums / Artists → Spotify) now have **Save / Follow** next to a **View album / View artist** button, besides the existing "Open in Spotify" link.
- **Library → Albums and Artists** are real (they were "coming soon"): your saved albums and followed artists, newest or oldest first, a search box (album or artist name), "Load more" 20 at a time, and the same button to remove one. Details (name, cover, artists, year) are read live from Spotify; if Spotify cannot be asked, the row still shows with a plain sentence and can still be removed or opened.
- **Nothing is invented.** Spotify's Web API gives apps no biography, no "popular songs", no genres and no follower counts for artists (Spotify removed or never offered them; checked December 2026), so an artist page shows none of them and **says so in a sentence**. SONORA Music (its own catalogue, "coming soon") and YouTube (which has songs and playlists but no albums or artists) have no pages.

### What Spotify still lets an app read (December 2026), and what is used
Still available and used: `GET /artists/{id}` (name and pictures only), `GET /artists/{id}/albums` (`include_groups=album,single`, at most **10 per page**), `GET /albums/{id}` (with the first 50 songs) and `GET /albums/{id}/tracks` (50 per page, up to five pages), `GET /albums/{id}` and `GET /artists/{id}` once per saved item for the Library. Removed by Spotify in February 2026 and therefore **not used**: artist top tracks, the "several albums / artists at once" calls (their return in the Personal tier in December 2026 is **unverified**; they are not used until tried live), the old save-album and follow-artist calls. These endpoints are read with the member's own Spotify connection (no new Spotify permission is requested).

### What is stored, and what is not
Migration 5 adds `user_saved_albums` and `user_followed_artists`: `id`, `user_id`, `provider` (only `spotify` for now), the provider's own id (22 letters and digits, enforced by a check), `created_at`. **No name, cover, artist, date or song list is stored**, for the same reason as songs: Spotify's terms forbid keeping copies of its content. A member can read, add and remove only their own rows; there is no update grant and no policy for anyone else, so what you follow and save is private. At most 2,000 of each per member. Saving or following here changes **SONORA's own lists only, never the member's Spotify account**.

### Design decisions you should know about
- **Pages are read in the browser, from SONORA's own routes** (`/api/v1/music/...`), not while the page is built on the server, because a page cannot refresh the member's Spotify connection (only a route can set the cookie).
- **Expected situations are answers, not errors**: Spotify not connected, connection ended, not on the tester list, allowance used up, album gone: the route answers 200 with a `status` and a plain sentence; the page shows a notice with "Connect Spotify" or "Try again" where that helps.
- **Artwork is shown as Spotify gave it**: not cropped into a circle, no overlay, no control on top, only the 4 px (small) or 8 px (large) rounded corners Spotify allows. That is why artist pictures are rounded squares here, unlike the circles of the search rows from Phase A.
- **The shared "which of these are saved" record** (`CatalogMarksProvider`) works like the hearts: buttons that ask in the same moment become one request, every button for the same album agrees, and a change shows at once and goes back with a message if saving fails.
- **`/albums` and `/artists`** were added to the pages that need sign-in in the proxy (`src/lib/auth/routes.ts`), like the other signed-in areas.

### Provider rules this phase follows (and what is still open)
- Spotify: logo and "Open Spotify" link back wherever its albums and artists are shown; artwork unaltered and nothing on top of it; names and dates as given; no analysis of Spotify data; nothing stored except ids.
- **Open: Spotify's "save/follow must signal back to Spotify" rule.** Spotify's guidelines say a save or follow control on Spotify content should act on the member's Spotify library. SONORA's buttons act on SONORA's own list (as the heart does, Phase D). Writing to Spotify needs a wider permission (`user-library-modify`, `user-follow-modify`) and Spotify's new `PUT/DELETE /me/library` call; that widening is your decision before a public launch (an extra "Save on Spotify" action, or renaming the buttons).
- Spotify's policy page names a revision effective 7 January 2027; re-read it before launch.

### Parts
- Database: `supabase/migrations/20261213230000_saved_albums_followed_artists.sql` (tables, indexes, limit triggers, RLS).
- `src/lib/library/`: `catalog-ref.ts` (id shape, limits, address and input parsing), `catalog-failure.ts` (plain wording for database refusals, row cleaning), `catalog-db.ts` (reads and writes with the member's own login, every query also names the member), `catalog-list.ts` (small shared helpers: release-date wording, total length, cursor), `catalog-handlers.ts` (the list / status / resolve reads shared by albums and artists).
- `src/lib/music/providers/spotify/`: `catalog.ts` (artist, artist albums, album with songs, several saved albums / artists), `lookup.ts` (the track lookup made generic), small additions to `search.ts` (album type, artist ids, exported album and artist mapping). `src/lib/music/catalog/`: `types.ts`, `resolve.ts` (saved ids to live details), `handlers.ts` (the artist and album routes).
- Routes: `GET /api/v1/music/artists/<id>`, `.../artists/<id>/albums`, `.../albums/<id>`; `GET /api/v1/library/albums|artists` (+ `/status`, `/resolve`) (see [API_CONTRACTS.md](API_CONTRACTS.md) 9f). Server Actions in `src/features/library/catalog-actions.ts`.
- `src/features/catalog/`: the album and artist pages, album card, track row, row and list for the Library tabs, notices, their state and loading code. `src/features/library/`: `catalog-marks-provider.tsx` (mounted in `src/app/(app)/layout.tsx`) and `components/catalog-mark-button.tsx`.
- Small changes to existing code: `result-row.tsx` (View + Save / Follow on Spotify albums and artists), `library-home.tsx` (real Albums and Artists tabs), `collection-state.ts` (two more words for "Saved 3 days ago"), `src/lib/auth/routes.ts`, `src/lib/music/search/types.ts`.

### Run migration 5 (you do this; I never run it)
Steps are in [SUPABASE_SETUP.md](SUPABASE_SETUP.md) section 2e. It needs only the accounts from migration 1. Until it is run, Save and Follow say "Saved albums and followed artists are not set up on this server yet: the database update (migration 5) has not been run." and the two Library tabs show the same sentence with the file name.

### Tests
- **Database** (`tests/db/catalog-migration.test.ts`, 36 tests, local simulation, run for both tables): the SQL runs twice without error; Row Level Security is on; only ids are stored; two different members cannot read, add for, or remove each other's rows; signed-out visitors can read nothing; nobody can edit a row; duplicates are one row; two members can hold the same item; ids of the wrong shape, other providers (YouTube, SONORA) and text pretending to be an id are refused; the 2,000 limit holds with a clear code and a removal frees a place; rows go with the account; the limit functions are out of reach of members.
- **Unit** (`tests/unit/catalog-core.test.ts`, 26 tests; `tests/unit/catalog-spotify.test.ts`, 39 tests): id and address parsing and the strict input checks; database wording (missing table names migration 5, the limits); the page, album-list and Library-list state (stale answers ignored, a failed "show more" keeps what is on screen, grouping); release-date and length wording; and, against a **fake network**, every Spotify call (the member's token in a header, only valid ids ever sent, `include_groups` and page size, paging caps, answers for a different id refused, songs given the album's cover, a failed later page keeps the songs already read, 401/403/404/429/500 and unreadable answers become statuses, concurrency of at most 4, nothing asked when Spotify is not connected, no biography or follower fields exist in the result).
- **Live, in your own Chrome with your own Spotify (2026-12-13)**: Discover → Albums → Spotify shows the new buttons; the **Discovery** album page shows the real cover, Daft Punk (a link), "12 March 2001 · 14 songs · 1 hr 1 min", all 14 songs with lengths; **Play** starts "One More Time" in SONORA's player (progress runs) and it keeps playing when moving to the artist page; the **Daft Punk** artist page shows the picture, Follow, Open Spotify, the honest note and the albums, and **Show more** loads the next page (Spotify itself returned a short page of 5, then 10 and 6 singles; SONORA follows what Spotify says); **Save album** and **Follow** answered with the plain "migration 5 has not been run" message and the button went back; Library → Albums showed the same notice with the file name; with a **browser-side stand-in for the saved list** (three ids, real Spotify details) the Library rows showed the real names, covers, artists, years, "Saved 3 days ago", a removed-album row ("no longer available from Spotify"), and the search box filtered correctly; no errors in the browser console or in SONORA's server log. The player was closed and its queue emptied afterwards.
- **Not tested live**: actually saving or following (migration 5 is not run, so the real tables, the heart-style toggling on real rows and removal from the Library list are covered only by the database simulation and unit tests); two accounts on the live database; the pages when Spotify is **not** connected or the account is not on the tester list (the notices are unit- and code-covered, not provoked); the phone layout of the new pages (the Chrome window could not be narrowed, and SONORA refuses to be shown inside another page, so no stand-in worked; the rows reuse the wrapping rules checked at 375 px in Phase D); the "Singles and EPs" heading and the cover grid on a phone; keyboard-only and screen-reader use; rate-limited answers.

### Known limits and open questions
- No biography, popular songs, genres or follower counts: Spotify gives apps none (stated on every artist page). A future SONORA catalogue (`music_artists`, `music_albums`, section 14 of the brief) is not built.
- An artist's list is cut at 500 entries with a link to Spotify; Spotify's pages can be shorter than 10 (it hides unavailable albums after paging), so "Show more" may add only a few.
- Each saved album or artist is one Spotify request when the Library shows it (20 per page, 4 at a time); Spotify's own "several at once" call may be back in its Personal tier but is **unverified**, so it is not used.
- Saved albums and followed artists are Spotify-only, because YouTube has no albums or artists.
- Compilations and "appears on" releases are left out of an artist's list on purpose (they are other artists' records).
- Saving does not tell Spotify (see the open rule above).


## 12. Phase F: listening rooms and the music pages (no migration)

### What it does
- **Add to a room, from any song.** Every Spotify or YouTube song row (Discover, the Library, playlists, album pages) has an **Add to a room** item in its "…" menu. It opens a list of **your own rooms**. Rooms that can take the song have an **Add** button (or "In the queue" when it is already there) and an **Open room** link. Rooms that cannot take it are listed under "Rooms that cannot take this" with the reason, not hidden: a Spotify song cannot go into a YouTube room, and the other way round, because **every room has one music source for life**. If you are in no rooms yet, it says so and links to Rooms.
- **Add a whole album.** The album page has **Add to a room**: the album's songs (the first 50) go into a Spotify room's queue in album order. Songs already in that queue are skipped and counted ("Added 13 songs to Late night. 1 song was already in the queue."). If the queue fills up (100 songs) part-way, it says how many went in and how many did not.
- **Find songs, inside a room.** The room's queue has a **Find songs** button: a search that only looks in the room's own source (Spotify or YouTube), with the real covers, artists, lengths and a link back to the provider on every result, and an **Add** button. Pasting a link still works. A YouTube video whose owner does not allow it outside YouTube cannot be added to a YouTube room, and says why.
- **See who added what, and from where.** Every queue row says "Spotify · added by you / by <name>". YouTube rows now show the **real title, channel and thumbnail** read from YouTube each time the room opens (before, only a title someone typed, or the video link). "In the room: <title>" names the host's current video the same way.
- **Nothing about playing changes.** On a room page SONORA's own player stays paused and hidden (Phase D) so two players never make sound at once.

### "Share a song with a room"
The brief lists "add to a room queue" and "share a song with a room" separately. **Rooms have no chat yet, so the only way to share a song with a room is to put it on the room's queue**, so they are the same action here. If you want a separate "recommend this song" message later, it needs a room chat first.

### What stays true (provider rules)
- **Spotify rooms share the queue, not the sound.** Nothing is synchronized and SONORA does not broadcast Spotify audio. Every member plays on their own Spotify Premium account (and, while SONORA is in Spotify's Personal tier, only people on the tester list can connect). The picker says so under a Spotify room. A Spotify room has no shared "now playing"; each member sees their own.
- **YouTube rooms stay private**, use YouTube's own visible player, and members choose to follow the host. Nothing here changes that.
- **SONORA Music rooms** (coming soon) take nothing yet.
- A room queue row still holds **only the provider and the song's id**. A song added from Discover has no label, so **no YouTube title is ever saved**; titles are read live (this respects YouTube's rule that its API data is not kept longer than 30 days). A title someone types into the paste box is still kept with the video, as before.
- The room's **Spotify search needs your own Spotify connection** (like Discover); if you are not connected the dialog shows "Connect Spotify". YouTube search uses the same small daily YouTube allowance as Discover (one search is one use); when it is used up the dialog says so.

### How adding works (and why songs go in one at a time)
The queue is ordered by the time each row was saved. A single bulk insert would give every song the **same** time and scramble an album, and the database only lets a member set the room, provider, id and label, never the time. So the action adds songs **one after another, in order**; each is its own request, so each gets its own time. A run of 14 songs takes a second or two. Because it is not one atomic step, if something goes wrong part-way, the songs already added stay and the message says how many went in. If two members add at the very same instant their order is arbitrary, as it always was. Repeats are skipped by the app, not by the database (the database still allows the same song twice, for example from a link someone pasted).

### Parts
- Rules (pure, tested): `src/lib/rooms/add-songs.ts` (which rooms fit a song, the strict request shape, id checks, the outcome sentences).
- Server: `addSongsToRoomAction` in `src/features/live-rooms/actions.ts`; read route `GET /api/v1/rooms/mine` (`src/app/api/v1/rooms/mine/route.ts`); see [API_CONTRACTS.md](API_CONTRACTS.md) 9g.
- Screens (`src/features/live-rooms/`): `components/add-to-room-dialog.tsx`, `components/add-to-room-button.tsx` (album page), `components/room-song-search.tsx`, `use-my-rooms.ts`, `hooks/use-room-item-details.ts`; changes to `queue-panel.tsx`, `youtube-room.tsx`, `spotify-room.tsx`, `live-room-view.tsx`; the "…" menu in `src/features/player/components/track-actions.tsx`; the album page `src/features/catalog/components/album-view.tsx`.

### Tests
- **Unit** (`tests/unit/room-add-songs.test.ts`, 20 tests): which rooms take which songs (including a SONORA Music room and a member in no rooms); the request refuses empty lists, more than 50 songs, bad room ids, SONORA or unknown providers and **any extra field** (no label, no "added by" smuggled in); mixed providers refused; ids of the wrong shape refused, including `../me` and ids with a query string; repeats dropped in order; every outcome sentence; which rooms already hold a song.
- **Database** (`tests/db/rooms-migration.test.ts`, 3 new tests added to the existing 54, 57 in all): songs added one after another keep their order; a run of adds stops at the 100th and keeps what was in; the database itself allows the same song twice (so the app's skip is what prevents repeats).
- **Whole project:** 877 tests in 40 files, type-check, lint and the production build pass.
- **Live, in your own Chrome with your real Spotify and YouTube (2026-12-13).** I made two private **test rooms** in your live database through the normal Create room dialog ("ZZ Phase F test Spotify" and "ZZ Phase F test YouTube") and **deleted both afterwards** with the Delete room button; your own room "Afnan" was listed but nothing was added to it. Results: **Find songs (Spotify)** returned real results with covers, artists, album, length and "Open in Spotify"; **Add** put "One More Time" on the queue ("In the queue" at once) and a second song after it; both rows showed the real names with "Spotify · added by you". The **"…" menu → Add to a room** on a Discover song listed my Spotify test room as "In the queue" (it already held that song), your room "Afnan" with an Add button (not pressed), and the YouTube test room under "Rooms that cannot take this: This room plays YouTube, so it cannot take Spotify songs." The **album page** said "Adds all 14 songs of Discovery…", and adding gave "**Added 13 songs to ZZ Phase F test Spotify. 1 song was already in the queue.**"; the room's queue then held **15 songs in exact album order** (read row by row). **Find songs (YouTube)** returned real thumbnails, channels and lengths; adding a video showed its **real title, channel and thumbnail** in the queue without anyone typing a title; **Play for everyone** made the room say "In the room: <that title> — playing" with the "In the room" badge, YouTube's own player visible and unobstructed, and SONORA's own player bar hidden. No errors in the browser console or in SONORA's server log.
- **Found and fixed in that test:** the Find songs dialog put focus on its "Close dialog" button, so typing a search with spaces closed it; focus now goes to the search box. The hint under the YouTube paste box still said "SONORA does not look videos up on YouTube"; it now describes what really happens.
- **Not tested live:** a **second member** in a room ("added by <name>" for someone else, who can remove what); the phone layout of the new dialogs (the Chrome window cannot be narrowed); keyboard-only and screen-reader use; Find songs when Spotify is **not** connected, or when YouTube's daily allowance is used up; a YouTube video that cannot be embedded (shown as blocked, covered by code only); filling a queue to 100 from the screen (the database limit is tested, the screen message is unit-tested); the server's refusals for a wrong-source or non-member add (tested as rules and in the database, not by sending forged requests to the live server); Spotify playback from a room queue ("Play on my Spotify" is unchanged this phase and was not re-tested).

### Known limits and open questions
- **Whole playlists and Liked songs cannot be added to a room in one step.** They mix Spotify and YouTube songs and a room takes only one source; adding a whole album is the one bulk case built. A "send the Spotify (or YouTube) songs of this playlist to a room" button is possible later.
- At most **50 songs per add**, and a queue holds **100**.
- **Any member** of a room can add to its queue (unchanged). The host and co-hosts can remove anyone's songs; others only their own.
- **YouTube search quota**: Find songs in a room and Discover share YouTube's small daily allowance.
- Open from earlier phases (unchanged): Spotify's "like must signal back" rule, YouTube's terms link and Made-for-Kids handling, Spotify's policy revision effective 7 January 2027.

## 13. Phase G: hardening, signed-out checks and privacy review (no migration)

### What was checked, and what it found
- **Every API route, page and Server Action was audited for a sign-in check.** 27 API routes: 25 are behind a guard (the shared `guardLibraryRequest`, `guardMusicRequest` or `guardSpotifyRequest`, or `getAuthUser` plus the same-site check for the older routes); the other 2 are public on purpose and carry nothing personal (`/api/health` says "ok", `/api/v1/playback/clock` says the server's time). All 6 Server Action files start every action with `requireMember()` / `requireUser()` / `getAuthUser()`, except the five sign-in and account-recovery steps, which are for people who are not signed in.
- **One gap found and fixed:** `/playlists` was missing from the list of protected pages (`src/lib/auth/routes.ts`). A signed-out visitor was still turned away (the signed-in layout checks again on the server), but by the second check only. It is now on the list; signed out, `/playlists` and `/playlists/<id>` go to `/login?next=...` like every other page.
- **New safety net, `tests/unit/route-protection.test.ts` (84 tests):** it reads the source files and fails, naming the file, if (a) a folder of the signed-in area is not a protected path, (b) an API route has no guard (only the two public routes may), (c) a route that changes data lacks the same-site check, (d) an album, artist or catalog handler touches Spotify before the guard, or (e) a Server Action does not check the signed-in member in its first lines. I checked that it works: with `/playlists` taken out of the list again it fails and names `/playlists`. It is a reading of the code, not a replacement for trying the pages (below).
- **Other scans, all clean:** no database secret or YouTube key in any source file (the key is sent only in a request header, never in a web address, so it cannot land in a log or error text); no server-only settings imported by a browser file; one `dangerouslySetInnerHTML` (the fixed theme script, no user text); all 8 links that open in a new tab have `rel="noopener noreferrer"`; no `eval`; `.env.local` is git-ignored and only `.env.example` is tracked; `npm audit` for the production packages reports **0 vulnerabilities**.

### Signed-out test, performed live (2026-12-13, against the running local server with `curl`, no cookies)
- **Pages:** all 15 protected pages I tried (`/dashboard`, `/discover` and its sample, `/rooms`, a room, a join link, `/friends`, `/library` and its sample, `/playlists`, a playlist, an album, an artist, `/profile`, `/settings`) answered **307 to `/login?next=<that page>`**. `/login`, `/signup` and `/` answered 200.
- **Reads:** 22 read endpoints (every library, music, playlist, realtime, room and Spotify route), plus search for both Spotify and YouTube: a stranger with no headers got **403** ("did not come from SONORA"); a request with same-site headers but no login got **401** ("Your session has ended"). None returned data.
- **Writes:** the 3 write requests (Spotify disconnect; profile picture upload and removal) got **403** from a stranger and from a request claiming to come from another site, and **401** from a same-site request with no login.
- **Public routes:** `/api/health` and `/api/v1/playback/clock` answered 200 with nothing personal.
- Every API answer carried `Cache-Control: no-store`; every answer carried `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY` and a `Permissions-Policy`.
- **Not tested live signed out:** Server Actions (they are called by the page with a generated id, so a plain request cannot reach them; they are covered by the source test above and, when signed in, by every live check in Phases A to F). **No Content-Security-Policy is sent** (open item since Phase D: when added it must allow YouTube's player and `sdk.scdn.co`) and `Strict-Transport-Security` cannot be judged on a local `http` address; both are for the production launch.

### Is the database set up? (live check)
Signed in as you in your own Chrome, the live server answered all five of these reads with no error: liked songs, recently played, playlists, saved albums, followed artists. Those need the tables from migrations 3, 4 and 5, so **they appear to be applied in your live database already** (recently played held 7 rows from earlier tests). I cannot see your SQL Editor history, so this is an inference from working reads, not a look at the migration list.

### Privacy between two accounts
- **Proven by database tests (two members in an in-memory copy of the database with the real migrations):** a member cannot like, save, follow, write or remove anything in another member's name; cannot see or remove another member's likes, history, saved albums or followed artists; a signed-out visitor gets nothing from any of those tables; a private playlist and its songs are invisible to everyone but the owner and look exactly like one that does not exist; an unlisted playlist opens only with its exact id, cannot be found by browsing and stops working when made private again; only the owner can add, move, remove or delete songs; nobody can copy someone else's private playlist; "copy my liked songs into a playlist" copies only the caller's own; private rooms, their members, invite and queue are hidden from outsiders; only members add to a queue and only the host removes anyone; one room's live changes never reach another room's channel. The five files in `tests/db` hold 216 tests in all; the privacy ones are the cases named above.
- **NOT done: the live two-account test.** The brief asks for two different test accounts. I cannot create an account for you (it needs your email, a password and a verification code, which are yours to enter), so no second account exists and none of the checks below has been run live. Until you run them, "privacy between two accounts" is proven in the database rules, not shown in the real app.

### Two-account test script (yours to run, about 15 minutes)
Use a **private window** (or a second Chrome profile) for account B, at `http://127.0.0.1:3000` (not `localhost`), with your normal window as account A.
1. Create account B in the private window (its own email, verify it).
2. **A:** like 2 songs; play 1 (recently played); create three playlists: one **Private**, one **Link only**, one **Public**; save one album; follow one artist; create a private Spotify room and add 2 songs to it.
3. **B:** Library shows **no** liked songs, recent plays, playlists, albums or artists of A's.
4. **B:** open A's Private playlist address: it must say not found (the same as for a made-up address). A's Link-only address opens read-only, with no edit buttons, and does not appear in any list. A's Public one opens read-only. B's "Duplicate" on the Link-only one makes a private copy in B's own Library.
5. **A:** change the Link-only playlist to Private; **B** reloads its address: not found.
6. **B:** open A's private room address: not found without the invite code. With A's invite link B joins; B adds a song ("added by B" shows); A can remove it; B cannot remove A's songs.
7. **B:** Discover, Spotify tab: B has not connected Spotify, so it must offer "Connect Spotify" and never show A's Spotify results or account. YouTube results still work.
8. **A:** sign out; sign in as B in the same window: no trace of A's library.
Tell me what you see for each step and I will record it here, or give me the second account signed in on a window I may drive and I will run it.

### What was not tested, in total
Everything under "Not tested live" in sections 10, 11 and 12 still stands: phone layouts of the newest dialogs, keyboard-only and screen-reader use, a non-Premium Spotify account, Spotify not connected inside the rooms' Find songs, YouTube's daily allowance used up, a video that cannot be embedded, a full 100-song queue from the screen. There are no automated browser tests (end to end); the live checks above were done by hand with Claude driving your Chrome.

## 14. Final report (the brief's section 18)

1. **Features completed.** Search over Spotify and YouTube (SONORA Music shown as coming soon) with filters, recent searches and links to each provider; Discover; liked songs; recently played; a real Library; playlists (private, link-only, public; reorder, duplicate, share links, mixed providers); artist and album pages; saved albums and followed artists; SONORA's own player and personal queue for Spotify and YouTube; listening-room integration (add from any song or album, Find songs inside a room, live YouTube titles and thumbnails). Detail per phase: sections 3 to 12.
2. **Pages and routes created.** Pages: `/discover`, `/library`, `/playlists/[playlistId]`, `/albums/[albumId]`, `/artists/[artistId]`. 19 API routes: library (`liked`, `liked/status`, `recent`, `resolve`, `albums`, `albums/status`, `albums/resolve`, `artists`, `artists/status`, `artists/resolve`), music (`search`, `youtube/popular`, `albums/[albumId]`, `artists/[artistId]`, `artists/[artistId]/albums`), `playlists`, `playlists/[playlistId]`, `playlists/[playlistId]/tracks`, `rooms/mine`. 15 Server Actions (library 3, albums/artists 2, playlists 9, rooms "add songs" 1). Contracts: [API_CONTRACTS.md](API_CONTRACTS.md) 9c to 9g.
3. **Components created.** In `src/features/`: `music-search`, `library`, `playlists`, `catalog` (artist and album pages), `player`, and the additions to `live-rooms`; shared rules in `src/lib/music`, `src/lib/library`, `src/lib/rooms`. 48 component files (the five feature folders plus the three new room screens).
4. **Database changes.** Six new tables: `user_liked_tracks`, `user_recently_played`, `playlists`, `playlist_tracks`, `user_saved_albums`, `user_followed_artists`; the rooms tables came earlier (migration 2). All store **ids and order only**, never song text. Row Level Security on every table; changes go through database functions that check the caller. See [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md).
5. **Migration filenames.** `20261213190000_liked_and_recent_tracks.sql` (3), `20261213210000_playlists.sql` (4), `20261213230000_saved_albums_followed_artists.sql` (5). Phases D, F and G need none.
6. **Required Supabase actions.** Run migrations 3, 4 and 5 once each in the SQL Editor, in that order (they can be run again safely). The live server's working library reads suggest you already have; if you are unsure, run them again. Nothing else changed in Supabase.
7. **Required API keys.** In `.env.local` (never committed): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (and `SUPABASE_SECRET_KEY`, which discovery does not use), `SPOTIFY_CLIENT_ID`, `SPOTIFY_REDIRECT_URI`, `YOUTUBE_API_KEY`, optionally `YOUTUBE_REGION_CODE`. Spotify uses PKCE, so there is **no** Spotify secret.
8. **Spotify setup.** A Spotify developer app; its Client ID; the redirect address saved in the Spotify dashboard **exactly** as `SPOTIFY_REDIRECT_URI` (locally `http://127.0.0.1:3000/auth/spotify/callback`; `localhost` is refused); open SONORA at `http://127.0.0.1:3000`. While the app is in Spotify's personal tier only you and up to five named testers can connect; listening in SONORA needs Spotify Premium. Details: [MUSIC_SOURCES.md](MUSIC_SOURCES.md).
9. **YouTube API setup.** Google Cloud project, "YouTube Data API v3" enabled, an API key restricted to that one API, pasted into `.env.local` yourself. The free allowance is small (about 100 searches a day for the whole app); the older sections of this document have the step-by-step.
10. **Tests performed.** The final counts are in the Phase G entry of [DEVELOPMENT_PROGRESS.md](DEVELOPMENT_PROGRESS.md): type-check, lint, the full automated suite (unit and database), the production build, and `npm audit`. By hand with Claude driving your Chrome: Spotify and YouTube search, connecting Spotify, playback, liked songs, recently played, the player and queue, rooms (Phase F), and the signed-out test above. Not done: the live two-account test.
11. **Still awaiting provider approval.** Spotify: your app stays in the personal tier (you plus five testers); more people need Spotify's extended access. Spotify's like and save rule ("must signal back to Spotify") and a policy revision effective 7 January 2027 are open decisions. YouTube: a larger daily allowance needs an audit by YouTube; the terms link and Made-for-Kids handling are unverified. SONORA Music has no licensed audio yet.
12. **Known limitations.** Spotify rooms share the queue, not the sound; whole playlists cannot go into a room in one step; at most 50 songs per add and 100 per queue; titles and covers are loaded live (nothing is stored), so a provider outage shows gaps; no Content-Security-Policy yet; no lyrics, radio or recommendations; no end-to-end browser tests; the live two-account test and the lists under "What was not tested" are open.
13. **Running locally.** `npm install`; copy `.env.example` to `.env.local` and fill it in; `npm run dev`; open `http://127.0.0.1:3000`. Checks: `npm run typecheck`, `npx eslint src tests --max-warnings=0`, `npx vitest run`, `npm run build`.
14. **Ready for production?** **No.** Missing: the live two-account test; a Content-Security-Policy and a check of the production headers; Spotify's and YouTube's open policy points; a decision on Spotify's access tier; phone, keyboard and screen-reader checks of the newest screens; nothing has been committed after the first commit, pushed or deployed.

