# SONORA Phase 10C: achievements

**Status:** **Approved by you on 2026-12-15** ("Approve A B C D", for steps 10A to 10D together). Built 2026-12-15; **committed as `93481fd` and published.** **Migration 15 was run by you on the live project on 2026-12-15 ("Success. No rows returned") and I read it back from the dashboard** (section 5 says exactly what that proves). **The approval did not come with a reported two-account, real-room or real-unlock test, so those are still NOT confirmed live:** at the last read of your database (2026-12-15, estimated row counts) every table these four steps add was still empty (friendships, follows, blocks, privacy rows, listening sessions and days, achievements, feed items and reactions: all 0). In particular **no achievement has ever been unlocked for real**: the engine has never run for a real action (sections 5 to 7 are exact about what was and was not).

This is the third of six steps of Phase 10 (see [PHASE10_PLAN.md](PHASE10_PLAN.md)). **Steps 10A and 10B were published first** (all of 10A to 10D were approved together on 2026-12-15), and neither has had its real two-person or real-room test. 10C builds on them: it measures what 10B records (listening) and what 10A made possible (friends, privacy, blocks). The feed, discovery and the rest of the notifications are later steps and are **not** built.

**One change to the plan, on purpose:** the plan listed "unlock notifications" here. In this step an unlock is announced by the **animated reveal** (and "New" tags on the Achievements page). The **entry in the notification bell, and a switch for it in the notification settings, are moved to step 10F**, where all the new notification kinds (new follower, achievement, community, recommendation) are added together. Doing them now would mean changing the Phase 9 notification functions twice. Nothing is lost: nothing here depends on it.

---

## 1. What you get

- **Eight achievements, decided by the database from real records:**

| Achievement | How it is earned | Rarity |
| --- | --- | --- |
| First Listen | One real listening session: 2 minutes of credited listening (10B's rule) | Common |
| Social Butterfly | Five friends | Common |
| Room Creator | Create a room | Common |
| Room Explorer | Join ten different rooms (rooms you host do not count) | Uncommon |
| Night Owl | Three sessions with at least 20 minutes between midnight and 5 am (in your own time zone) | Uncommon |
| Voice Pioneer | A voice session with 2 minutes together with someone else | Uncommon |
| Music Companion | Ten sessions with at least 2 minutes shared with someone else in the room | Rare |
| Community Star | 50 reactions from other people on your messages: one per person per message, at most 10 from any one person, never from someone blocked | Epic |

- **An Achievements page** (`/achievements`): your collection with real progress ("3 of 5 friends"), earned ones first, a filter by category (Listening, Social, Rooms, Voice, Community), rarity counts, and a history of what you unlocked and when. Locked ones are dimmed with a dashed ring and a lock.
- **An animated reveal:** when you unlock something, the next time SONORA is open (it checks when it opens and once a minute while the page is visible) a modal shows an animated medal in the colour of its rarity, its name, how rare it is and what it was for. Several are shown one after another. It respects "reduce motion".
- **A badge showcase on your profile:** your newest twelve badges with their names and rarity, and a count. **Who sees them is your choice** (new fourth switch in Settings, Privacy: everyone who can open your profile, your friends, or only you; friends by default). It is never wider than your profile. You always see your own.
- **Built to grow:** an achievement is one row (name, category, rarity, rule, target, unit). A new achievement that uses an existing rule needs no code at all; a new kind of rule is one more line in one database function.

## 2. How it stays honest (the rules)

- **Nothing in the app can unlock, grant or claim anything.** The app can only read your list, read what you have not seen, and say "seen". A test lists every database call the achievements code is allowed to make and fails if another appears.
- **Only the database unlocks, and only from real records:** friendships, rooms and the room's own join log, reactions, 10B's listening sessions, and a new record of voice time. There is no "progress" you can submit.
- **Once only.** One row per person and achievement (the key forbids a second); asking again changes nothing, not even the time. A badge **stays** even if you later lose the friends, delete the room or clear your listening history.
- **Checked at the moment it happens**, by triggers: a friendship is accepted, a room is joined or made, a reaction arrives, a listening session reaches 2 minutes / 20 night minutes / 2 shared minutes, a voice session qualifies. **A failure inside a trigger is swallowed on purpose: it can never undo or block the friendship, room, reaction or session it follows** (tested by making the engine crash). Opening your Achievements page also catches up anything you had already reached before the engine existed.
- **Voice time** is credited only between two voice heartbeats with someone else (not blocked) in voice at both, at most 45 seconds each, nothing after a silence of more than 90 seconds, and the voice session qualifies at 2 minutes. It is counted by a small addition to the existing voice heartbeat, which gives exactly the same answer as before and is wrapped so that **counting can never break voice** (tested).
- **Reactions cannot be farmed by one account:** one per person per message (several emojis on one message count once), at most 10 from any one person, your own never count, blocked people never count, deleted messages do not count.
- **Private by default:** only you can see your progress; badges on a profile follow your switch.

## 3. What was built

### Database (migration 15: `supabase/migrations/20261214270000_achievements.sql`)
Safe to run twice. Run it **after migrations 1 to 14.** It is long because it also re-issues the profile function (see below).

| New | What it is |
| --- | --- |
| `achievement_definitions` | The eight starting rows (code, name, description, category, rarity, rule, target, unit, order, active). Re-running refreshes their wording and targets. |
| `user_achievements` | `(person, code)` primary key, when unlocked, when seen. |
| `voice_credit` | One row per voice session: shared seconds and when it qualified. Room deletion keeps it. |
| `user_privacy.achievements_visibility` | The fourth privacy choice (everyone / friends / nobody, default friends). |
| functions you call | `get_my_achievements` (also catches up), `get_unseen_achievements`, `mark_achievements_seen` (signed in only; `anon` cannot call them). |
| internal (browsers cannot call them) | `achievement_progress`, `evaluate_achievements`, `credit_voice`, six trigger functions. |
| triggers | on `friendships`, `room_events`, `rooms`, `message_reactions`, `listening_sessions` and `voice_credit`; each fires only for the case that matters and swallows its own errors. |
| **replaced** | `effective_privacy` (one more column), `get_my_privacy` (one more key), `set_my_privacy` (one more **optional** last argument: a call with three values works exactly as before and leaves the fourth alone), `get_profile` (the same function plus the badges when the owner allows), `voice_heartbeat` (the same answer plus voice time). |

**Row Level Security:** the three new tables have RLS on, **no policy and no table rights for browsers**; everything is a function that reads `auth.uid()` itself, with `search_path = ''`, and per-person rate limits in the database (reading 30 a minute, marking seen 60 a minute).
**Storage changes:** none. **Environment variables:** none.

### App code
- **New:** `src/lib/achievements/` (types, reading the database answer, wording and ordering, server read); `src/features/achievements/` (the medal, the reveal, the collection screen, two actions that only look and mark seen); `src/app/(app)/achievements/page.tsx`.
- **Changed:** the signed-in layout (the reveal is mounted once, for everyone), your profile (badge showcase), the Privacy panel (the fourth choice, shown only when the server has the update), the social privacy parsing and action (the fourth value is sent only when it exists), `src/lib/auth/routes.ts` (`/achievements` is signed-in only).
- **Before migration 15 is run:** `/achievements` says "not available yet"; the Privacy tab shows its three choices as today; the reveal quietly stops looking after one refused check; profiles show no badges; voice and everything else work as they do now. Saving privacy keeps working (the fourth value is simply not sent).

## 4. Tests and results (all done on one machine, with fake accounts)

- **Whole project: type check clean, lint clean (no warnings), production build succeeds, 2,443 tests pass in 94 files (95 new).**
- **Database tests (64, real SQL in an in-memory Postgres, on top of migrations 1 to 14):** the three tables and every internal function are shut to browsers and nobody can write an unlock; the eight definitions and their rules and targets; a new achievement is one new row, a switched-off one is ignored everywhere, an unknown rule never unlocks; every rule's edges (4 vs 5 friends, pending vs accepted, rooms you host or leave, 9 vs 10 rooms, a leave or role change is not a join, 1199 vs 1200 night seconds, 119 vs 120 shared seconds, reactions from yourself, twice on one message, past the cap of ten, blocked, deleted); the unlocks fire when the real thing happens, including through the real listening heartbeat and two real people listening together; voice time (alone, only from a heartbeat with company at both ends, never over 45 seconds, nothing after a long silence, blocked people, stale company, qualifies once, never breaks voice if counting fails); unlocking happens once and keeps its time; a crash in the engine does not break friendships, rooms, reactions or sessions; the reveal's unseen and seen (oldest first, five at a time, only yours, once); the fourth privacy choice and the old three-value call; the badges on a profile for the owner, a friend and a stranger in every case, never on a limited card, newest twelve with a total.
- **App tests (31 new, plus the 10A expectations updated for the fourth choice):** reading and cleaning the answers, progress never past the target, ordering and filtering, wording; both actions; the badges on a profile; safety-net checks that no achievements code touches the secret key, draws HTML or reads the tables directly, **that the only database calls the achievements code makes are the three allowed ones**, and that the reveal is part of the signed-in layout.
- **Deliberate-break checks:** I broke the migration in about 105 ways and the app code in 25. All were caught; **7 slipped through at first** (a privacy default, two room rules, three voice rules and one that let the "qualified" time move) and I added tests until each was caught. One real design fix came out of it: voice company is now "heard from in the last 45 seconds", the same rule voice itself uses to drop people, instead of 60.
- **Real browser, read only** (localhost, signed in as you, plus a temporary page of made-up achievements that I deleted): the collection (earned, locked with progress, rarities, categories, history), the reveal for an epic, and a profile with its badge strip. One real bug found and fixed: the medal's dark inner disc was drawn see-through (so it looked like a plain silver circle); and one fix to my own temporary page. Against your real project **before** migration 15 was run: `/achievements` said "not available yet", and Settings, Privacy showed its three choices as before.

## 5. What is implemented but NOT tested for real
Everything in sections 1 to 3 is built. **Not tested against a real Supabase project or with real accounts:**
- **Migration 15 on your project: ran, and read back from the dashboard (2026-12-15).** Seen there: the three new tables `achievement_definitions` (10 columns, 8 rows), `user_achievements` (4 columns, 0 rows) and `voice_credit` (8 columns, 0 rows), each with row-level security on, no policies, and the data API disabled; `user_privacy` now has 7 columns (was 6); the functions `achievement_progress`, `evaluate_achievements`, `credit_voice`, the six `achv_after_*` trigger functions, `get_my_achievements`, `get_unseen_achievements`, `mark_achievements_seen`, `effective_privacy` (now with `achievements_visibility`), a single `set_my_privacy` with the fourth argument, `get_my_privacy`, `get_profile` and `voice_heartbeat`; and the six triggers `achievements_on_friendship` (insert, update), `_room_event`, `_room`, `_reaction` (insert), `_listening` and `_voice` (update). **Also seen, read only, in the real app on your account:** Settings, Privacy now shows the fourth group "Who can see your achievements" with "My friends" chosen; your profile loads with an Achievements section saying "Nothing unlocked yet"; no browser or server errors. **Not seen:** the function bodies and the exact permissions on them (the dashboard does not show them; the database tests do, on a clean copy), and any unlock (I deliberately did not open the Achievements page, because opening it checks your progress and can unlock something you have already earned, which is a write to your account);
- any real unlock: a real friendship, room, reaction, listening session or voice chat unlocking a real badge, and the reveal appearing for it;
- voice credit in a real voice room (the voice heartbeat is replaced; the database side is tested, a real WebRTC session is not);
- the reveal timing in a real browser (it checks at start and once a minute: the check itself has never run against a real server);
- the badges on a real second person's profile.

## 6. How to test it (with your brother), after you run migration 15
1. **Migration 15: done** (run 2026-12-15 and read back). **Published** (`93481fd`), so the live site has the Achievements page.
2. Open **Achievements**: your collection appears and **anything you have already reached is unlocked straight away**: for example **Room Creator** if you have made a room. Nothing else, such as First Listen, can appear until you have really listened (10B). A reveal appears within a minute.
3. **Social Butterfly:** you need five friends; your progress shows "n of 5 friends".
4. **First Listen:** play a YouTube room with "Follow the host" on for about 3 minutes (the 10B test): First Listen unlocks and the reveal shows it.
5. **Voice Pioneer:** you and your brother join voice in one room and talk for about 2 minutes: it unlocks for both.
6. **Music Companion / Night Owl / Room Explorer / Community Star** need much more (ten shared sessions, three late-night listens, ten rooms, fifty reactions): progress bars show how far you are.
7. **Profile:** your profile shows your badges. In Settings, Privacy, the new "Who can see your achievements" switch changes who sees them; ask your brother to check (friend vs not a friend).
8. **Regression:** sign in and out, friends, rooms, synced music, voice (still joins, leaves and shows people), screen share, chat, private messages, files, profiles, Insights.
Then tell me, and I will read `user_achievements` and `voice_credit` back from your dashboard and compare them with what you saw.

## 7. Known limitations
1. **The reveal can lag by up to a minute** (it checks when SONORA opens and every minute), and it is not pushed live. The **bell entry and its notification switch come in 10F.**
2. **Nothing earlier than 10B can count for listening-based achievements.** First Listen, Night Owl and Music Companion start from your first counted listen.
3. **Community Star needs real people:** 50 reactions, at most 10 from any one person, means at least five different people. Only reactions on chat messages count in 10C; migration 16 (step 10D) adds reactions on feed items too, from the moment it is run.
4. **Night Owl is three separate late-night sessions** (the brief did not give a number; change the target in one row if you prefer another).
5. **Voice Pioneer needs someone else in voice for two minutes** and only starts counting from this migration.
6. **Badges you earned stay if you later lose the friends or delete the rooms**, by design; but a deleted account removes its badges.
7. **The profile showcase shows up to twelve badges** (the count shows the total).
8. **Adding a brand-new kind of rule** (not a new row using an existing rule) needs one new line in `achievement_progress` and a test.
9. **Spotify listening is "reported by your player"** (10B), so First Listen and the others can be earned through it; they inherit that limit.

## 8. What I need from you
- 10C is approved (2026-12-15). The real unlock test is still open: when you run it, tell me and I will read `user_achievements` back from your dashboard.
- To try it: migration 15 is run and the code is published, so it is ready for the real test in section 6.
- The GIPHY key and the two-person Phase 9 test are still open from before.
