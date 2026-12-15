# SONORA Phase 10: final report

**Status:** all six steps (10A to 10F) are built, published and **approved by you on 2026-12-15** (10A to 10D with "Appprove A B C D", 10E with "Approve 10 E", 10F with "Approve 10F"), so **Phase 10 is approved as delivered**. Approval is for the build; it never came with a reported real two-account test (section 8). Migration 18 was run by you and read back from the dashboard on 2026-12-15; the 10F code was **committed as `7c75475` and pushed on 2026-12-15** (Vercel builds `main` automatically). **Phase 11 has not been started.**

**The most important thing to know:** every step was approved **without** a reported real two-account, real-room or real-unlock test. Everything below marked "tested" was tested **on one machine, in an in-memory database, with fake accounts**, plus read-only looks at your real app. **No second real person has used any Phase 10 feature yet.** The last read of your real database (2026-12-15) showed every table Phase 10 adds with about 0 rows. Section 8 lists, item by item, what is proven and what still needs you and your brother.

Reports per step (each has its own file list, rules, tests and limits): [10A foundations](PHASE10A_SOCIAL_FOUNDATIONS.md), [10B listening record and Insights](PHASE10B_LISTENING_RECORD.md), [10C achievements](PHASE10C_ACHIEVEMENTS.md), [10D social feed](PHASE10D_SOCIAL_FEED.md), [10E discovery](PHASE10E_DISCOVERY.md), [10F notifications](PHASE10F_NOTIFICATIONS.md); the plan and the audit are in [PHASE10_PLAN.md](PHASE10_PLAN.md).

## 1. What Phase 10 added (implemented)

| Step | What you get | Commit | Migration |
| --- | --- | --- | --- |
| 10A | Real privacy settings (profile, artists, history, achievements, activity), blocking, follow and unfollow, public profiles at `/u/<username>` with a profile cover, a real profile page | `55fe512` | 13 `social_foundations` |
| 10B | A server-checked listening record (heartbeats, counting rules, no past history invented), the Insights page (totals, per-day chart, genres, streak, companions, weekly and monthly summaries, date ranges), time zone setting | `80e5d90` | 14 `listening_record` |
| 10C | Eight achievements with progress, history, a profile badge showcase, an animated reveal and the Achievements page; server-side evaluation only | `93481fd` | 15 `achievements` |
| 10D | The social feed (Friends, Rooms, Achievements filters; reactions; pagination; a private live channel per person; "Listening now"), the Home feed block, removing your own items | `a3d512f` | 16 `social_feed` |
| 10E | Room tags, a richer public-room list (search, filters, sorts, moderators, listening-now and joined-today counts, friends here), room reporting, the People page with explained suggestions | `485adcc` | 17 `discovery` |
| 10F | Bell lines and switches for new followers, achievements, feed reactions, room reports, room joins and (opt-in) room suggestions; the final regression pass | `7c75475` | 18 `notifications` (**run live 2026-12-15, read back**) |

## 2. Database migrations (run by you, in order, in the Supabase SQL Editor)

13 `20261214250000_social_foundations.sql`, 14 `20261214260000_listening_record.sql`, 15 `20261214270000_achievements.sql`, 16 `20261214280000_social_feed.sql`, 17 `20261214290000_discovery.sql` (all five **run live and read back from the dashboard**), 18 `20261214300000_notifications.sql` (**run live 2026-12-15 and read back: 226 functions, 8 triggers, the new columns and indexes**). All are safe to run twice. I never ran any of them myself.

## 3. New database entities

- **Tables (all with Row Level Security on, no policy and no browser rights):** `user_privacy`, `user_blocks`, `user_follows` (10A); `listening_sessions`, `listening_days`, `listening_tracks`, `listening_companions` (10B); `achievement_definitions`, `user_achievements`, `voice_credit` (10C); `activity_events`, `activity_reactions` (10D); `room_reports` (10E). **No new table in 10F** (it extends `notifications` and `notification_preferences`).
- **New columns:** `profiles.cover_path`; `user_privacy.time_zone`, `achievements_visibility`, `activity_visibility`; `rooms.tags`; `notifications.event_id`, `subject_room_id`, `code`; `notification_preferences.follows`, `achievements`, `community`, `recommendations`, `recommend_checked_at`.
- **Functions:** about 50 new, almost all `security definer` with an empty `search_path`; the app-facing ones are callable by signed-in people only (never `anon`) and read `auth.uid()` themselves; helpers and trigger functions are closed to browsers. Replaced (same names, kept compatible): `send_friend_request`, `get_profile`, `effective_privacy`, `get_my_privacy`, `set_my_privacy`, `voice_heartbeat`, `achievement_progress`, `discover_rooms`, `get_notification_preferences`, `set_notification_preferences`, `list_notifications`, `touch_presence`.
- **Triggers** that record things (all swallow their own errors, so a failure can never block a join, follow, unlock, reaction, report or session): see each step's report.
- **Realtime:** one new private channel per person, `feed:<user id>`, with one policy so only its owner can receive; nothing can be sent from a browser. (The chat's `inbox:<user id>` channel is reused for the new bell lines.)

## 4. Row Level Security and policy changes

- Every new table: RLS on, **no policy and no table rights for browsers**; all access is through functions. (Verified on the dashboard for each of 10A to 10E: "API Disabled" / "cannot be accessed via the Data API".)
- Changed rights: `profiles.cover_path` and `rooms.tags` are writable by the signed-in owner/host through the existing row rules (column-level grants).
- New policies: four storage policies for `profile-covers` (10A), one realtime policy `feed_owner_receives` (10D).
- Nothing existing was loosened. Blocking added a block check to two Phase 5 and 9 functions (friend request, start a conversation).

## 5. Storage changes

- New bucket **`profile-covers`** (public by address like avatars, random file names, 2 MB, JPEG / PNG / WebP) with four policies tied to the person's own folder. Uploads are checked for type, size and first bytes in the server route before they reach Storage.
- No other storage change. A deleted account leaves its picture files in Storage (the database rows go).

## 6. Environment variables

**None new** in Phase 10. (Still open from before: `GIPHY_API_KEY`, which you put in `.env.local` and Vercel yourself.) No service-role key is used in any browser code (tests forbid it).

## 7. Files

Counted against the last commit before Phase 10 (`91d2321`): **129 files changed, 17,713 added and 289 removed lines for 10A to 10E**, plus the 10F files below.

- **Created, by area:** migrations (6); database tests (`tests/db/*-migration.test.ts`, 6 files) and unit tests (13 files: social, insights, achievements, feed, discovery); `src/lib/social`, `insights`, `achievements`, `feed`, `people` (about 30 files: types, readers, wording, queries); `src/features/social`, `insights`, `achievements`, `feed`, `discovery` (components and Server Actions); the pages `/u/[username]`, `/insights`, `/achievements`, `/feed`, `/people`; two API routes (`profiles/me/cover`, `insights/genres`); `src/components/layout/notification-row.tsx` (10F); the plan and six step reports in `docs/`.
- **Modified:** the profile, settings, dashboard (Home), rooms (list, room page, create and settings forms), navigation, route protection and friends screens; `src/lib/rooms/*` (discovery, tags, reports); the messaging types, wording, backend, controller and settings (10F); the bell; `docs/API_CONTRACTS.md`, `DATABASE_SCHEMA.md`, `SECURITY_PLAN.md`, `DEVELOPMENT_PROGRESS.md`.
- **Removed:** `profile-view.tsx` (replaced by the new profile screen).
- Git shows the exact list: `git diff --name-status 91d2321` (then the 10F working-tree changes).

## 8. Your 34 test items: what is proven and what is not

"Automated" = real SQL in an in-memory Postgres with several fake accounts, plus unit tests, run by me. "Needs real accounts" = I cannot sign in as other people on your live site.

| # | Item | Proven by me | Still needs real accounts |
| --- | --- | --- | --- |
| 1-3 | A completes a session; activity appears; B sees permitted activity | automated (listening record + feed: a qualifying session records one item; friends and followers see it; strangers do not) | a real session by you or your brother, seen by the other |
| 4-5 | Reactions; pagination | automated (toggle, counts, the eight emoji only; keyset paging, filters) | real taps in two browsers |
| 6 | Feed privacy | automated (everyone / friends / nobody, blocks, private rooms never recorded) | a real second account |
| 7 | Customise profiles | automated (actions and database rules); looked at read-only in a real browser | a real save by you |
| 8-9 | Avatar and cover upload | automated with fake storage (checks, folder rules); the avatar path existed before Phase 10 | a real cover upload to real Storage |
| 10 | Privacy settings | automated (every visibility value, both directions) | a second real account looking at your profile |
| 11-13 | First Listen; progress; no duplicate unlocks | automated (unlock rules, thresholds, one row per person and achievement) | a real unlock (nobody has one yet) |
| 14 | Unlock notifications | automated (the database makes one line, rolled up, respecting the switch; the screen wording is tested) | seeing the real bell line |
| 15 | Manipulation fails | automated (no browser write rights; the app code has no call that could submit progress; deliberate-break checks) | n/a |
| 16-17 | People recommendations; follow and unfollow | automated (each reason, weights, privacy, blocks) | two real discoverable accounts |
| 18-19 | Room discovery; filters | automated (every filter and sort, tags, search, paging); looked at read-only in a real browser | real public rooms with tags |
| 20 | Private and blocked users respected | automated (both directions, private rooms never listed) | real accounts |
| 21-25 | Listening time, weekly and monthly numbers, group sessions, no inflation | automated (heartbeat caps, gaps, day buckets in the person's time zone, shared minutes, duplicates) | real music in a real room; verified time exists only for private YouTube rooms, Spotify time is "reported by the device" |
| 26-34 | Regression: sign-in, friends, rooms, synced music, voice, screen share, room chat, private messages, media | the earlier suites for each (about 2,700 tests) still pass; older database tests were also re-run against stacks with the newer migrations; the signed-in pages were swept on localhost in dark and light and on a phone width; the deployed site's routes answer as before | a real two-person run of synced music, voice, screen share and chat after Phase 10 (these were live-tested at their own phases, not again after Phase 10) |

## 9. Test results (all on one machine, with fake accounts)

- **Whole project: type check clean, lint clean (no warnings), production build succeeds, 2,745 tests in 102 files** (at the start of Phase 10 there were about 2,100 tests; each step added its own: 10A 137, 10B 116, 10C 95, 10D 132, 10E 98, 10F 72). All pass; the one older flaky test (`listening-engine-migration`, Phase 6) fails on some runs by itself and is untouched.
- **Database tests:** one file per migration, real SQL in an in-memory Postgres with several fake accounts: `social-foundations` (10A), `listening-record` (10B), `achievements` (10C), `social-feed` (10D), `discovery` (10E, 55 tests) and `notifications` (10F, 59 tests), on top of the earlier phases' files.
- **Deliberate-break checks (every step):** about 65 + 82 + 105 + 155 + 129 + 123 = about 660 breaks of the migrations and about 31 + 29 + 25 + 52 + 65 + 40 = about 240 of the app code. Every one that changed behaviour ended up caught; each step's report lists the few that cannot be seen (equivalent breaks) and which gaps the slipped ones exposed (each became a new test).
- **Real browser, read only:** the new screens were looked at on localhost in dark and light and at phone width, on temporary pages of made-up data (all deleted) and on your real account where reading is harmless; each step's report says which screens were seen and how. **10F final sweep (2026-12-15):** ten signed-in pages in dark and light at phone and desktop width: no sideways scrolling, no error screens, no server errors. Not opened on your real account: Insights and Achievements (their first visit writes).
- **Database read-backs after you ran each migration** (13 to 17): tables, columns, policies, functions, triggers, the bucket and its policies, all matched; the 10E read-back also confirmed browsers have no access to `room_reports`.
- **Deployed site (signed-out):** the new pages redirect to sign-in (307), `/` answers 200, the discovery API answers 403 without a session.

## 10. Known limitations (Phase 10 as a whole)

- **No real two-account test exists for any step.** See section 8.
- **No past listening is counted**; history starts when migration 14 went live (2026-12-15). Spotify time is "reported by the device" (the server cannot check it); only private YouTube rooms are server-verified. Public communities are Spotify-only rooms.
- **Genre statistics cover Spotify songs only**; the rest shows as "unknown".
- **Feeds, suggestions and trending will often be empty** with a handful of accounts, and say so honestly (no sample data was added). The Home "Friends online" and "Recommended rooms" cards and the demo rooms are still sample data (marked).
- **Reports** are read by the host, the moderators and you in the dashboard; there is no moderation console and nothing happens automatically.
- **Notifications are in the app only** (no email, no browser or phone push); suggestions need an open page (they ride on the "I am here" ping) and are opt-in.
- Old activity events, reports and notifications are kept (the feed shows 30 days; no clean-up job).
- People search reads every profile (fine for thousands, would need an index at scale).
- One older test, `listening-engine-migration` "puts each new song after the last one", is flaky on its own (Phase 6, ties on creation time); not touched.
- Still open from before Phase 10: the GIPHY key, the two-person Phase 9 test, the duplicate Vercel project `sonora` to delete, a real phone/TURN test of screen sharing.

## 11. How to test Phase 10 for real (with your brother)

Each step report has its own numbered list (10A section 6, 10B, 10C, 10D, 10E section 6, 10F section 6). In short, with both of you signed in on different devices:
1. Set both profiles to **Everyone**, add the same favourite genres, become friends, follow each other, then block and unblock (profiles, privacy, People, blocks).
2. Create a **public Spotify room with tags**; have the other join; play music with the page open for over two minutes (the Feed, Insights and Achievements should record it; **a private YouTube room** is the only place the server can verify the music is playing).
3. React to each other's feed items; unlock an achievement; report a room; join a room.
4. Switch the **Social notifications** on and off (after you run migration 18).
5. Tell me; I read the tables back from your dashboard and compare with what you saw.

## 12. What I need from you
- Phase 10 is approved. The real two-account tests are still open (section 11); tell me when you run them and I read the tables back from your dashboard.
- For 10F: migration 18 is run and the code is pushed (`7c75475`); the real two-account test is next.
- Say when you want to start **Phase 11** (not started).
