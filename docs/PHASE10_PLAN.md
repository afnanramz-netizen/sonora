# SONORA Phase 10: the plan (audit first, nothing built yet)

**Status:** plan approved by you on 2026-12-14 (with my four recommended choices). **Steps 10A, 10B, 10C, 10D and 10E are built, published and approved by you on 2026-12-15** (10A to 10D together with "Approve A B C D", 10E with "Approve 10 E"): [10A](PHASE10A_SOCIAL_FOUNDATIONS.md) `55fe512`, [10B](PHASE10B_LISTENING_RECORD.md) `80e5d90`, [10C](PHASE10C_ACHIEVEMENTS.md) `93481fd`, [10D](PHASE10D_SOCIAL_FEED.md) `a3d512f`, [10E](PHASE10E_DISCOVERY.md) `485adcc`; migrations 13 to 17 are run live and read back. **None of the approvals came with real two-account, real-room or real-unlock tests; those are still not confirmed live** (every table these steps add was still empty at the last read, 2026-12-15). **Step 10F (notifications, polish and the final regression) is built (2026-12-15) and approved by you the same day ("Approve 10F", again without a real two-account test), which completes Phase 10: [10F](PHASE10F_NOTIFICATIONS.md); migration 18 is run on the live project and read back; the code is committed as `7c75475` and pushed. The whole-phase report is [PHASE10_FINAL_REPORT.md](PHASE10_FINAL_REPORT.md).**

Phase 10 is as big as phases 5 to 9 put together, so I propose to build it in six steps (10A to 10F), each with its own migration, tests, report and approval, the way the music-discovery work was split. Nothing in 10B to 10F starts until the step before it is approved.

---

## 1. What the audit found

### Already there, and reused (no second copy of anything)
| Need | What exists | Use in Phase 10 |
| --- | --- | --- |
| Accounts and profiles | `profiles` (username, display name, avatar, `bio` 160 chars, `favorite_genres` and `listening_interests` as tags of up to 8), `avatars` bucket, an edit form with avatar upload and image checks (`lib/profiles/image.ts`) | Keep. Add a cover image and real privacy. Genres and bio need no new columns |
| Favorite artists | `user_followed_artists` (Spotify artist ids; details read live from Spotify) | This is the "favorite artists" list. No new table; the profile gets a switch for showing it |
| Friends | `friendships` (mutual, with requests), `are_friends`, `friend_count`, `list_friendships` | Friends stay as they are. "Follow" is added beside them, not instead |
| Rooms | `rooms` already has `category` (5 fixed), `description`, `cover_path` + `room-covers` bucket, `is_private`, `status`, `max_members`, a discovery index; any signed-in person may read a public room; `discoverRooms()` already searches by words, source and "newest/active" | Public rooms are extended (tags, counts, trending, reporting). **No second room engine** |
| Room history | `room_events` (joined, left, removed, role changes, closed), `room_members` (host, co-host = moderator) | Source for "rooms joined", moderators and community activity |
| Voice | `voice_sessions` (live rows only) | See gap 1 |
| Chat and reactions | `message_reactions`, real notifications with roll-up (`notifications`, `group_key`), `notification_preferences`, `user_presence` | Notifications and preferences are extended; reactions on messages count toward "Community Star" |
| Safety tools | `chat_take(bucket, max, window)` (a per-person rate limit usable for any bucket), `chat_budget`, the private-channel and `realtime.send` pattern, `user_id_from_topic` | Reused for rate limits and live "new items" pings |
| Look and feel | Arctic Glass tokens (`--glass-*`, `--accent*`), `GlassCard`, `Avatar`, `Badge`, `Tabs`, `FilterChips`, `EmptyState`, `Skeleton`, `RelativeTime`, `Modal`, `Switch`; the `motion` package (the current Framer Motion) is installed and used in 11 files | No new packages. Charts are drawn by hand in SVG (no chart library) |
| Tests | DB tests in a real in-memory Postgres per migration, unit tests, mutation checks | Same method |

### Gaps and surprises (these shape the plan)
1. **There is no listening history I can trust.** `user_recently_played` keeps only the last 50 songs, overwrites a song when it is replayed, has no duration, and is **reported by the browser** (`recordPlayAction`). `voice_sessions` rows vanish when someone leaves. So listening time, streaks, "group sessions", Night Owl, First Listen, Music Companion, Voice Pioneer, weekly and monthly summaries and "friends currently listening" **cannot be computed from anything stored today**. A new server-checked listening record is needed (10B), and nothing earlier than its first day can be counted: no past history is invented.
2. **Only one music source can be checked by the server.** SONORA Music is "coming soon" (plays nothing); Spotify rooms are individual (each person plays on their own Spotify; the server never knows what plays); YouTube rooms have a shared server state but **must be private** (YouTube's rules). So the server can *verify* "music is playing" only in private YouTube rooms, while public rooms can only be Spotify. See choice B.
3. **Privacy settings are decoration.** The Privacy tab (profile visible to everyone/friends/private, show activity, show listening history, who may invite) is saved only in the browser and changes nothing. Phase 10 needs them real, in the database (10A).
4. **There is no blocking** (no table, no screen). The brief says "respect blocked users", so a small block feature is needed (10A).
5. **No public profile page exists.** Friend cards link nowhere; only your own `/profile` exists. Viewing other people needs a new page (10A).
6. **Parts of Home, Rooms and Profile are still sample data** (marked "Demo"): the profile counters and activity list, Home's "Friends online" and "Recent activity". Where Phase 10 gives real data, the demo block is replaced and its Demo badge removed. The landing page samples stay.
7. **Genres are not stored anywhere for songs** (tracks are only provider ids; details are read live). "Most-played genres" is only possible for Spotify songs (Spotify gives genres per artist). YouTube videos have none. The chart will say how much is "unknown" instead of guessing.
8. **Public rooms are Spotify-only today**, so a public community is a Spotify room (everyone needs Spotify Premium).
9. **No admin console exists**, so room reports are stored and visible to you in Supabase (and to the room's host), not handled by a moderation team.
10. The mobile tab bar has 5 fixed slots. New pages (Feed, Insights, People) live under Home and the profile menu instead of new bar slots.

---

## 2. Choices I recommend (tell me if you want any different; otherwise I use these)

**A. Privacy defaults (privacy-first, matching the demo settings you already see).** Profile visible to **friends only**; activity shown to **friends**; listening history **hidden**; **nobody is discoverable or followable until they switch "Public profile" on**. Private rooms **never** create feed items, never appear in anyone's "listening now", and are never named to anyone who is not a member. Existing accounts start on these defaults (the old browser-only choices cannot be read by the server, so people pick again).

**B. How listening time is counted (the Spotify question).** Two honest levels, always shown apart:
- **Verified:** the server's own room state says music is playing (private YouTube rooms), the person is a member, their page is visible and connected.
- **Device-reported:** Spotify rooms: the person's own Spotify player says it is playing; the server cannot check that. Counted, labelled "reported by the device", rate-limited so nobody earns more than 1 second per real second.
My recommendation: **both count toward statistics and achievements**, with a clear label on the numbers. The alternative is to count only verified time, which would leave public Spotify rooms with no listening time at all.

**C. Blocking.** A minimal block (block, unblock, a list) that hides both people from each other in the feed, discovery, follow, and Phase 10 profiles, and also stops friend requests, follows and new private conversations between them. That means adding a block check to two Phase 5 and 9 functions (friend request, start conversation), each re-tested. Existing friendships are not deleted automatically: blocking someone also removes the friendship.

**D. The six steps and their order** (below). Privacy and blocks come first because everything else filters through them.

---

## 3. Counting rules (so numbers cannot be inflated)

- **One listening session per person at a time.** A second tab replaces the first (as in voice).
- **A heartbeat every 30 seconds** while the person is in an open room, the page is visible and connected and (verified: the room is playing / reported: the player says playing). The database credits only the time since the last heartbeat, at most 45 seconds each, never more than real elapsed time. A gap longer than 90 seconds ends the session: **disconnected or background time earns nothing.** Heartbeats cannot be sent faster: extra ones credit nothing.
- **A session qualifies after 2 minutes of credited time.** "First Listen" needs one. A session is a **group session** only for the minutes at least two members were both heartbeating in the room; it counts for "Music Companion" after 2 qualifying minutes shared.
- **Night Owl:** a qualifying session of at least 20 credited minutes between 00:00 and 05:00 in the person's own time zone (a validated setting stored with their privacy settings).
- **Voice Pioneer:** a voice session of at least 2 minutes with another member present (credited from the voice heartbeat that already exists: one small addition to that Phase 7 function).
- **Room Explorer:** ten distinct rooms joined, from `room_events`. **Room Creator:** the first room created. **Social Butterfly:** five accepted friendships. **Community Star:** 50 reactions received on messages and feed items **from other people** (own reactions never count; one reaction per person and item counts once).
- Duplicates: a unique key per session, credit tied to `last_credit_at` (a repeated call credits nothing), unique `(user, achievement)` so nothing unlocks twice, a unique key on every feed event.
- Everything is computed **in the database from the ledger and existing tables**. The browser can only say "I am here"; it never submits progress, minutes or an unlock.

---

## 4. The build, step by step

**10A: Foundations (privacy, blocks, follow, real profiles).** Migration 13: `user_privacy` (profile visibility, who sees activity, history, achievements and favorite artists, public/discoverable, time zone), `user_blocks`, `user_follows`, a profile cover (`cover_path` + a `profile-covers` bucket with the same checks as avatars), privacy-aware functions for reading someone else's profile. Pages: public profile at `/u/<username>` (header with cover and avatar, stats from real data, genres, favorite artists, friends/followers, buttons Follow / Add friend / Message / Block), your own profile upgraded, Settings → Privacy made real, block list. Removes the demo counters on the profile. **Needs you to run migration 13.**

**10B: Listening record and analytics.** Migration 14: `listening_sessions` and the heartbeat function with the rules in section 3, a small `track_genres` cache (filled by the server from Spotify, never by the browser), per-day rollup, functions for totals, genres, active days, streaks, companions, weekly and monthly summaries. A `/insights` page: totals, per-day chart, genre bars, streak, companions, week and month switch, date range, empty states. Shown only to the owner unless they allow friends. **Needs migration 14. Nothing before the first day it runs can be counted.**

**10C: Achievements.** Migration 15: `achievement_definitions` (code, name, category, rarity, rule key, target) and `user_achievements` (unique per person and achievement); one server function evaluates every rule and unlocks; adding an achievement later is one new row plus a rule. The 8 achievements, progress ("3 of 5 friends"), history, a badge showcase on the profile, an animated reveal, and unlock notifications.

**10D: Social feed.** Migration 16: `activity_events` (written only by server functions at the source, with a unique dedupe key), `activity_reactions`, a keyset-paged feed function that applies privacy, blocks and ranking (recency, friend before follow, interest overlap), filters (All, Friends, Rooms, Achievements). Event kinds: opened a public room, joined a public room, finished a qualifying session in a public room, unlocked an achievement, started following. *As built: the session item appears when a session reaches 2 minutes (a session has no clean end); the feed shows you, your friends and people you follow only (strangers' public rooms are Discover, 10E); a fifth privacy choice "Who can see your activity" and a "Listening now" card were added; Community Star also counts feed reactions; removing your own items was added.* A private channel per person for "new activity" pings (no global subscription). Page `/feed` and a feed block on Home replacing the demo list.

**10E: Discovery and communities.** Migration 17: room tags (`rooms.tags`), `room_reports`, member and activity counts; trending (joins and activity in the last 24 hours) and popular (members) lists; people suggestions with the reason shown ("2 mutual friends", "shared: indie, jazz"), search and filters; follow/unfollow everywhere. A "community" is a public room, with its moderators shown. Extends the existing Rooms page and `discoverRooms`; private rooms stay invitation-only and are never returned. *As built: room reporting is open to anyone who can see a public room and is read by the host and moderators (without the reporter) and by you in the dashboard; a `/people` page with explained suggestions and a search was added; "Popular" is the old `active` sort; bell notifications for reports stay in 10F.*

**10F: Notifications, polish and final regression.** Extend `notifications` and `notification_preferences` (new follower, achievement, community activity, room recommendation), with roll-up so people are not spammed and a daily cap on recommendations; settings switches; final responsive and light/dark pass; the full regression list; the final report. *As built: migration 18 adds six kinds (follower, achievement, feed reaction, room report, room join, room suggestion), four switches (suggestions are off by default), at most one suggestion a day looked for at most hourly from the presence ping, and clean-ups when a line stops being true; reports never name the reporter.*

Each step ends the usual way: tests, a report, what I could and could not check, and a stop for your approval.

---

## 5. Design direction (from your three pictures)

I take the structure, not the content: no photos, artist names or numbers from the pictures are used. From the **first**: a quiet glass sidebar with sections, a hero header with pill actions (Play/Follow style) and a calm list below. From the **second**: a profile card with avatar, name, small stats line, "you both love" chips, bio card and Follow / Message / Share buttons; matching dark and light versions. From the **third**: a bento grid of glass tiles (profile, sessions list with a small waveform-style bar and duration, leaderboard list, tab pills). The map tile is not used (no location data exists and I will not invent any). Arctic Night and Arctic Pearl, silver Liquid Chrome accents, `motion` for transitions (reduced-motion respected), no neon.

## 6. Security and privacy rules for all steps

- Same pattern as phases 7 to 9: new tables locked from browsers (RLS on, no table rights); reads and writes only through functions that read `auth.uid()` themselves; `search_path = ''`; no service-role key in any browser code; rate limits per person in the database.
- Every feed item, suggestion, profile field and statistic goes through one visibility check that considers: the owner's privacy settings, blocks both ways, friendship/follow, and room privacy.
- Images: same type, size and first-bytes checks as avatars; files only in the owner's folder.
- No real data is faked. An empty place says so.

## 7. Testing, and what I cannot test alone

I will test every step with real SQL in an in-memory Postgres using several fake accounts (this is how "user A does X, user B sees Y" and "blocked users never see each other" are proved), unit tests, deliberate-break (mutation) checks, a real-browser check on localhost, type check, lint and build. **I cannot log in as other people on your live site.** So the live two-account checks (your list items 1 to 34 that need two real people) will be listed with exact steps and marked "built and tested, not yet confirmed live" until you and your brother run them and I read the result back from the database, as with Phase 9.

## 8. Known limits, said up front

- No past listening is counted; history starts when 10B goes live.
- Spotify time is "reported by the device" (choice B). Public communities are Spotify-only rooms.
- Genre statistics cover Spotify songs only; the rest shows as "unknown".
- Room reports go to a table you read in Supabase; there is no moderation console.
- Six migrations (13 to 17, and one for 10F if needed) for you to run by hand, one per step, never before the step is approved.
- The user count today is tiny, so feeds, suggestions and "trending" will often be empty; the empty states will be real, not filled with samples.

## 9. What I need from you

1. Approve this plan, or change it (especially choices A to D).
2. Say "start 10A" when you are ready. I will then build 10A only, test it, report, and stop.
