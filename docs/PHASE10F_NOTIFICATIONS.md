# SONORA Phase 10F: notifications, polish and the final regression

**Status:** **Approved by you on 2026-12-15** ("Approve 10F"), **without a reported real two-account test** (so every notification kind is still not confirmed live; sections 5 and 6 say exactly what is and is not proven). Built 2026-12-15. **Migration 18 was run by you on the live project on 2026-12-15 ("Success. No rows returned") and I read it back from the dashboard** (section 5). **Committed as `7c75475` and pushed to `main` on 2026-12-15 (you said "Commit and push"); Vercel builds `main` automatically.** I could not confirm from signed-out pages which build the site serves (the notification code only loads for signed-in people): the site answers normally (`/` 200, `/feed`, `/people`, `/profile` redirect to sign-in) and the Vercel dashboard shows the deployment. Until the new build is live, the earlier code runs and simply ignores the new kinds of line. This is the **last** of the six steps of Phase 10 (see [PHASE10_PLAN.md](PHASE10_PLAN.md)); the final Phase 10 report is [PHASE10_FINAL_REPORT.md](PHASE10_FINAL_REPORT.md). Steps 10A to 10E were approved on 2026-12-15, none of them with a reported real two-account test, so **none of the notification kinds below has ever been produced by a real person's follow, unlock, reaction, report or join** (section 5).

10F adds **no second notification system**. It puts the new social events into the same bell, the same rolled-up lines and the same settings page the chat has used since Phase 9.

## 1. What you get

New kinds of line in the bell (each has its own icon and its own sentence):

| Kind | When | What it says | Opens |
| --- | --- | --- | --- |
| New follower | someone follows you | "Mira started following you" / "4 new followers" | their profile (one follower) or yours (several) |
| Achievement | you unlock one | "You unlocked Community Star" | Achievements |
| Feed reaction | someone reacts to one of your feed items | "Mira reacted 🔥 to your feed item" / "5 reactions to your feed item" | Feed |
| Room report | someone reports a room you run | "Your room Late Night Lo-Fi was reported" (the reason underneath) / "has 3 new reports" | the room (its settings list the reports) |
| Room join | someone joins your **public** room | "Mira joined Late Night Lo-Fi" / "6 joins in Late Night Lo-Fi" | the room |
| Room suggestion | a public room you might like (**opt-in**) | "A room you might like: Sunday Vinyl Club" with "2 friends are in this room" or "Matches your taste: jazz, lo-fi" | that room |

Settings, Notifications: the four chat switches stay; the **Reactions** switch now also covers reactions to your feed items; a second card, **Social notifications**, has four more switches: **New followers**, **Achievements**, **Rooms you run** (joins and reports) and **A room you might like**. Everything is on by default **except room suggestions, which are off until you switch them on.** The second card appears only once migration 18 has been run (before that the page looks exactly as it did).

## 2. The rules (how it avoids spam, leaks and harm)

- **No one can write a notification.** Browsers have no rights to the table and no function that makes one: lines are written only by database triggers (follow, unlock, feed reaction, report, join) and by one internal function the presence ping calls. A test fails if any app code calls those functions or reads the table.
- **Rolled up, not repeated.** Many follows, reactions, joins or reports become **one unread line with a count** (up to 999), moved to the top with the latest person; once you read it, the next event starts a new line. A person who follows, unfollows and follows again within an hour raises only one line. A suggestion is its own line per room and day, so it never disappears into an older one.
- **A switch per kind**, checked when the line is made (switched-off events are not stored and cannot reappear when you switch back on).
- **Nothing about yourself, and nothing between people who blocked each other** (either direction). Blocking someone also **removes** the follow, feed-reaction and join lines between you.
- **Reports never name the reporter.** The line has no person on it at all, and the app text cannot show one.
- **Honest lines.** A line that stopped being true is removed: reactions to a feed item you remove, and a room suggestion for a room that closed, went private or that you joined. Deleting your account (or the room) removes the lines about it.
- **A failing notification can never undo the thing it follows.** Every trigger swallows its own errors, so a follow, unlock, reaction, report or join always succeeds (tested by making the notification code crash).
- **Room suggestions are strict.** Only if you switched them on; at most **one per 24 hours**; looked for **at most once an hour**; the same room **not again for 30 days**; only a **public, open** room with space that you are not in, whose host has no block with you, and **with a real reason**: a friend of yours is in it (and their own activity setting lets you see that), or its tags match your favourite genres or interests. No reason, no suggestion. The line says which reason, and a room's name is given only while it is still public and open.
- **No emails, no browser push.** The bell is the only place. (SONORA still sends neither; the page says so.)

## 3. What was built

### Database (migration 18: `supabase/migrations/20261214300000_notifications.sql`)
Safe to run twice. Run it **after migrations 1 to 17.** It changes existing objects only by adding to them.

| Change | What it is |
| --- | --- |
| `notifications` | three new columns (`event_id`, `subject_room_id`, `code`), the allowed kinds widened from 4 to 10, a shape check on `code`, two small indexes. Old rows are untouched. |
| `notification_preferences` | five new columns: `follows`, `achievements`, `community` (default on), `recommendations` (default **off**), `recommend_checked_at`. |
| replaced functions | `get_notification_preferences` (eight switches), `set_notification_preferences` (eight optional values; a call with only the old four still works), `list_notifications` (adds `code`, `eventId`, `subjectRoomId`, `subjectRoomName`), `touch_presence` (the same, plus the hourly suggestion check inside its own safety net). |
| internal (browsers cannot call them) | `notification_allowed`, `notify_user`, `recommend_room_if_due`, five `notify_after_*` makers and three `notify_after_*` clean-ups. |
| triggers | `follow`, `achievement`, `feed reaction`, `room report`, `room join` (the five makers) and `feed item hidden`, `room closed or made private`, `block` (the three clean-ups): eight `notify_on_*` triggers. |

**Row Level Security:** no new table and no new policy; the two tables keep RLS on with no browser rights. **Storage changes:** none. **Environment variables:** none.

### App code
- `src/lib/messaging/types.ts` (ten kinds, the new fields, eight switches and the "the server has the update" flag), `src/lib/messaging/notifications.ts` (a sentence and a destination for each new kind), `src/components/layout/notification-row.tsx` (new: one bell line with the icon for its kind; the bell uses it), `src/components/layout/notifications-menu.tsx`, `src/features/messaging/components/chat-notification-settings.tsx` (the second card), `supabase-inbox-backend.ts` and `inbox-controller.ts` (the new switches; they are sent only when changed, so an old server keeps working).

## 4. Tests and results (all done on one machine, with fake accounts)

- **Whole project: type check clean, lint clean (no warnings), production build succeeds, 2,745 tests in 102 files (72 new).** All pass. (The one older flaky test, `listening-engine-migration` "puts each new song after the last one" from Phase 6, happened to pass in the final runs; I did not touch it.)
- **Database tests (59, real SQL in an in-memory Postgres, on top of migrations 1 to 17):** the new columns and functions and who may call what (browsers cannot write, change, delete or forge a notification, and cannot call the internal functions); the ten kinds and the code shape check; the eight switches (defaults, each one changes only itself on a first save and a later one, a row saved before the update gets the right defaults, the old four-value call still works, signed-out refused, rate limit); every kind end to end: **follow** (named, rolled into one line, a new line after you read it, once an hour per person, switch, blocks in both directions, blocking removes the line), **achievement** (name and code, once, switch, the real unlock path), **feed reaction** (latest reactor and count, one line per item, your own reaction says nothing, switch, blocked people, removed items, the real reaction function), **report** (host and moderators, never the reporter, rolled up, switch), **join** (public open rooms only, host only, never about a leave, removal or other room event, switch, blocks), and **suggestions** (off until switched on, tags and interests, friends first and only real friends whose activity choice lets you see them, never without a reason or for a room you could not join, one a day, one look an hour, the same room not within 30 days, withdrawn when you join or the room closes, goes private or is deleted, a fault in the search never breaks the presence ping); the list (new fields, newest page first, "more" flag, paging backwards, the 50 limit, only your own lines, nothing from rooms or chats you are not in, no room name for a room that is no longer public and open); roll-up details (ceiling 999, line moves to the top, latest wording kept and shortened); faults in any trigger never break the follow, unlock, reaction, report or join; clean-up with the account, the feed item and the room; and that the older chat lines (a mention) still work beside the new ones.
- **Earlier steps still hold:** the older messaging and sticker database tests, run against a stack that includes migrations 13 to 18, pass except four checks that describe things this migration changes on purpose: the old four-value signature of `set_notification_preferences` (replaced), the shape of the switches answer (now eight), and two places that count a host's lines (the host now also has an "achievement" line for Room Creator, which is the new feature). The normal suite keeps the older files on their own stacks.
- **App tests (13 new, plus updates):** the ten kinds and the new fields are read (an odd answer is dropped), the switches are read with the right defaults and an older server is recognised, the sentence and the destination for every new kind (including that a report never shows a name and that every destination is a path on this site), the preference call sends the newer values only when one changed (and sends "off"), the controller changes and undoes the newer switches, a check that the app's list of kinds matches the migration's, and safety-net checks that no app code reads the notification tables, calls the internal functions, or makes any database call but the four allowed ones.
- **Deliberate-break checks:** I broke the migration in **123** ways and the app code in **40**. **41 of the migration breaks and 5 of the app breaks slipped through at first**, which showed real gaps (column defaults of the new switches, the clean-up when a feed item or room is deleted, the 999 ceiling, moving a line to the top, shortening, which suggestion a join removes, blocking removing feed reactions and joins but not chat lines, the hourly and daily limits, friends versus strangers, tag naming and ties, the list's paging and limits, a join line made for a leave, and a few app details). One was a test of mine that had no check at the end (it was meant to show that a suggestion stops naming a room that went private); I finished it. I also found that one of my own new tests was flaky (two lines made in the same instant), which could make a break look "caught" by chance, so I fixed it, re-ran 95 of the 123 breaks with the failing test's name shown, and added tests until each real gap was caught. **9 migration breaks survive on purpose, because they change nothing here:** a second "never about yourself" check for a host's own join (one already exists), a missing recipient or missing person (cannot be stored anyway; only the wording of the refusal would differ), deleting every line that names a room instead of only suggestions (only suggestions name one), the list's own "rooms you have left" check (leaving a room already removes your lines), and three re-grants of rights that the replaced functions already have from earlier migrations. **All 40 app breaks are caught.**
- **Real browser, read only** (localhost, signed in as you): a temporary page of made-up lines showing all six new kinds, read and unread, in dark, light and phone width (deleted afterwards); your real Settings, Notifications page before migration 18 (the four chat switches, no social card, the old wording of "Reactions"); then a sweep of the signed-in pages (Home, Discover, Rooms, Friends, Library, Feed, People, Profile, Settings, Messages) in dark and light at phone width and desktop width: no sideways scrolling, no error screens, no server errors. I did **not** open Insights or Achievements on your account (their first visit can write a time zone or an unlock).

## 5. What is implemented but NOT tested for real

Everything in sections 1 to 3 is built. **Migration 18 on your project: ran, and read back from the dashboard (2026-12-15).** Seen there: `notifications` now has 15 columns (was 12) and `notification_preferences` 11 (was 6); all 15 functions are present (`notification_allowed`, `notify_user`, `recommend_room_if_due`, the five `notify_after_follow` / `achievement` / `feed_reaction` / `report` / `join`, the three clean-ups `notify_after_event_hidden` / `room_change` / `block`, and the four replaced ones), **226 functions in all (was 215)**; `set_notification_preferences` exists **once**, with the eight optional values (the old four-value version is gone), and all of them run with the maker's rights ("Definer"); the **eight `notify_on_*` triggers** are on the right tables (`user_follows`, `user_achievements`, `activity_reactions`, `room_reports`, `room_events`, `activity_events`, `rooms`, `user_blocks`); the two new indexes exist. **Also seen, read only, in your real app on your account:** Settings, Notifications now shows the second card **Social notifications** with its four switches (New followers, Achievements and Rooms you run on; **A room you might like off**), the Reactions line says it covers your feed, and the bell opens and says "You are all caught up"; no errors in the browser or the server log. I switched nothing and clicked nothing that saves. **Not seen:** the function bodies and exact permissions on them (the dashboard does not show them; the database tests do, on a clean copy).

**Not tested against real accounts:**
- a real new-follower, achievement, feed-reaction, report or join line made by a real second account;
- the bell's live update when a line arrives (the existing chat path is used; it is tested with fakes only);
- a real room suggestion (it needs a public room with tags or a friend in it, and the switch on).

## 6. How to test it (with your brother), after you run migration 18
1. **Migration 18: done** (run 2026-12-15 and read back). Publishing the code needs your "Commit and push".
2. Settings, Notifications: the second card **Social notifications** appears; **A room you might like** is off.
3. Have your brother **follow you**: a "started following you" line appears in the bell (live if you have the page open). He unfollows and follows again: still one line. Follow him back and block him: his follow line disappears.
4. Open a **public** room you host; have him join it: "joined" line. Several joins roll into "N joins".
5. Have him **report** the room: "Your room … was reported" with the reason, **no name**.
6. React to one of your own **feed** items from his account: "reacted … to your feed item".
7. Unlock any achievement: its line appears. Switch **Achievements** off, unlock another: no line.
8. Switch **A room you might like** on, set a favourite genre that matches a public room's tag: within an hour of the page being open you get at most one suggestion; switch off and no more come.
9. Regression: sign in and out, friends, rooms, synced music, voice, screen share, room chat, private messages and the existing chat bell lines (a message, a mention, a reaction), files, profiles, Feed, Insights, Achievements, People.
Then tell me, and I read `notifications` back from your dashboard and compare it with what you saw.

## 7. Known limitations
- **In-app only.** No email, no browser push and no phone push.
- **Suggestions ride on the page's "I am here" ping**, so one is looked for only while one of your pages is open; they are not pushed while you are away, and an hourly check means a new matching room may take up to an hour to be noticed.
- **Suggestions are based on tags and friends only** (not listening history); with few public rooms they will rarely appear, and that is correct.
- **A feed reaction line names the reactor** (the person who reacted); only reports are anonymous.
- **Older published code ignores the new lines**: it drops kinds it does not know. Migration 18 is run and the code is pushed (`7c75475`); new lines made before the new build is live stay in the table and appear once it is.
- **Reading a rolled-up line**: marks all of it read; the next event starts a new line.
- The older `listening-engine-migration` test "puts each new song after the last one" is still flaky on its own (Phase 6; not touched).
- The Home "Friends online" and "Recommended rooms" cards and the demo rooms are still sample data.

## 8. What I need from you
- 10F is approved (2026-12-15). The real test is still open: when you and your brother run section 6, tell me and I will read `notifications` back from your dashboard.
- To try it for real: migration 18 is run and the code is pushed (`7c75475`), so do the test in section 6 once the Vercel deployment shows as ready.
- The real two-account tests of 10A to 10F, the GIPHY key and the two-person Phase 9 test are still open from before.
