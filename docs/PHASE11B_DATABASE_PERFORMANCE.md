# SONORA Phase 11B: database performance

**Status:** **Approved by you on 2026-12-15** ("Approve 11B, start 11C"). Built 2026-12-15. **Migration 20 was run by you on the live project on 2026-12-15 ("Success. No rows returned") and I read it back from the dashboard** (section 6). **Committed as `755f533` and pushed to `main` on 2026-12-15 (you said "Commit and push"); the app code did not change, and the live site answers normally after the push.** Second of six steps of Phase 11 (see [PHASE11_AUDIT_AND_PLAN.md](PHASE11_AUDIT_AND_PLAN.md)); 11A was approved by you on 2026-12-15.

## 1. The short version

I filled a copy of SONORA's database with generated data at two sizes (**3,000 people and 10,000 people, up to 1.4 million messages**), timed every hot function and every table read the app makes, and read the query plans of the slow ones. **Four things cost more and more as the whole database grew, although they only concern one person's own data.** Migration 20 fixes them and gives **exactly the same answers** (proved on 1,100+ comparisons, below):

| What a person does | Cost at 10,000 people before | after | Why it was slow |
| --- | ---: | ---: | --- |
| Search messages (everywhere) | 842 ms | **3.5 ms** | It read **every message in the whole system**, newest first, asking "may this person see it?" of each. |
| Open any page (the unread counts) | up to 109 ms | **1.4 ms** | It fetched all messages of every room and ran a function on each one before keeping the unread ones. |
| People suggestions | 859 ms | **97 ms** | Six or seven lookups, several through functions, for **every profile** in the database. |
| Browse public rooms (newest) | 95 ms | **10 ms** | Members, listening now and recent joins worked out for **every public room**, then 24 shown. |
| Delete an account | 244 ms | **29 ms** | Three links to the account (pinned messages, notification senders, feed items) had no index, so each check read a whole table. |

On your **real** database (almost empty) Supabase's own Query Performance page already shows the same culprit: `get_chat_summary` is the only app call among the slow queries, **336 calls, average 6 ms, worst 194 ms**, with almost no data in it.

## 2. How I measured, and what the numbers do and do not mean

- **`npm run perf:db`** (new; not part of the normal test run because it takes about a minute) builds the full database from all migrations in an embedded Postgres, fills it with generated data, and times each call as a signed-in person (so Row Level Security is included): one warm-up, then the median of five. `PERF_USERS=10000` changes the size. Everything it generates comes from row numbers, so two runs build the same data. Files: `tests/perf/data.ts`, `tests/perf/db-plans.perf.ts`, `vitest.perf.config.mts`.
- **Data sizes (10,000 people):** 1.4 million messages (200 in each of 5,000 rooms plus 20 in each of about 20,000 conversations), 600,000 listening-track rows, 400,000 listening days, 400,000 liked songs, 350,000 reactions, 300,000 notifications, 250,000 listening sessions and 200,000 feed items; each person has about 5 friends, 5 follows, 30 notifications and 20 feed items. **3,000 people:** 420,000 messages and about a third of everything else. Half the rooms are public and 60% of profiles are set to Everyone (more than real life, where the default is Friends only, so people search is a worst case).
- **What it proves:** it is real Postgres with the same planner and the real functions, so it finds work that **grows with the data** (scans, nested loops). Plans were read with `EXPLAIN (ANALYZE, BUFFERS)`.
- **What it does not prove:** it is one connection on one laptop, **so the absolute milliseconds are not what Supabase will show**; compare numbers with each other. It does not measure the network, Supabase's connection pooler, Realtime or the Free plan's CPU limits (those are Step 11E, on a separate project).
- Run-to-run noise on a laptop is about 30%; the improvements below are 5 to 200 times, far outside that.

## 3. What was wrong and what changed (migration 20)

File: `supabase/migrations/20261214320000_query_performance.sql`. Safe to run twice; run it **after migrations 1 to 19.** It changes no table, row, rule about who may see what, function signature or grant.

1. **Message search.** The plan walked the unique `seq` index backwards over **all 420,000 messages** ("Rows Removed by Filter: 420000"), checking membership for each, and stopped only after 21 hits (so a rare word read everything). It now starts from the rooms and conversations the person is in and searches only those (each newest first, stopping after enough hits). Cost is now proportional to the person's own history.
2. **Unread counts** (called on every page and after every notification). The room read position came from a function that the planner folded into the per-message filter, so it ran **once per message** (1,000 calls and 209,000 buffer reads for one person). It is now worked out once per room (`offset 0` keeps it from being folded), only unread messages are read, and **counts stop at 100 per room and per conversation** (the screens already show "99+").
3. **Public room list.** Only what the chosen sort ranks by is worked out for every public room ("newest", the default, ranks by date alone and needs nothing); the exact counts shown on a card are worked out for the 24 rooms on the page; "joined in the last day" is counted for all rooms in one pass over the recent joins instead of once per room.
4. **People suggestions and search.** Shared friends, shared rooms, shared artists, follows, requests and blocks are each found **once** for the person asking and joined to the profiles, instead of being looked up through functions for every profile.
5. **Three indexes** (`messages_pinned_by_idx`, `notifications_actor_idx`, `activity_events_actor_all_idx`, the last one **replacing** the old "not hidden" partial feed index so one index serves both the feed and the delete check). Deleting an account checks every table that points at it; these three checks read 420,000, 90,000 and 60,000 rows (75, 38 and 20 ms) before. **Cost:** a little space and one extra index write when a notification is made or a message is pinned; I judged that worth it for a rare but expensive operation.

### Checked and deliberately not changed
- **The other nine "unindexed foreign key" suggestions** in Supabase's Performance Advisor (room invitations, invite links, playback state, queue items, reports, rooms, screen-signal budgets, achievements, voice credit): after the fix, the slowest remaining foreign-key check when a person is deleted is under 5 ms, so none is justified yet. You asked me not to index speculatively.
- **The 20 "unused index" suggestions:** they are unused only because the tables are nearly empty. I did not drop any.
- **The feed** (`get_feed`): 21 ms at 3,000 people, 50 ms at 10,000. Its cost follows the size of **your own network and its activity in 30 days**, not the whole database, so it is not an algorithmic problem; I noted a small saving (decide "shares a genre" once per author, not once per item) and did not take it without a measured need.
- **Rooms sorted by Trending or Listening now** (40 ms at 2,500 public rooms): they need a per-room look-up of who is listening right now. A faster way needs one more index (on the heartbeat time) that every listener's heartbeat would then have to update; not worth it until there are thousands of public rooms.
- **People suggestions** still read every discoverable profile (97 ms at 10,000 people with 60% public; most real profiles are private by default, so it will be smaller). Further speed would need new indexes on tags and artists; not justified at this size.

## 4. What changed for people

Nothing they can see, except one deliberate rule: **an unread count is exact up to 100 and then stays at 100** (per room and per conversation). The badges already say "99+" above 99, so no screen changes. Everything else returns the same answers (section 5).

## 5. Tests and results

- **Whole project: type check clean, lint clean (no warnings), production build succeeds, 2,819 tests in 112 files (7 new, one new file).** All pass; the new test is stable (run three times in a row).
- **Same answers (the main test, `tests/db/query-performance-migration.test.ts`):** it builds the database up to migration 19, fills it with generated data (including removed messages, closed rooms, rooms with different head-counts, people who joined twice, a pair with eight shared friends and four shared rooms, attachments in rooms and in conversations), asks **every rewritten function a list of 86 questions as 12 different people, plus up to 12 personal questions each** (searches inside the person's own rooms and conversations, before and after a message number, for file names, 3 at a time; every sort, filter and page of the room list; suggestions and searches by name or genre), runs the migration, asks again, and compares: **all 1,100+ answers are identical.** It also checks the unread counts against an independent, slow count (up to 100 per room and conversation), the new indexes, the grants, and that the migration runs twice.
- **Earlier steps still hold:** every older database test file, run against the full stack with and without migration 20: **the same 22 checks fail either way** (they describe the shape of the database at their own step; the same 22 as in 11A). Migration 20 adds none.
- **Deliberate-break checks:** I broke the new SQL in **67** ways (each rule of each rewritten function: removed messages, the 100 limit, closed rooms, blocked people, privacy of artists, caps and weights of every reason, the order of every sort, each index). **18 slipped through on the first pass**, which showed that my generated data did not exercise those rules (for example every conversation was either fully read or fully unread, and no room had a different head-count); I improved the data and added questions until each was caught. **1 survives on purpose because it changes nothing visible:** counting an accepted friendship as a "pending request" matters only for someone who is already a friend, and friends are shown as friends first. **66 of 67 are caught.**
- **Speed budgets:** `npm run perf:db` also fails if the calls fixed here grow back (search under 60 ms, the unread summary under 30 ms, suggestions under 150 ms, deleting a person under 45 ms at 3,000 people; before the fix they were 333, 90, 281 and 69). It passed.

## 6. What is implemented but NOT tested for real

**Migration 20 on your project: ran, and read back from the dashboard (2026-12-15).** Seen there: the three new indexes `messages_pinned_by_idx`, `notifications_actor_idx` and `activity_events_actor_all_idx` are listed and the old `activity_events_actor_idx` is gone; the function list is unchanged at **227** (the four rewritten functions each appear once, with the same arguments and still `Definer`, so nothing was duplicated); and Supabase's Performance Advisor now lists **10 tables with an unindexed foreign key instead of 12** (`messages` and `notifications` are gone from the list; the other ten are the ones I measured and deliberately left, section 3). It still shows 0 warnings.

**Not seen:**
- the function bodies on your project (the dashboard list does not show them; the tests do, on a clean copy);
- **your real app after the change:** **you reported (2026-12-15) that the live site works well after the migration** (your check, not mine: my Browser pane's sign-in ended earlier, so I could not open your pages myself).
- **real Supabase timings.** Supabase's Query Performance page will show the real averages for these calls as you use the site; with so little data the improvement will be small there (today `get_chat_summary` averages 6 ms). The benefit is at scale.
- **Concurrency.** One connection was measured; many people at once is Step 11E.

## 7. Known limitations

- Unread counts above 100 are not exact (by design, above).
- People suggestions, Trending and Listening-now room sorts and the feed still grow with **something** (discoverable profiles, public rooms, your network's activity). The numbers above say how much, at what size.
- The generated data is an estimate of how people use SONORA, not a record of it; real data will have different shapes (a few very popular rooms, a few very busy people).
- `activity_events_actor_idx` is dropped by the migration (replaced by the full index); nothing in the app refers to it by name (checked), and the test confirms the new one exists.

## 8. What I need from you

- Approve 11B, or tell me what to change.
- Migration 20 is run and read back. Next: check that your pages still load (section 6), then say **"Commit and push"** to publish the tests, the measuring tool and the reports.
- Optional: run `npm run perf:db` yourself (about a minute) to see the table on your own machine.
