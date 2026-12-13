# SONORA: Music sources (SONORA Music, Spotify, YouTube)

**Status: sections 1 to 5 are research (provider rules checked 2026-12-13). Section 6 describes what was then BUILT in this phase; section 9 lists what has and has not been tested.** It records what the providers' official documents allowed on **2026-12-13**, so that nothing is built that a provider forbids. It is the "report limitations first" step requested in the music-sources brief.

How reliable is it? Items under **"Verified in the page text"** were re-read from the raw text of the live pages in a second pass, after a first pass by a summarising tool. Items under **"From the first pass only"** were not, and must be re-read before relying on them. **None of this is legal advice.** Spotify's new Terms and Policy take effect for existing developers on 7 January 2027, and these pages change often, so re-check at the start of the build and again before launch.

---

## 1. The honest summary

| | SONORA Music | YouTube | Spotify |
| --- | --- | --- | --- |
| Who plays the audio | Each listener's browser, from a licensed file | Each listener's own visible YouTube player | Each listener's own Spotify player, signed in to their own Premium account |
| What a room can do | **Synchronized playback** (server-authoritative) | **Coordinated playback, with each listener's consent** (policy is silent on it, so a grey area) | **No synchronization.** Everyone listens on their own. This follows your brief and Spotify's rules |
| What it needs before it can work | A **licence for the audio**. None exists today | Nothing to embed. A free API key only if SONORA fetches titles and durations | A Spotify developer app on a Premium account, and Premium for every listener |
| Who can use it without further approval | Nobody (no licensed audio) | Anyone | The app owner plus **five** named testers |
| Approval needed to open it to the public | A rights agreement (see section 4) | None to embed. A written question to YouTube is advisable | **Business tier**: a registered business, business verification and Spotify's approval. A portfolio project does not qualify as it stands |
| Can SONORA build it today? | Everything except the audio itself | **Yes** | **Yes**, for you and five testers, behind a switch |

---

## 2. Spotify (official sources: developer.spotify.com)

**Verified in the page text:**

- **No webcasting.** The Developer Policy bans products with a "non-interactive internet webcasting service", described as playing from a single source to several simultaneous listeners (Policy III.4).
- **No mixing.** It bans letting a system segue, mix, re-mix or overlap Spotify content with any other audio (III.7), and bans a product integrated with streams or content from another service (III.5).
- **Premium only, non-commercial.** Streaming is only for Premium subscribers (IV.1). Commercial uses of streaming apps are not permitted (IV.2). The Web Playback SDK page says it must not be used in commercial projects without Spotify's prior written approval.
- **Tiers** (renamed on 2026-12-08). The **Personal** tier is the owner plus up to five other users you add by their exact Spotify email in the dashboard; the owner needs Premium; it is for personal, non-commercial projects. The **Business** tier needs a registered business, business verification and approval of the integration, and then serves all Spotify users.
- **Redirect addresses.** `http://localhost` is not allowed. Spotify allows `http://127.0.0.1:<port>` or `http://[::1]:<port>`, otherwise https.

**From the first pass only (re-check before relying):**

- The Web Playback SDK needs Premium, a browser with encrypted-media support, and a user tap before audio starts on phones. Free accounts get an `account_error`. Mobile-only Premium plans are excluded.
- Playback control through the Web API needs the `user-modify-playback-state` scope. Command order is not guaranteed and changes are not pushed, so an app must poll.
- Sign-in uses Authorization Code with PKCE; the implicit grant is gone. Access tokens last one hour, refresh tokens 180 days.
- Spotify's Terms ban persistent stores or databases of Spotify content, and require deleting a disconnected user's personal data within 5 days. Metadata and cover art must show Spotify branding, stay unaltered (no cropping or overlays on art), and link back to Spotify.
- Many catalogue endpoints were removed or restricted for new apps in 2024 and 2026 (recommendations, audio features, previews, several batch calls). Search returns at most 10 results.
- The Terms and Policy do not mention group listening or synchronized playback between users at all.

**What this means for SONORA**

- A **host-driven synchronized Spotify room is not built**, as your brief says. It would also sit close to III.4 and is not addressed by any official text. If you want it, the only safe route is a written answer from Spotify.
- A Spotify room can offer: connect a Spotify account, search, a **shared list of tracks** (stored as Spotify track IDs only, no copied titles or art), and "play on my own Spotify" for each member, unsynchronized.
- **Two product-level risks to ask Spotify about in writing:** III.5 (SONORA also integrates other services' content, namely YouTube) and III.7 (voice chat playing at the same time as Spotify audio in the same room). Until answered, keep one source per room and treat voice-over-Spotify as an open question.
- **Where your brief and Spotify's Terms pull apart:** the brief says to store metadata in the shared queue. Spotify's Terms ban persistent copies or databases of Spotify content, so a Spotify queue row would keep **only the track ID** and the page would fetch the title and art from Spotify when it is shown (short-lived memory cache only). That is deliberate, not an omission.
- **Planned Spotify callback (a design decision, not built yet):** `/auth/spotify/callback`, next to the existing `/auth/callback` and `/auth/confirm` browser-redirect routes. Local address to register in the Spotify dashboard: `http://127.0.0.1:3000/auth/spotify/callback`. No production address exists yet, so none is registered; when one does it must be `https://<real-domain>/auth/spotify/callback`. Spotify matches redirect addresses exactly (for PKCE sign-ins it accepts any port on a registered `127.0.0.1` address). Sign-in uses Authorization Code with PKCE, so no client secret is needed or stored.
- **Planned Spotify settings (server only, in `.env.local`):** `SPOTIFY_CLIENT_ID` (the app's public client ID, no `NEXT_PUBLIC_` prefix) and `SPOTIFY_REDIRECT_URI` (the exact callback address above, in full). The redirect address is its own setting because `NEXT_PUBLIC_APP_URL` normally says `localhost`, which Spotify refuses. There is **no** `SPOTIFY_CLIENT_SECRET`. The existing `MUSIC_PROVIDER_CLIENT_ID` and `MUSIC_PROVIDER_CLIENT_SECRET` placeholders in `.env.example` are for SONORA Music's licensed provider and are not used for Spotify. The build will add the two Spotify placeholders to `.env.example` and reject a redirect address that is not `https`, or `http` on `127.0.0.1` / `[::1]` with a port.
- Local testing: SONORA would have to be opened at `http://127.0.0.1:3000` for the Spotify sign-in to return, because `localhost` is refused. Your Supabase sign-in cookies are tied to `localhost`, so the Supabase redirect list and Site URL would also need the `127.0.0.1` address.

---

## 3. YouTube (official sources: developers.google.com/youtube, youtube.com/t/terms)

**Verified in the page text:**

- **Player rules.** The embedded player must be at least 200 x 200 px (480 x 270 recommended) with controls visible. No overlays or frames over any part of it.
- **Autoplay.** Scripted or automatic playback must not start until the player is visible and more than half on screen, and a page must not have more than one automatically playing player.
- **No hidden playback.** Playing from a background player that is not displayed on the page is banned (Developer Policies III.I.9). So is separating or isolating audio from video (III.I.7). SONORA therefore **cannot offer an audio-only or hidden YouTube mode**, and the global bottom music bar cannot stand in for the player.
- **Consent.** Automating or triggering views or other actions requires the user's prior, specific and express consent (III.I.2).
- **Stored data.** API data may be kept at most 30 days before it must be deleted or refreshed (III.E.4). Keep video IDs, and refresh titles and durations inside 30 days.
- **Terms of Service.** Showing videos through the embeddable player is allowed, for personal, non-commercial use. The ToS lists "publicly screen videos or stream music" as an example of a prohibited use.
- **Referrer.** Embeds must send the HTTP Referer header, or viewers see error 153. SONORA's current header (`strict-origin-when-cross-origin`) is the value YouTube recommends, so it is already compatible.

**From the first pass only (re-check before relying):**

- The IFrame API offers play, pause, seek, current time, duration, state events, an `onAutoplayBlocked` event and error codes 2, 5, 100, 101, 150 and 153. Videos whose owners block embedding, private or removed videos, and (generally) age-restricted videos cannot play.
- Nothing in the policies addresses synchronizing several people's players. It is **unaddressed, not permitted**.
- Titles and durations come from the Data API (`videos.list`, 1 unit per call, default 10,000 units a day, API key restricted by referrer). The oEmbed address returns data but is not in YouTube's official documentation, so using it carries a compliance risk. Made-for-Kids videos need special handling.
- Branding: make clear that YouTube is the source, use the official logo unaltered, and do not combine "YouTube" with SONORA's name. A privacy policy linking Google's Privacy Policy and the YouTube ToS is required.

**What this means for SONORA**

- Each member sees their own YouTube player in the room. A member who turns on **"Follow the host"** (off by default, a deliberate click, can be turned off) has the host's play, pause and seek mirrored to their own player. That is the consent record the rules ask for.
- A member's browser may block playback until they tap. SONORA shows "Press play to join" and uses the autoplay-blocked event.
- Playback stops if the player is scrolled or hidden off screen, in line with the no-background rule.
- **YouTube rooms in public, open-to-anyone rooms may look like "publicly screening videos"** under the ToS. Safer design: allow the YouTube source in **private (invite-only) rooms**, and say so in the picker. This is your decision (section 6).

---

## 4. SONORA Music

SONORA's own library plays audio from SONORA's storage to each listener, so SONORA is then **the party that needs the rights**: for every track, rights for streaming, for several people hearing it together, for commercial use if any, and for each country. The existing `evaluatePlaybackRights()` already refuses everything that is not explicitly granted.

- **No licensed audio exists in the project.** Test tones are not music and would make the library look real. A catalogue needs either your own or commissioned recordings, tracks under a licence that clearly permits streaming in an app (and attribution where required), or a licensed provider.
- The adapter would read tracks from an admin-controlled table with licence and attribution fields per track, and play from short-lived signed addresses. It holds nothing until you supply audio you may use.

---

## 5. Realtime and the shared state (official source: supabase.com/docs/guides/realtime)

From the first pass (the Supabase part was not independently re-read):

- Supabase recommends **Broadcast** over Postgres Changes. A database trigger can send each change through `realtime.broadcast_changes` to a **private channel** such as `room:<id>`, with Row Level Security rules on `realtime.messages` that check room membership.
- **No ordering guarantee** and no stated delivery guarantee for Broadcast. Each state carries a **revision number**; clients ignore older ones. A new **Replay** feature (generally available 2026-12-11) can fetch recent messages on reconnect, up to 100, and the room row stays the source of truth.
- There is **no official server-clock API**. SONORA would add its own small endpoint or function returning the database's `now()`, and clients estimate their offset (already described in `TECHNICAL_ARCHITECTURE.md`, section 8.5).
- Limits: Free plan 200 simultaneous connections and 100 messages a second, and every recipient counts as one message. Paid plans are far higher.
- **A decision this forces:** private channels need the user's access token **in the browser**. Phase 3 deliberately kept tokens out of the browser (HttpOnly cookies, no Supabase client there). The least bad route is a small signed-in endpoint that hands the current token to the page for Realtime only, kept in memory and never in local storage. Supabase's docs do not cover this with cookie sessions, so it needs a real test. **Revoked members keep access until their token expires**, so tokens must be short-lived.

---

## 6. Architecture (as built; see section 9 for test status)

**Common layer** (extends `src/lib/music`, which already has the rights check and sync maths):

- `MusicSourceId` is `"sonora" | "spotify" | "youtube"`.
- Each source has a **capability record**: playback mode (`synchronized`, `coordinated`, `individual`), whether each listener needs an account, whether it needs the player visible, who may add tracks, which room types it may be used in, and a plain-language limitation text that the interface shows. The interface only offers what the record says is true.
- A **provider adapter interface** with two halves: a server half (search, metadata, availability, tokens) and a browser half (load, play, pause, seek, read position, report state, report blocked autoplay and errors).

**Database** (new migrations; none exist yet):

- `rooms.music_source` chosen at creation and fixed afterwards (changing it clears the queue). One source per room: no mixing.
- `room_queue_items`: room, position, provider, provider item id, added by, and a metadata snapshot limited by provider. **Spotify rows keep the track ID only.** YouTube rows keep the video ID and a title and duration refreshed within 30 days. A rule rejects an item whose provider differs from the room's source.
- `room_playback_state` for SONORA and YouTube rooms only: revision, current queue item, status, position, anchor server time, last editor. Changed only by a SQL function after a role check and a revision check, which a trigger then broadcasts. Spotify rooms have no state row.
- **No `provider_connections` table was built.** Spotify tokens live only in an HttpOnly cookie on the member's own browser, bound to their SONORA user id (`src/lib/music/spotify/connection.ts`). SONORA's database never holds a Spotify token, so there is nothing to delete on disconnect or to leak from a backup. The cookie is removed on Disconnect and on sign-out.

**Page security settings:** SONORA sets no Content-Security-Policy yet (`next.config.ts`). When one is added it must allow the YouTube and Spotify player frames and scripts, and the player frames need `allow="autoplay; encrypted-media"`. The present `Referrer-Policy` already suits YouTube, and `X-Frame-Options: DENY` only stops others framing SONORA, so it does not block these embeds.

**Interface:** a source picker in Create Room (with what each source can and cannot do), a source label on the room card and in the room, and plain states: not connected, connecting, ready, needs a tap, playing, out of step, unavailable, and why. Plus short explanations such as "Spotify plays on your own account; nothing is synchronized".

**Not allowed by design, in every adapter:** downloading, extracting, recording or re-serving Spotify or YouTube audio; routing third-party audio through SONORA servers or through voice chat; hidden or audio-only YouTube; cropping or overlaying Spotify art.

### Prerequisite (now met)

The owner chose "real rooms and music together", so a minimal set of real rooms was built with it: create, join by invite link or code, members, a shared queue, shared playback state, and live updates. Friends, co-host assignment and queue reordering are not built.

---

## 7. Decisions made (2026-12-13)

1. **Scope:** minimal real rooms plus music sources, together.
2. **SONORA Music audio:** shown as "coming soon" (adapter and rights check exist; no audio until licensed tracks are supplied).
3. **Spotify:** adapter built now; works for the app owner and up to five added testers while the Spotify app is in its personal tier.
4. **YouTube:** private rooms only (enforced by the interface, the server and a database rule).

Items you would do outside the code: create a Spotify developer app on a Premium account if you want Spotify; optionally create a YouTube Data API key restricted by referrer; optionally write to Spotify and YouTube for confirmation of group playback.

---

## 8. Sources read on 2026-12-13

Spotify: developer.spotify.com (Terms, Developer Policy, access tiers and user management, Business page, Web Playback SDK, redirect URIs, design guidelines, changelog, 2026-12-08 announcement). YouTube: developers.google.com/youtube (IFrame Player API and revision history, Required Minimum Functionality, Developer Policies, branding guidelines, Data API quota pages), youtube.com/t/terms, support.google.com/youtube/answer/171780. Supabase: supabase.com/docs/guides/realtime (overview, Broadcast, authorization, limits, benchmarks, pricing) and the JavaScript `setAuth` reference.

---

## 9. What was built, and what has and has not been tested

**Built (all uncommitted):** source capability records; queue-link parsing for YouTube and Spotify (host allow-lists); the follow-the-host planner and clock-offset estimate; migration 2 (`supabase/migrations/20261213150000_rooms_queue_playback.sql`); Spotify sign-in with PKCE (`/auth/spotify/start`, `/auth/spotify/callback`) plus token, track and disconnect routes; room Server Actions; `GET /api/v1/rooms/{id}/snapshot`, `GET /api/v1/playback/clock`, `GET /api/v1/realtime/token`; the create-room dialog with a source picker; the rooms list; the room page with YouTube and Spotify panels; the invite page.

**Tested by automated tests (embedded Postgres and unit tests, 478 tests in 24 files, plus lint, type-check and a production build):** the migration's rules (rooms, members, 50-person cap, 10-rooms-per-host cap, queue rules per source, playback revision/clock/author guards, row security for host, member and outsider, broadcast triggers, the `realtime.messages` policy against a stand-in); link parsing; the follow planner; Spotify PKCE (including the RFC 7636 test vector), token exchange and refresh with a fake network; cookie binding; the room command logic; merge rules for late or repeated live updates.

**Checked against the running app, signed out only:** the new pages and routes refuse or redirect visitors who are not signed in; same-site checks reject requests that do not come from SONORA; the server clock answers and is never cached.

**Migration 2 was run on the live project by the owner on 2026-12-13 ("Success, no rows"). Checked afterwards, signed out and read-only with the public key:** all five new tables and the three public functions exist and refuse signed-out access (`permission denied`, not "not found"). This does not test the rules between two signed-in accounts or the Realtime policy.

**Tested live on 2026-12-13 (owner signed in at `http://127.0.0.1:3000`, ONE account, TWO browser tabs, Chrome-based Browser pane, development server):** creating a private YouTube room (saved in the live database, host role set); the room page loading with the member list; **Realtime: the private room channel connected with the cookie session ("Live updates on")**; adding queue items from one tab appeared in the other tab by itself about 2 seconds later (twice); the YouTube IFrame player loaded at 384x216 and reported ready; the host's "Play for everyone" started the video, updated the shared state in the database and showed "playing" in the second tab, which was not following; the second tab then switched on "Follow the host" mid-video and its player joined and played; when the video ended the host's player moved the room on and the room went to "Nothing is playing"; videos whose owners block embedding showed YouTube's own "unavailable" message plus SONORA's explanation and a "Watch on YouTube" link; a background tab paused its player and said why. Found and fixed during this test: pressing a queue button could leave the player scrolled out of view, which made it pause at once (it now scrolls the player into view); the development server needed `allowedDevOrigins: ["127.0.0.1"]` or pages did nothing on that address.

**Spotify, tested live on 2026-12-13 (same account, `http://127.0.0.1:3000`, Browser pane):** the owner connected Spotify through Spotify's own sign-in page (Authorization Code with PKCE; the room showed "Spotify: connected"); the connection cookie, the token route and the refresh-on-demand worked (Spotify accepted the token for `/v1/me` and `/v1/tracks`, 55 minutes left); a pasted `open.spotify.com/track/...?si=...` link was understood and only the track id was stored; the queue row then showed the track name, artist and Spotify's own cover, loaded through the member's connection. Found and fixed: a live refresh could cancel a track lookup and leave the row showing only "Spotify track" (the lookup is now keyed on the track ids and never abandoned). **The Web Playback SDK did NOT start in the Browser pane**: that pane's embedded browser has no Widevine (protected-media) support (`requestMediaKeySystemAccess` for `com.widevine.alpha` is refused), so Spotify's script failed there; SONORA showed its message. **Same test in the owner's own Chrome (Widevine available, Claude in Chrome driving a new tab, same account, still signed in to SONORA with Spotify connected):** "Start Spotify player" reached **"Player ready"** (the tab registered as the Spotify Connect device "SONORA (this browser)"); "Play on my Spotify" on the queued track switched the room to "Now playing for you: Blinding Lights, The Weeknd" and the red message cleared; **Pause and Resume toggled correctly** (checked with a read of the button label before and after each click, twice). That sound actually came out of the speakers was not checked by Claude (the audio runs inside Spotify's own hidden frame); it is for the owner to confirm by ear. **Start-up sign-in message (found in that test, then fixed the same day):** right after "Start Spotify player", Spotify's player can report an `authentication_error` as well as `ready`, so the room briefly showed the red "Spotify did not accept the sign-in" message next to "Player ready" (playback worked regardless). SONORA now holds that one complaint back for 8 seconds (`playerErrorDelayMs` in `src/features/live-rooms/spotify-sdk.ts`, 5 unit tests): if the player becomes ready in that window it is never shown; if the player never becomes ready, or a clearer start-up failure is already on screen, nothing is lost (the clearer message stays); an authentication error after the first 8 seconds, and every other error (`initialization_error`, `account_error`, `playback_error`), is still shown at once. Re-tested live: owner's Chrome, "Player starting…" then "Player ready" with no red message at 1, 4, 10 and 13 seconds (twice, in two rooms); Browser pane (no Widevine), the "This browser cannot run Spotify's player" message stayed unchanged for 13 seconds. It was not possible to force the authentication error to occur in Chrome, so the held-back path itself is covered by the unit tests, not by a live run. The scopes were deliberately NOT widened: SONORA still asks Spotify only for `streaming user-modify-playback-state`; adding `user-read-email user-read-private` (Spotify's tutorial list) would make the consent screen ask for the account's email and subscription type and remains the owner's call.

**Still not covered by that test:** how closely two players stay in step (drift was not measured, only that both play); blocked-autoplay prompt in a browser that actually blocks it; Chrome-based pane only (no Safari or Firefox); a production build (the test used the development server); one account only, so row security between two real accounts is untested; the earlier note that a YouTube error ("did not accept this video link") appeared once on a background tab could not be reproduced.

**NOT tested yet (needs the owner's accounts):** anything else signed in: creating a room, joining by link with a second account, queue changes, row security between two real accounts; **Supabase Realtime private channels with SONORA's cookie sessions** (the token hand-off and the "Allow public access" setting); **Spotify sign-in, token refresh and the Web Playback SDK** (needs the owner's Spotify Premium login at `http://127.0.0.1:3000`); **YouTube embeds**, follow-the-host drift, autoplay blocking and the hidden-page pause in a real browser. Until each of these is run it must be reported as untested.

**Known gaps:** no friends or invitations by name; no co-host assignment screen; no queue reordering; no automatic YouTube titles (would need a Data API key); no SONORA Music audio; Spotify limited to the owner plus five testers; Spotify scopes (`streaming user-modify-playback-state`) may need adjusting on first live use; the official Spotify logo is not added yet (text attribution and links only); no Content-Security-Policy; YouTube drift is corrected by seeking only (no gentle speed nudge, which YouTube does not offer); presence ("who is here right now") is not built, only membership.

## 10. Adding songs from the music pages (discovery Phase F)

Since discovery Phase F, a song does not have to be pasted as a link: any Spotify or YouTube song can be added to a room's queue from its "…" menu ("Add to a room"), a Spotify album from its page, and each room has "Find songs", a search limited to the room's own source. The rules in this document are unchanged: one source per room, only the provider and the id are stored, Spotify rooms are never synchronized, YouTube rooms stay private and use YouTube's own visible player. YouTube titles and thumbnails in a room are now read live from YouTube each time the room opens and are not saved. Full design, tests and limits: [MUSIC_DISCOVERY.md](MUSIC_DISCOVERY.md) section 12.
