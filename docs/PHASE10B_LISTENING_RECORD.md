# SONORA Phase 10B: the listening record and Insights

**Status:** **Approved by you on 2026-12-15** ("Approve A B C D", for steps 10A to 10D together). Built 2026-12-15; **committed as `80e5d90` and published.** **Migration 14 was run on the live project by you on 2026-12-15 and read back from the dashboard (section 4a).** **The approval did not come with a reported two-account, real-room or real-unlock test, so those are still NOT confirmed live:** at the last read of your database (2026-12-15, estimated row counts) every table these four steps add was still empty (friendships, follows, blocks, privacy rows, listening sessions and days, achievements, feed items and reactions: all 0). In particular **nothing has been counted for real yet**: the counting has never run against a real room (sections 5 to 7 are exact about what was and was not).

This is the second of six steps of Phase 10 (see [PHASE10_PLAN.md](PHASE10_PLAN.md)). **Step 10A was published first** (it has since been approved, together with 10B to 10D, on 2026-12-15; its two-account test is still not done). 10B builds the trustworthy listening record that statistics, streaks and achievements need, and your Insights page. The feed, achievements, discovery and notifications are later steps and are **not** built.

---

## 1. What you get

- **A listening record that cannot be inflated.** While you play music in a room, your page tells SONORA every 30 seconds that it is there, visible and playing. The database counts only the real time between two such moments. Nothing earlier than the day migration 14 runs can ever be counted, and nothing is guessed or filled in.
- **An Insights page** (new "Insights" item in the menu, `/insights`): time listened with a comparison to the period before, verified and "reported by your player" time kept apart, sessions, active days, your day streak (current and longest), time listened together with others, a day-by-day chart (drawn by hand in SVG, with the numbers also in a hidden table for screen readers), your most-listened songs, your genres, the people you listen with, a "How this is counted" explanation, and ranges: last 7 days, last 30 days, this month, last month, last 12 months, or any two dates. Weekly and monthly views are the 7-day and month ranges. Proper empty states say what is missing and why.
- **Private by default and by design:** only you can read your own record. There is no switch to show it to others in this step, because nothing would read it.
- **A time zone** for counting days, streaks and "night" in your own day. The first visit to Insights saves this device's zone for you (a display preference, nothing private); later it only offers to switch if this device is somewhere else.
- **Clear my listening history** (with a confirmation) erases your sessions, days, songs and companions. Nobody else's record changes.

## 2. The counting rules (the heart of this step)

- **The browser can only say where it is.** A heartbeat carries the room, this page's own random id, "my player is playing", "this page is visible" and (Spotify) which song. It never carries minutes or a total, and a test forbids it from ever doing so.
- **The database credits only real elapsed time:** the time since your previous heartbeat, **at most 45 seconds each**, and only if **both** that heartbeat and this one were good. A pause, a hidden page, a closed page or a missing heartbeat earns nothing. Sending heartbeats faster earns nothing extra (time between them is all that counts) and is rate limited (8 a minute). Up to 30 seconds at the end of each listening stretch is not counted: counting always errs low.
- **What "good" means:** the page is visible and the player is playing, and, in a YouTube room, the room's own saved state also says the music is playing and you are following the room. A YouTube video's identity comes from the room's saved state, never from the page.
- **One session at a time:** a second tab, a second room or a second device cannot earn while the first is alive (it is answered "replaced"). A silence of more than 90 seconds ends a session; the next heartbeat starts a new one.
- **Qualifying:** a session counts after **2 minutes** of credited time (once); a day is **active** from 2 minutes in total.
- **Listened together:** credited only while at least one other member of the same room also had a good heartbeat in the last minute (never someone either of you blocked). Companions are the people you shared that time with (a minute or more), at most 5 shown, at most 10 others looked at per heartbeat.
- **Night:** credited time between 00:00 and 05:00 in your own time zone (stored now, used by the Night Owl achievement in 10C).
- **Two trust levels, always shown apart:** **Verified** = YouTube rooms (the server's own room state agreed). **Reported by your player** = Spotify rooms (each person plays on their own Spotify; only the player says it is playing, and SONORA cannot check that). Both count in totals; the page never mixes them up.
- **Hidden pages:** a hidden tab earns nothing in either kind of room (YouTube already pauses its video when hidden). This is deliberate, even though music may still be audible in a hidden Spotify tab.
- **Genres** are read **now**, from Spotify, with your own connection, for your 40 most-listened Spotify songs in the range. They are not stored anywhere (so nobody can plant one) and the page says how many of the songs had a genre. A song counts for every genre of its artists, so the bars show reach and do not add up to 100%. YouTube videos have no genre and are never guessed.

## 3. What was built

### Database (migration 14: `supabase/migrations/20261214260000_listening_record.sql`)
Safe to run twice; it only adds. Run it **after migrations 1 to 13.**

| New | What it is |
| --- | --- |
| `user_privacy.time_zone` | The person's own time zone (null = UTC). Checked by shape and by asking the database whether it knows the zone. |
| `listening_sessions` | One row per session: page id, room (kept as empty if the room is deleted), source, last heartbeat, whether it was good, credited / shared / night seconds, when it qualified. |
| `listening_days` | Seconds per person, day and source (shared, night, qualifying sessions too). |
| `listening_tracks` | Seconds per person, day and song (the id format is checked by the table). |
| `listening_companions` | Seconds shared with each other member, per day. |
| functions you call | `listening_heartbeat`, `get_listening_summary`, `get_listening_top_tracks`, `clear_my_listening_history`, `get_my_time_zone`, `set_my_time_zone` (signed in only; `anon` cannot call them). Helper `valid_time_zone` is not callable by browsers. |

**Row Level Security:** all four new tables have RLS on, **no policy and no table rights for browsers**; everything is a function that reads `auth.uid()` itself, `search_path = ''`, per-person rate limits in the database (heartbeat 8 a minute, summary 60 a minute, time zone 20 an hour, clear 5 an hour). One person's heartbeats are handled one at a time (an advisory lock). Account deletion removes the record; room deletion keeps it.
**Storage changes:** none. **Environment variables:** none.

### App code
- **New:** `src/lib/insights/` (types, date ranges and wording, reading the database answer, genre sums, schemas, server reads); `src/features/insights/` (the heartbeat hook, two actions, the Insights screen, chart, sections and controls); `src/app/(app)/insights/page.tsx`; `src/app/api/v1/insights/genres/route.ts`.
- **Changed:** `active-room.tsx` (YouTube rooms: starts the heartbeat while the member's own player is playing and following), `spotify-room.tsx` (Spotify rooms: same, with the song id), `src/config/nav.ts` and `mobile-tab-bar.tsx` (the Insights menu item, off the five-slot phone bar), `src/lib/auth/routes.ts` (`/insights` is signed-in only), `taste-sections.tsx` (one hook is now shared).
- **Before migration 14 is run:** `/insights` says "Insights are not available yet"; a playing page's heartbeat is refused once and then that page stops asking; rooms, music, chat and everything else are unaffected.

## 4. Tests and results (all done on one machine, with fake accounts and a pretend clock)

- **Whole project: type check clean, lint clean (no warnings), production build succeeds, 2,348 tests pass in 91 files (116 new).**
- **Database tests (63, real SQL in an in-memory Postgres, on top of migrations 1 to 13):** the four tables and the helper are shut to browsers; the heartbeat credits exactly the real time (30, 60, 77 seconds), never from the first heartbeat, never more than 45 per gap, nothing for a pause, the first beat after it, a hidden page, a room paused in the database, a room with no song, a second page, a second room (even the same page), a silence over 90 seconds (starts a new session); the 9th heartbeat in a minute is refused; sessions qualify exactly once at 2 minutes; members only, open rooms only; one person's heartbeat never touches another's record; room deletion keeps history, account deletion removes it; YouTube songs come from the room's own state, a Spotify song only if it is in that room's queue; verified and reported kept apart; shared time only with a good, recent, unblocked member of the same room; companions both ways and at most 10 at once; night time and days follow the person's own zone; table rules; the summary (empty and zero-filled, range limits, own data only, both ends included, source split, active day at 2 minutes, previous period, streaks including the "yesterday keeps it alive" and "a short day does not extend it" cases, top songs, companions without blocked people, 60 reads a minute); the Spotify song list; clearing history.
- **App tests (53 new):** date ranges and every odd address, wording of durations, percent change, grouping 366 days into at most 40 bars without losing a second, reading the database answer, the Spotify link, genre sums; both actions; the genre route (guard first, range checked, only the person's own songs asked about, at most 80 artists, plain reasons for every failure, no token ever sent back); safety-net checks (no secret key, no HTML, no direct table reads, the heartbeat carries only presence, the route is guarded, the page is protected).
- **Deliberate-break checks:** I broke the migration in 82 ways and the app code in 29. All were caught; **3 slipped through at first** (the same page earning in a second room, a song's time not adding up across heartbeats, and one test that did not break what it meant to) and **one more** (the 80-artist limit), and I added tests until each was caught.
- **Two real bugs found by the tests and fixed:** the list of companions took the top five **before** removing blocked people (so blocking someone left fewer than five); and the genre route would have crashed on an empty row from the database.
- **Real browser, read only** (localhost, signed in as you, plus a temporary page of made-up numbers that I deleted): the full page, the empty state, 7 and 30 day ranges and a phone width; the chart, songs (a real YouTube video name was read), the "not available yet" genre message, companions, how-it-is-counted, the time zone line (it noticed this browser is in Asia/Calcutta). One real layout bug found and fixed: a long time such as "10 h 27 min" wrapped badly on a phone. Against your real project (migration not run): `/insights` says "Insights are not available yet", and your room page loads normally with the new heartbeat in place.

### 4a. After you ran migration 14 (read back from your live project, read only)
- **Dashboard:** `listening_sessions` (12 columns), `listening_days` (7), `listening_tracks` (5) and `listening_companions` (4) exist and are empty, each with Row Level Security on, **no policies** and "API Disabled" (browsers cannot touch them). `user_privacy` now has 6 columns (the new `time_zone`). All 6 new functions and the helper `valid_time_zone` are present with the expected arguments.
- **Not done on purpose:** I did **not** open the Insights page on your real account, because the first visit saves your device's time zone (a small write to your data) and I said I would change nothing. That first visit, and everything that follows, is part of your test below. I played nothing and wrote nothing.

## 5. What is implemented but NOT tested for real
Everything in sections 1 to 3 is built. **Not tested against a real Supabase project or with a real room:**
- migration 14 has run on your project and what it created is confirmed (4a), but nothing has been **written** through it yet (no heartbeat, no time zone);
- the heartbeat in a real browser against a real room: that a playing YouTube room and a playing Spotify room really send it, that it really stops on a pause, a hidden tab and leaving, and that a real count appears on Insights. (The heartbeat hook runs only in a browser and has no automated test; the database side of it is tested thoroughly.)
- the genre chart with a real Spotify connection (the "not connected" and "unavailable" sentences were seen);
- group time and companions with two real accounts.

## 6. How to test it (one person is enough; a second makes it better), after you run migration 14
1. **Run migration 14** (tell me and I will copy it to your clipboard; then I read it back from the dashboard).
2. Publish (done: committed as `80e5d90`).
3. Open **Insights**: it says "Nothing counted yet". The first visit also saves this device's time zone.
4. **YouTube room (verified):** open your room, add a video, turn **Follow the host** on and press play. Keep the tab in front for about **3 minutes**. Open Insights: you should see about 2 to 2 and a half minutes, 1 session after 2 minutes, "Verified". Then **pause** for a minute and **switch to another tab** for a minute: the time must not grow.
5. **Second tab:** open the same room in a second tab and press play there too: the total must not double.
6. **Spotify room (reported):** in a Spotify room (Spotify Premium needed) play a song from the queue for about 3 minutes: "Reported by your player" grows; the song appears under Most listened songs and, with Spotify connected, Genres appears.
7. **Together:** you and your brother both playing in the same room for a couple of minutes: "Listened together" grows and each of you is in the other's "Who you listen with".
8. **Clear my listening history** empties everything (ask me first if you want to keep what you have counted).
9. **Regression:** sign in and out, friends, rooms, synced music, voice, screen share, chat, private messages, files, profiles and Settings.
Then tell me, and I will read the rows back (`listening_sessions`, `listening_days`, `listening_tracks`, `listening_companions`) from your dashboard and compare them with what you saw.

## 7. Known limitations
1. **No history before migration 14 runs, ever.** Statistics, streaks and the later achievements start from the first counted listen.
2. **Spotify time is "reported by your player"** and cannot be checked by SONORA. Someone determined could send false heartbeats, but only ever earn at most one second per real second, in one place at a time, in a room they are a member of.
3. **A YouTube room only counts you while you follow the room** (the "Follow the host" switch); watching on your own earns nothing, because the room's saved state says nothing about what your player is doing.
4. **Time is counted in 30-second steps** and the last partial step of each stretch is dropped, so Insights always errs low (about half a minute per stretch).
5. **Genres cover only your 40 most-listened Spotify songs of the range**, need your Spotify connection, and are not stored. YouTube has none.
6. **Companions:** a heartbeat looks at no more than 10 other members at once, and a person needs a minute together to be listed.
7. **Changing your time zone does not re-date past days** (they stay where they were counted).
8. **Insights are visible only to you.** Showing them to friends, and listening activity in the feed, come with the feed step (10D) and their own switches.
9. **A hidden Spotify tab earns nothing**, even if music is audible (deliberate).
10. Voice time (for the Voice Pioneer achievement) is **not** recorded yet; it will be added to the existing voice heartbeat in 10C.
11. A page that cannot reach the server simply earns nothing for that time (never a guess).

## 8. What I need from you
- 10B is approved (2026-12-15). The real-room test of the heartbeat is still open: when you run it, tell me and I will read `listening_sessions` back from your dashboard.
- ~~Run migration 14~~ Done by you, and read back (4a).
- Tell me when to commit and publish (this step is **not** committed yet), then try the steps in section 6. (On your own computer it already works, because it uses the same database.)
- The GIPHY key and the two-person Phase 9 test are still open from before.
