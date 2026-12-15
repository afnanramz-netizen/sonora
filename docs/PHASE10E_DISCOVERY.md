# SONORA Phase 10E: discovery and communities

**Status:** **Approved by you on 2026-12-15** ("Approve 10 E"). Built 2026-12-15; **committed as `485adcc` and published.** **Migration 17 was run by you on the live project on 2026-12-15 ("Success. No rows returned") and I read it back from the dashboard** (section 5 says exactly what that proves). **The approval did not come with a reported real test, so it is still NOT confirmed live:** at the last read of your database (2026-12-15, estimated row counts) every table steps 10A to 10E add was still empty (friendships, follows, blocks, privacy rows, listening records, achievements, feed items and reactions, room reports: all 0), and `rooms` held only your two private rooms. In particular **no tag, report or suggestion has ever existed for a real room or a real person** (sections 5 to 7 are exact about what was and was not).

This is the fifth of six steps of Phase 10 (see [PHASE10_PLAN.md](PHASE10_PLAN.md)). **Steps 10A to 10D were published and approved** (2026-12-15), though none has had its real two-person test. 10E extends the rooms, friends, follows and privacy that already exist; it adds **no second room engine**: a "community" is simply a public room. The notifications for follows, reactions, reports and recommendations are step 10F and are **not** built.

## 1. What you get

### Rooms
- **Tags.** The host gives a room up to **five tags** (genres or moods: "lo-fi", "late night") when creating it or in its settings. A tag is 2 to 24 characters, lower-case, with no markup. Tags show on the room card and in the room's page for people who are not in it yet, and each tag on a card is a link that filters the list.
- **A better Discover rooms list** (on the Rooms page, extended, not replaced): search by **name, description or tag**; filter by **music source, category (the five) and tag** (the most used tags are offered as one-tap chips); sort by **Newest, Popular** (most people), **Trending** (most people who joined in the last 24 hours) or **Listening now** (most people listening right now). The address keeps the search, so it can be copied.
- **What each card tells you about the community:** the host and moderators, **how many are listening right now**, **how many joined in the last day**, and **which of your friends are in the room** (only friends who let you see their activity). Counts are numbers only, never names.
- **Before you join a public room** (the page you see when you open one you are not in) shows the same tags, moderators and indicators.
- **Reporting a room.** Anyone can report a **public** room (or one they are in) from its card, from the page before joining, or from inside the room: pick a reason (spam or scams, inappropriate, harassment, hate, something illegal, something else) and add up to 500 characters. **The host and moderators can read the reports in the room's settings (the reason, the words and the time, never who sent it).** You cannot report your own room, you can have one open report per room, and you can send 10 an hour. Nothing happens to a room automatically: a person reads the reports.

### People
- **A People page** (`/people`, in the side menu): **people you may like**, each with the **reason** it is shown, and a search by **name, username or genre**.
- **Reasons are real or absent.** A person is suggested only when at least one of these is true, and the card says which: **friends in common** (with their names), **favourite genres or interests you share**, **a room you are both in** (by name), **favourite artists you share** (a count, and only when they let you see their artists), or **they follow you**. Nobody is suggested "at random", and nothing is guessed.
- **Only people who chose to be found are suggested** (their profile is set to Everyone). Friends-only and private profiles are never suggested to strangers. **Anyone blocked, in either direction, never appears.** You, your friends and the people you already follow are not suggested (a search still finds your friends, with their relationship shown).
- **Follow, unfollow and add friend** from the card (follow only when their profile is open to followers). Each card links to the profile.

## 2. How it stays private and honest (the rules)

- **Private rooms are never listed or described** to anyone who is not in them: not in the list, not in the tag counts, not in "listening now" counts, not in suggestions' "rooms you are both in" to anyone but a real co-member. A closed room disappears from discovery.
- **Counts, not people.** "Listening now" and "joined today" are numbers. Your friends in a room are named only when each friend's own **activity choice** lets you see them (the same choice as the feed's), and never when either of you has blocked the other.
- **Discoverable means "profile set to Everyone".** That is the only switch: no hidden second setting.
- **Suggestions are explained and capped.** Each reason has a limited weight (for example at most five friends in common count), so one reason cannot swamp the rest; shared favourite artists are only counted when the other person allows you to see their artists, and are shown as a count, never the artists.
- **Reports are anonymous to the room.** The reporter is stored (so one person cannot flood a room and a report can be traced by the owner in the dashboard) but never returned to the room's host or moderators.
- **Nothing in the app writes the tables.** Tags are set only by the host through the existing room update (a column rule: only the host can change a room); reports are written only by one database function; suggestions and the room list are read-only functions. A test lists every database call the discovery code may make and fails if another appears.
- **Rate limits (per person, in the database):** people search 60 a minute, reporting 10 an hour, reading a room's reports 60 a minute.
- **Search is plain text:** `%` and `_` are ordinary characters, control characters are turned into spaces, words are cut at 60, and the genre filter is an exact match.

## 3. What was built

### Database (migration 17: `supabase/migrations/20261214290000_discovery.sql`)
Safe to run twice. Run it **after migrations 1 to 16.**

| New | What it is |
| --- | --- |
| `rooms.tags` | Up to five tags (a check enforces the rules); the host sets them (column rights for insert and update). A gin index makes tag filters fast. |
| `room_reports` | One row per report: room, reporter, reason, words, status (open / reviewed / dismissed; only you change the status, in the dashboard), time. One open report per person and room. Locked from browsers. |
| functions you call | `discover_rooms` (**replaced**: the old five values still work; adds a category, a tag, the sorts trending and listening, and per room its tags, moderators, listening now, joined in the last day and your friends in it), `list_room_tags`, `get_room_community`, `report_room`, `list_room_reports`, `discover_people` (signed in only; `anon` cannot call them). |
| internal (browsers cannot call them) | `room_moderators_json`, `room_listening_now`, `room_joined_24h`, `room_friends_here_json`, `is_valid_room_tags` (callable by signed-in people only because a CHECK constraint runs as the writer). |
| indexes | recent joins, listening sessions per room, tags. |

**Row Level Security:** the new table has RLS on, **no policy and no table rights for browsers**; every function reads `auth.uid()` itself, with `search_path = ''`.
**Storage changes:** none. **Environment variables:** none.

### App code
- `src/lib/rooms/` (tag rules and the sorts in `settings.ts`, the address search in `discover-params.ts`, the community types, mapper and queries), `src/lib/people/` (types, reading the answer, the sentences, the server loader), `src/features/discovery/` (three Server Actions; the community bits, report dialog, host's reports panel, person card and People view), `src/app/(app)/people/page.tsx`.
- The Rooms page's existing discovery section gained the new search, filters, sorts and card details; the create-room form and the room settings gained the tags field (shown only when the server has this update); the page before joining and the live room page gained the community details and a "Report room" button; the host's settings gained "Reports about this room".
- "People" is in the side menu; the five-slot phone tab bar is unchanged.

## 4. Tests and results (all done on one machine, with fake accounts)

- **Whole project: type check clean, lint clean (no warnings), production build succeeds, 2,673 tests in 101 files (98 new).** All pass except one older test, `listening-engine-migration` "puts each new song after the last one", which **fails on some runs by itself** (about half of the times I ran it alone; it compares songs created in the same instant). It is from Phase 6, I did not touch it or the code it tests, and it passes on the other runs.
- **Database tests (55, real SQL in an in-memory Postgres, on top of migrations 1 to 16):** the new table and every internal function are shut to browsers, and signed-out visitors are refused or shown nothing; tags (the rules, and that only the host can change them); public-room discovery (public and open only, every filter, search over names, descriptions and tags with `%` and `_` as plain characters, every sort and the ties, paging and the total, the old five-value call, full rooms, moderators and a blocked moderator, listening-now and joined-today counts, your friends in a room and a friend whose activity is hidden); one room's community (and that a private or closed room answers the same as a room that does not exist); reporting (reasons, words, once per person and room, not your own room, not a private room you are not in, the 10-an-hour limit, the host and moderators reading reports without the reporter, nobody else reading them, cleanup with the room and the reporter); people (nobody suggested without a reason, each reason, its weight and cap, only discoverable people, never yourself, friends, followed people or anyone blocked either way, the artists reason respecting the other person's choice, search by name and by genre, relationships, paging, limits).
- **Earlier steps still hold:** the older rooms test file, run against a stack with migration 17 added, passes except the one check that names the old five-argument signature (this migration replaces that function on purpose); all its discovery behaviour tests (list, search, filters, sorts, paging, capacity) pass against the new function.
- **App tests (43 new, plus the earlier discovery-address tests updated):** tag tidying and checking, the schemas, the report rules, how a room and its community are read (an odd answer becomes an empty one), people read and explained in plain sentences, the three actions (sign-in first, input checked again, only the right function called, plain sentences, no raw database text), the two server reads, and safety-net checks that no discovery code touches the secret key, draws HTML or reads the reports table, **that the only database calls the discovery code makes are the three allowed ones**, and that People is protected and in the menu; plus that the app's report reasons and sorts match the SQL.
- **Deliberate-break checks:** I broke the migration in **129** ways (a rule loosened, a check removed, a number changed, a grant added) and the app code in **65**. **14 of the migration breaks and 1 of the app breaks slipped through at first** (an empty-by-default tag list, counting something other than joins as "joined today", counting a person twice, a non-friend counted as a friend in a room, the 24-room and 40-tag and 24-person page limits, signed-out tag lists, the report table's own reason, status and words rules, the order and the read limit of the reports list, listing more than two shared rooms, and an unknown report status shown) and I added tests until each was caught. **6 migration breaks survive on purpose, because they change nothing here:** a null tag inside a tag list and a null tag list itself (both already refused by the repeat check and the column's "not empty" rule); the line that removes browsers' rights to the reports table (in my test database browsers have none to begin with, so it cannot be seen there: **in Supabase it matters, and the same pattern guards every earlier table; I check it on the dashboard after you run the migration**); a second "profile must be public" check inside suggestions that the first one already makes; cutting search words at 60 characters (names are at most 40, so a longer search can never match anyway); and a pending-request test that ignores its status (a friend is recognised first).
- **Real browser, read only** (localhost, signed in as you, plus a temporary page of made-up people and rooms that I deleted): the People page with reasons and buttons, the new room cards (tags, moderators, indicators, filters and sorts), the page before joining a room, the report dialog (including its "choose a reason" message), the phone layout and the tags field in the Create a room form. Against your real project **before** migration 17 was run: the Rooms page loaded with the new filters and still listed nothing, `/people` said "People are not available yet", and no server errors appeared.

## 5. What is implemented but NOT tested for real
Everything in sections 1 to 3 is built. **Not tested against a real Supabase project or with real accounts:**
- **Migration 17 on your project: ran, and read back from the dashboard (2026-12-15).** Seen there: the new table `room_reports` (7 columns, 0 rows) with row-level security on, no policies, and **"cannot be accessed via the Data API"** (so browsers have no rights to it: this is the check my test database could not make, and it holds); `rooms` now has 17 columns (was 16: the new `tags`); 215 functions (was 205): the six app functions `discover_rooms` (one only, with the category and tag values), `list_room_tags`, `get_room_community`, `report_room`, `list_room_reports`, `discover_people`, the four helpers `room_moderators_json`, `room_listening_now`, `room_joined_24h`, `room_friends_here_json`, and `is_valid_room_tags`; and the indexes `rooms_tags_idx`, `room_events_recent_joins_idx`, `listening_sessions_room_beat_idx`, `room_reports_one_open_per_person`, `room_reports_room_idx` and the table's primary key. **Also seen, read only, in the real app on your account:** `/people` loads and says "No suggestions yet" with a link to add your genres (so `discover_people` really runs on your database); your room "Afnan" opens, and its settings show the new Tags field and a "Reports about this room" panel saying "Nobody has reported this room" (so `get_room_community` and `list_room_reports` really run); no server errors. **Not seen:** the function bodies and exact permissions on them (the dashboard does not show them; the database tests do, on a clean copy), and any real tag, report or suggestion (nothing public exists to find). Opening the room settings and the People page created nothing (their only write is a rate-limit counter, as with chat);
- a real room with tags, shown in a real list, and found by a real search;
- a real report, sent by one account and read by the host of another room;
- real suggestions between two real accounts (mutual friends, shared genres, a shared room);
- the "your friends are here" and "listening now" counts with real people;
- follow and add friend from a People card between two real accounts.

## 6. How to test it (with your brother), after you run migration 17
1. **Migration 17: done** (run 2026-12-15 and read back). **Published** (`485adcc`), so the live site has People, tags and reporting.
2. **Tags:** create a **public Spotify room** (not private) with two or three tags. It appears under Rooms, Discover rooms, with its tags. Search for one of the tags, filter by it, and click a tag on the card. Edit the tags in the room's settings.
3. **Sorts and counts:** open the Trending and Popular sorts. Have your brother join: the card shows "1 joined in the last day"; if he plays music in it with the page visible, "listening now" counts him.
4. **Your friends here:** with the two of you friends, his card for your room (or yours for his) says "<name> is here".
5. **People:** set both profiles to **Everyone** (Settings, Privacy), add a few of the same favourite genres on both profiles, and open People: you appear to each other with "You both like ...". Join the same room: "You are both in ...". Follow and add friend from the card.
6. **Privacy:** set one profile to Friends only: that person disappears from the other's suggestions. Block him: neither sees the other.
7. **Reporting:** have your brother report your room (from its card or from inside it) with a reason and a few words. Open your room's settings: the report is listed with the reason and words, **not his name**. He cannot report it a second time while the first is open.
8. **Private rooms:** create a **private** room with tags: it never appears in the list, the tag chips, or the counts.
9. **Regression:** sign in and out, friends, rooms, synced music, voice, screen share, chat, private messages, files, profiles, Feed, Insights, Achievements.
Then tell me, and I will read `rooms.tags` and `room_reports` back from your dashboard and compare them with what you saw.

## 7. Known limitations
- **Suggestions only come from people who made their profile public.** With a handful of accounts the list will often be empty, and says so honestly.
- **Genre matching is by words, not meaning:** "hip hop" and "hip-hop" do not match each other. Tags and genres are free text.
- **The people search scans all profiles** (fine for hundreds or a few thousand; it would need an index or a precomputed list if SONORA grew very large).
- **Reports go to the host and moderators, and to you in the dashboard.** There is no moderation console, no automatic action and no notification (the bell entry for a report is step 10F). If a host is the problem, the report is for you to read in `room_reports`.
- **Old reports stay** (open until you mark them reviewed or dismissed in the dashboard; there is no clean-up).
- **"Listening now" and "joined today" are not live:** they are read when the list loads or the search changes.
- **A private room's tags are stored but never shown** to anyone outside it.
- **"Trending" is simple on purpose:** people who joined in the last 24 hours; it does not weigh how long they stayed.
- **The existing demo rooms and the Home "Recommended rooms" and "Friends online" cards are still sample data**; only the real Rooms page changed.
- **Sort name:** the database still calls "Popular" `active` (the old page's word); the screen says Popular.
- The pre-existing flaky test (`listening-engine-migration`, "puts each new song after the last one") was not touched.

## 8. What I need from you
- 10E is approved (2026-12-15). The real test is still open: when you run it, tell me and I will read `rooms.tags` and `room_reports` back from your dashboard.
- To try it: migration 17 is run and the code is published, so it is ready for the real test in section 6.
- The GIPHY key and the two-person Phase 9 test, and the real two-account tests of 10A to 10D, are still open from before.
