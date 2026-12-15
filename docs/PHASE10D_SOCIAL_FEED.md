# SONORA Phase 10D: the social feed

**Status:** **Approved by you on 2026-12-15** ("Approve A B C D", for steps 10A to 10D together). Built 2026-12-15; **committed as `a3d512f` and published.** **Migration 16 was run by you on the live project on 2026-12-15 ("Success. No rows returned") and I read it back from the dashboard** (section 5 says exactly what that proves). **The approval did not come with a reported two-account, real-room or real-unlock test, so those are still NOT confirmed live:** at the last read of your database (2026-12-15, estimated row counts) every table these four steps add was still empty (friendships, follows, blocks, privacy rows, listening sessions and days, achievements, feed items and reactions: all 0). In particular **no feed item has ever been recorded for a real action**: the recorder has never run for a real room, join, session, achievement or follow (sections 5 to 7 are exact about what was and was not).

This is the fourth of six steps of Phase 10 (see [PHASE10_PLAN.md](PHASE10_PLAN.md)). **Steps 10A, 10B and 10C were published first** (all of 10A to 10D were approved together on 2026-12-15), and none has had its real two-person, real-room or real-unlock test. 10D builds on them: it shows what 10A (friends, follows, privacy, blocks), 10B (listening sessions) and 10C (achievements) already record. Discovery and communities (10E) and the remaining notifications (10F) are later steps and are **not** built.

## 1. What you get

- **A Feed page** (`/feed`, in the side menu): what **you, your friends and the people you follow** did, newest and most relevant first. Five kinds of item, each recorded by the database at the moment it really happened:
  - *opened a public room* (also when a room is switched from private to public),
  - *joined a public room*,
  - *listened in a public room* (a listening session in a public room that reached 2 minutes of credited time; it appears when it reaches 2 minutes, not when it ends),
  - *unlocked an achievement* (10C), and
  - *started following someone*.
- **Filters:** All, Friends (only your friends), Rooms, Achievements.
- **Endless scrolling** (and a "Show more" button), 20 items a page, the last 30 days. A "New activity. Show it" notice appears when something new may be waiting; it never moves the list under you.
- **Reactions** (❤️ 🔥 🎉 👍 shown; the eight chat reactions are accepted). Your press shows at once and is then corrected by the server. You can react to your own items, your friends' and those of people you follow, and only to what you can see.
- **Remove your own items:** the eye-off button removes one of your items for everyone. It stays recorded, so the same thing is not posted again.
- **Listening now:** a card showing friends and followed people who are listening **in a public room right now** (a heartbeat in the last 75 seconds, page visible, playing). It names the room, **never the song**. It looks again every 45 seconds while the page is in view.
- **Home:** the old sample "Recent activity" list is replaced by your five newest real items, with a link to the feed. (The "Friends online" card above it is still the sample list; it is not part of this step.)
- **A fifth privacy choice**, "Who can see your activity" (Settings, Privacy): everyone who can open your profile, your friends, or only you. **Friends by default.** It is never wider than your profile, and for achievements the existing achievements choice also applies (the stricter of the two wins).
- **Community Star now also counts reactions on your feed items** (the plan promised it; 10C counted chat messages only). Same rules: other people only, one per person and item, at most 10 from any one person in all, never from someone blocked, never on a removed item. The achievement's wording changed to say so.

## 2. How it stays private and honest (the rules)

- **Private rooms never appear.** No event is ever written for a private room, a session in one, or a join to one; and every read again requires the room to be **public and open now**, so a room that is later closed or made private disappears. "Listening now" shows only public rooms. (YouTube rooms are always private, so only public Spotify rooms can appear.)
- **One privacy check for everything.** One database function decides whether a viewer may see a person's activity: yourself always; otherwise the person exists, nobody has blocked anybody, and **both** their profile choice and their activity choice let the viewer in. The feed, "listening now", reactions and the live pings all ask it, and it is asked again on every read, so a change of mind, a block, an unfollow, or a closed room takes effect at once.
- **Per kind, on every read:** an achievement also needs the owner's achievements choice and must still be active; a follow must still exist and the viewer must be allowed to open the followed person's profile (the followed person always sees it).
- **Strangers never appear.** The feed shows you, your friends and the people you follow. A public room opened by someone you are not connected to is for Discover (10E), not the feed.
- **Nothing in the app can write an item.** Events are written only by database triggers. The app can only read the feed, read "listening now", react and remove its own item; a test lists every database call the feed code may make and fails if another appears.
- **No duplicates, no floods.** One unique key per real thing (a room opened; a join per person and room; a listening session; an achievement; a follow) so re-joining, flipping a room private and public again, or follow, unfollow, follow adds nothing. At most 40 new events per person per hour.
- **The recorder can never harm what it follows:** every trigger swallows its own errors, so a failure cannot undo or block a room, a join, a follow, an achievement or a listening session (tested by making the recorder crash).
- **Ranking is simple and written down:** the time of the item, plus a head start for closeness: **3 hours for a friend, 1 hour for someone you follow, 1 more hour when your favourite genres or interests share a word with theirs**; your own items get none. So a friend's item from 2 hours ago can sit above a followed person's item from 30 minutes ago, but a 4-hour-old one cannot.
- **Live pings carry nothing:** a "look again" message on each person's own private channel `feed:<id>`, sent only to people who may see the item (at most 100 per item; the rest catch up when their page looks). Browsers cannot send on it, and only its owner can receive.
- **Rate limits (per person, in the database):** feed reads 120 a minute, reactions 120 a minute, "listening now" 60 a minute, removing 60 an hour.

## 3. What was built

### Database (migration 16: `supabase/migrations/20261214280000_social_feed.sql`)
Safe to run twice. Run it **after migrations 1 to 15.**

| New | What it is |
| --- | --- |
| `activity_events` | One row per thing that happened: person, kind, the public room / followed person / achievement it is about, a unique `dedupe_key`, when, and when (if ever) its owner removed it. |
| `activity_reactions` | One row per person, item and emoji (the eight chat emoji only). |
| `user_privacy.activity_visibility` | The fifth privacy choice (everyone / friends / nobody, default friends). |
| functions you call | `get_feed`, `get_listening_now`, `toggle_activity_reaction`, `hide_my_activity` (signed in only; `anon` cannot call them). |
| internal (browsers cannot call them) | `activity_can_see_person`, `activity_event_visible`, `activity_reactions_json`, `activity_record`, five `activity_after_*` trigger functions, `achv_after_activity_reaction`. |
| triggers | on `rooms` (insert; and private to public), `room_events` (joined), `listening_sessions` (qualified), `user_achievements` (insert), `user_follows` (insert), `activity_reactions` (insert: Community Star). Each swallows its own errors. |
| live channel | `feed:<user id>`, one policy: only that person may receive. |
| **replaced** | `effective_privacy` (one more column), `get_my_privacy` (one more key), `set_my_privacy` (one more **optional** last argument: a call with four values works exactly as before and leaves the fifth alone), `achievement_progress` (Community Star counts feed reactions too). |

**Row Level Security:** both new tables have RLS on, **no policy and no table rights for browsers**; everything is a function that reads `auth.uid()` itself, with `search_path = ''`.
**Storage changes:** none. **Environment variables:** none.

### App code
- `src/lib/feed/` (types, reading and checking the database's answers, the wording of each item, the server loaders), `src/features/feed/` (four Server Actions; the feed view, activity card, reaction bar, "listening now" card and the Home block), `src/app/(app)/feed/page.tsx`, Home (`dashboard/page.tsx` and its view now receive the real block).
- The existing live-channel hook gained an **optional** third argument (the channel name, `feed`); every old caller is unchanged.
- The privacy panel, privacy types and the privacy action carry the fifth choice (it is shown, and sent, only when the server has this update).
- "Feed" is in the side menu and the top menu; the five-slot phone tab bar is unchanged.

## 4. Tests and results (all done on one machine, with fake accounts)

- **Whole project: type check clean, lint clean (no warnings), production build succeeds (`/feed` is listed), 2,575 tests pass in 97 files (132 new).**
- **Database tests (83, real SQL in an in-memory Postgres, on top of migrations 1 to 15):** both tables and every internal function are shut to browsers; nobody can write an event or a reaction; the shape and uniqueness rules of rows; the fifth privacy choice (defaults, old calls, bad values, followers still removed when a profile closes); what is recorded and exactly when (a public room opened, switched to public once however often it is flipped, joined once even after leaving and returning, a listening session through the real heartbeat once it passes two minutes, an unlocked achievement, a follow once even after unfollow and follow again, the 40-an-hour cap), **and that nothing is ever recorded for a private room**; a crash in the recorder breaks nothing; deleting a room or an account removes its events; who sees what for **every mix of profile choice, activity choice and relationship**, blocks both ways, achievements choice, closed and private rooms, follows that still stand, being the person who was followed; removing your own item and never re-posting it; ranking (friend, follow, shared interest, self), the filters, the 30-day window, paging with no repeats and no gaps even when hidden items are interleaved, page-size clamping, whole cursors only, rate limits; reaction counts that leave out people you blocked; "listening now" (public only, fresh beats only, friends and followed only, activity choice, blocks, closed rooms, no song, rate limit); reacting (toggle, the eight emoji, "not found" for anything you cannot see, the same as for something that does not exist, rate limit); Community Star over messages and feed items together under one cap; the live pings (who gets one and who does not, nothing for a private room, nothing twice, at most 100, the channel policy).
- **Earlier steps still hold:** I ran the whole 10C database test file against a stack with migration 16 added: 60 of 64 pass; the 4 that fail are the ones that check the old four-value shape and the old four-argument signature, which this migration replaces on purpose.
- **App tests (49 new, plus the earlier privacy tests updated for the fifth choice):** reading and cleaning the database's answers (a bad item is dropped, never half drawn); the sentences and links; reaction guesses; list merging; the four actions (sign-in first, input checked again, only the right function called, plain sentences for failures, no raw database text); safety-net checks that no feed code touches the secret key, draws HTML or reads the tables directly, **that the only database calls the feed code makes are the four allowed ones**, that the page is protected and in the menu, and that the live channel is the person's own; and that the app's lists of kinds, views and reactions match the SQL.
- **Deliberate-break checks:** I broke the migration in **155** ways (a rule loosened, a check removed, a number changed, a grant added, a trigger made to fire wrongly) and the app code in **52**. **8 of the migration breaks and 4 of the app breaks slipped through at first** (no head start for people you follow, a case-sensitive interest match, an unknown kind treated as visible, the Rooms view missing one kind, the "listening now" list not limited to 20, followers unable to react, no limit on removing, a reaction guess that left a zero, a wrong empty message, an extra value sent to the removal function, a lost error sentence) and I added tests until each was caught. **6 migration breaks survive on purpose, because they change nothing:** a kind check made redundant by the stricter shape check beside it, an existence check for a person that the privacy defaults already answer "no" to, a "room must not be null" test that the room lookup already fails, the "you are the followed person" shortcut that the profile rule already gives, a trigger that also fires when a room goes private (the function it calls then does nothing), and "not yourself" in "listening now" (you are never your own friend or follow). I left that safety code in place.
- **Real browser, read only** (localhost, signed in as you, plus a temporary page of made-up people that I deleted): the feed with every kind of item, reactions (a press shows at once and is put back when the server cannot save it), "Show more" (a failed load shows a plain sentence and does not loop), the "listening now" card, the phone layout (the five-slot tab bar is unchanged) and the light theme. Against your real project **before** migration 16 was run: `/feed` said "The feed is not available yet", Home said "Activity is not available yet on this server", and Settings, Privacy showed the same choices as before.

## 5. What is implemented but NOT tested for real
Everything in sections 1 to 3 is built. **Not tested against a real Supabase project or with real accounts:**
- **Migration 16 on your project: ran, and read back from the dashboard (2026-12-15).** Seen there: the two new tables `activity_events` (9 columns, 0 rows) and `activity_reactions` (4 columns, 0 rows), each with row-level security on, no policies, and the data API disabled; `user_privacy` now has 8 columns (was 7); the four app functions `get_feed`, `get_listening_now`, `toggle_activity_reaction` and `hide_my_activity`; the internal functions `activity_can_see_person`, `activity_event_visible`, `activity_reactions_json`, `activity_record`, the five `activity_after_*` trigger functions, `achv_after_activity_reaction` and `feed_id_from_topic`; `effective_privacy` now with `activity_visibility` as its fifth column, a single `set_my_privacy` with the fifth argument, `get_my_privacy`, and the replaced `achievement_progress`; the six `activity_on_*` triggers (achievement, follow, listening, room, room_event, room_public) and `achievements_on_activity_reaction`; and the live-channel policy `feed_owner_receives` (SELECT, signed-in people). **Also seen, read only, in the real app on your account:** Settings, Privacy now shows the fifth group "Who can see your activity" with "My friends" chosen; the Feed page loads and says "Nothing here yet" with "Listening now" empty (so `get_feed` and `get_listening_now` really run on your database and the app reads their answers); Home's "Recent activity" says "Nothing yet"; no server errors. **Not seen:** the function bodies and the exact permissions on them (the dashboard does not show them; the database tests do, on a clean copy), and any recorded item. The feed page's only write is a rate-limit counter (the same bookkeeping as chat); it created no item;
- any real item: a real room, join, listening session, achievement or follow appearing in a real friend's feed;
- the live "new activity" notice (the real Realtime service has never delivered a ping; the database side is tested with a stand-in);
- "listening now" with a real second person's heartbeat;
- reactions and removing between two real accounts;
- Community Star unlocking from real feed reactions.

## 6. How to test it (with your brother), after you run migration 16
1. **Migration 16: done** (run 2026-12-15 and read back). **Published** (`a3d512f`), so the live site has the Feed.
2. Make sure you and your brother are **friends** (Friends page), and that you have each chosen who sees your activity (Settings, Privacy: "Friends" is the default and is enough).
3. **Open the Feed.** Anything you did earlier is not there (nothing before this migration is recorded). Create a **public Spotify room** (not a private one): a "You opened the room ..." item appears for you, and for your brother within moments (a "New activity" notice on his Feed page, or on his next look).
4. Your brother **joins** your public room: "Brother joined ...". Join a public room of his: the same the other way.
5. Both listen in a public Spotify room for a few minutes with the page visible and "playing": "listened in ..." appears once a session passes 2 minutes, and while it plays, the other sees the person in **Listening now**.
6. **React** to each other's items; the counts and your own pressed state should match on both screens.
7. **Privacy:** set your activity to "Only me": your brother no longer sees your items or you in "Listening now". Set it back. **Private rooms:** create a **private** room and join it: nothing at all appears for it, ever.
8. **Remove** one of your own items: it disappears for both, and re-joining that room does not post it again.
9. **Block:** block your brother (Settings, Privacy or his profile): neither sees the other's items. Unblock (you would need to be friends again).
10. **Regression:** sign in and out, friends, rooms, synced music, voice, screen share, chat, private messages, files, profiles, Insights, Achievements.
Then tell me, and I will read `activity_events` and `activity_reactions` back from your dashboard and compare them with what you saw.

## 7. Known limitations
- **Not every kind of activity from the brief is in:** "friends currently listening" is the Listening now card (public rooms only); "recently completed listening sessions" appears when a session reaches 2 minutes, not when it ends (a session has no clean end event); **new public rooms by people you are not connected to are not in the feed** (that is Discover, step 10E); "community activity" is the public-room items above (richer community content is 10E). There are no photo or text posts and no comments (the plan did not include them).
- **A listening-session item comes from the person's own Spotify player in a public room, so it is "reported by the device"**, the same honest label as 10B.
- **Nothing before the migration is recorded.** The feed starts empty.
- **Old events are kept** (the feed shows 30 days; there is no clean-up job yet). Reactions on removed items are kept but never shown or counted.
- **"Listening now" is looked up every 45 seconds**, not pushed.
- A person with more than 100 friends and followers gets the live "look again" ping for the first 100 only; the rest see it on their next look (the page also looks when it comes back into view and on a slow timer).
- **Ranking is deliberately simple** (recency plus closeness and shared words). It is computed over the last 30 days; if your friendships or interests change while you scroll, an item can move between pages.
- **The old device-only switch "Show what I am listening to"** in Settings (under "Not active yet") is still a placeholder; the real control is the new "Who can see your activity". I left the old one alone and it can be removed later.
- **Notifications for reactions and follows are not here**: the bell entries and their switches are step 10F, with the other new notification kinds.
- The "Friends online" card on Home is still sample data.
- The pre-existing flaky test (`listening-engine-migration`, "puts each new song after the last one") was not touched.

## 8. What I need from you
- 10D is approved (2026-12-15). The real two-account test is still open: when you run it, tell me and I will read `activity_events` and `activity_reactions` back from your dashboard.
- To try it: migration 16 is run and the code is published, so it is ready for the real test in section 6.
- The GIPHY key and the two-person Phase 9 test are still open from before.
