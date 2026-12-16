# SONORA: migration checklist and rollback notes

Written 2026-12-15 (Phase 11F, audit finding M10: "migrations only go forward, no documented rollback"). **Read this before running or undoing any migration.**

## 1. The honest summary

- SONORA has **21 migrations** in `supabase/migrations/`. They only go forward: Supabase runs what is in that folder in file-name order, and nothing in the project can undo one by itself.
- **Three of the twenty-one have a rollback script that was rehearsed:** migration 19 (security hardening), migration 20 (query performance) and migration 21 (account trust, Phase 12B), in `supabase/rollbacks/`. The rehearsal is a test (`tests/db/rollback-rehearsal.test.ts`): it builds the database up to the step before, records every function, index, policy and right, applies the migration, applies the rollback, and checks that everything matches the record. **It runs in an embedded Postgres, not on Supabase**, so it proves the SQL is right, not that Supabase will accept it.
- **For migrations 1 to 18 there are only the notes below** (what each one added and what undoing it would mean). They were **not rehearsed**, and undoing most of them destroys data. For those, the real safety net is a **backup taken before you run anything** (see [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md)). Right now there is no automatic backup on your plan.
- The rollback scripts are **not migrations**. They live in `supabase/rollbacks/`, which Supabase never reads, so nothing can run them by accident. You paste one into the SQL Editor by hand if you decide to undo.

## 2. Before you run any migration (checklist)

1. **Take a fresh export** of the database (BACKUP_AND_RECOVERY.md, section 3). If you cannot, say so to yourself out loud: you are about to change a database you cannot restore.
2. **Read the header of the migration file.** Every SONORA migration says what it creates, what it changes, what it does not touch, and whether it is safe to run twice. They are all written to be run twice without harm (`if not exists`, `create or replace`, `drop ... if exists`).
3. **Try it on the test project first** once one exists (Step 11E). Never test a migration on the live project.
4. **Order matters:** run in file-name order, never skip one, never run one that is already run unless its header says it is safe to (all do). **After migration 19, never run an older migration (1 to 18) on its own:** it would put the old policies back (calling helpers that are now closed to browsers) and rooms and chat would refuse. If it happens, run migration 19 again straight afterwards; it puts everything right.
5. **Run it** in the Supabase SQL Editor. Expect "Success. No rows returned".
6. **Read it back** (read-only): the new tables, indexes or functions are in the dashboard lists, the Security Advisor shows no new warning, and the function count is as expected.
7. **Open the live site** and use the parts the migration touches. Tell me what you see; I cannot sign in for you.
8. **Only then** publish code that depends on it. Run the migration first and the code second, never the reverse (the code is written to cope with a missing migration, but a half-way state is harder to reason about).

## 3. If a migration goes wrong

| What you see | What to do |
| --- | --- |
| The editor shows an error and stops | Nothing has to be undone by hand if the editor ran the script as one unit, but **I have not verified that the Supabase editor wraps a script in a single transaction**. Read the error, then check what the script had already created (the dashboard lists). Because every migration is safe to run twice, the usual fix is to correct the cause and run it again. |
| It succeeded but the site is wrong (rooms or chat refuse, a page errors) | Migration 19 or 20 are the recent ones: run its rollback (section 4). For an older one, restore from the export (section 5), unless the migration only added things the old code ignores (then leaving it is safe). |
| You are not sure | Do nothing further and ask. A second migration on top of a wrong state makes the problem harder to read. |

## 4. The three rehearsed rollbacks

| Migration | Rollback script | What it does | What it does not touch | Risk after |
| --- | --- | --- | --- | --- |
| **21** account trust | `supabase/rollbacks/20261215100000_account_trust.down.sql` | Removes the five functions (`report_user`, `report_message`, `export_my_data`, `my_storage_objects`, `delete_my_account`) and the two report tables with their indexes. | Every account, profile, message, room and file; reports about **rooms**. | **Deletes the person and message reports that were filed (export them first, docs/MODERATION.md). It cannot undo an account deletion that already happened.** After it, "Delete account", "Download my data" and Report for people and messages answer "not available yet". |
| **20** query performance | `supabase/rollbacks/20261214320000_query_performance.down.sql` | Puts the four functions (`get_chat_summary`, `search_messages`, `discover_rooms`, `discover_people`) back to their earlier text, puts the old partial feed index back, drops the three new indexes. | Any table, row or other function. Nothing is deleted. | The app works as before migration 20: slower on big data, unread counts exact (not capped at 100). No code change needed. |
| **19** security hardening | `supabase/rollbacks/20261214310000_security_hardening.down.sql` | Gives signed-in people their old right to call the ten helper functions, points the 31 policies back at the public helpers, removes the private copies (and the `private` schema if empty), removes `api_take()`. | Any table or row (counters written by `api_take` stay in `chat_budget`, small, they expire). | **Re-opens audit finding M2** (a signed-in person can ask whether someone else is in a room whose id they know). The new code calls `api_take()` and keeps working without it (it fails open to the old per-server limits), but redeploying the code from before 11A is cleaner. **Undo 20 before 19** (20 does not depend on 19, but the order of the file names is the order of the story). |

How they were checked (`tests/db/rollback-rehearsal.test.ts`): the database is built to the step before; a record is made of every function (its full text), every index, every policy (its rule text) and every execute right on the ten helpers and the four functions; the migration is applied; the rollback is applied; the record is made again and compared. Each script is also run twice (safe to repeat).

## 5. Every migration: what each added, and what undoing means

"Undo" here means the objects to remove, **in reverse order of what depends on what**. It is an outline, not a script, and **it was not rehearsed**. Removing a table removes everything in it for good.

| # | Migration | Added (tables / notable objects) | Holds people's data? | Undoing it |
| --- | --- | --- | --- | --- |
| 1 | profiles and avatars | `profiles`; the sign-up trigger; `avatars` storage bucket | **Yes** (every account's profile) | Drop trigger `on_auth_user_created`, then `profiles`, then the bucket (its files go too). **Everyone's profile is lost.** |
| 2 | rooms, queue, playback | `rooms`, `room_members`, `room_invites`, `room_queue_items`, `room_playback_state`; 15 functions; broadcast triggers | **Yes** | Drop in reverse dependency order; all rooms lost. |
| 3 | liked and recent tracks | `user_liked_tracks`, `user_recently_played` | **Yes** | Drop both tables; likes lost. |
| 4 | playlists | `playlists`, `playlist_tracks`; 10 functions | **Yes** | Drop both; playlists lost. |
| 5 | saved albums, followed artists | `user_saved_albums`, `user_followed_artists` | **Yes** | Drop both. |
| 6 | friends | `friendships`; 8 functions | **Yes** | Drop `friendships`; friends lost. |
| 7 | rooms and invitations | `room_events`, `room_invitations`, `room_invite_links`; columns on `rooms`; `room-covers` bucket; 32 functions | **Yes** | Drop the three tables, the added columns and the bucket. |
| 8 | listening engine | columns on `room_playback_state` and `room_queue_items` (`sort_key` and others); 6 functions | Queue order | Drop the added columns and triggers; queue order falls back to time added. |
| 9 | voice chat | `voice_sessions`; 13 functions | Short-lived (live sessions) | Drop the table and functions. Nothing lasting is lost. |
| 10 | screen sharing | `screen_shares`, `screen_signal_budget`; 13 functions | Short-lived | Drop both tables and functions. |
| 11 | messaging | 11 tables (`conversations`, `messages`, `message_*`, `notifications`, `notification_preferences`, `user_presence`, `chat_*`); 56 functions; `chat-media` bucket | **Yes, the most** (all messages and files) | Drop everything in dependency order and the bucket. **All chat is lost.** |
| 12 | stickers and GIFs | columns on `messages`; 9 functions | In messages | Drop the added columns (sticker and GIF messages lose their picture reference). |
| 13 | social foundations | `user_privacy`, `user_blocks`, `user_follows`; columns on `profiles`; `profile-covers` bucket | **Yes** (privacy choices, blocks, follows) | Drop the three tables, the columns and the bucket. |
| 14 | listening record | `listening_sessions`, `listening_days`, `listening_tracks`, `listening_companions`; column on `user_privacy` | **Yes** (listening history) | Drop the four tables and the column. |
| 15 | achievements | `achievement_definitions`, `user_achievements`, `voice_credit`; 6 triggers | **Yes** | Drop the tables and triggers. |
| 16 | social feed | `activity_events`, `activity_reactions`; 7 triggers; column on `user_privacy` | **Yes** (feed items, reactions) | Drop the two tables, the triggers and the column. |
| 17 | discovery | `room_reports`; columns on `rooms`; 11 functions | **Yes** (reports) | Drop the table and columns. |
| 18 | notifications for social | columns on `notifications` and `notification_preferences`; 8 triggers | In notifications | Drop the triggers and added columns. |
| 19 | security hardening | `private` schema and ten wrappers, `api_take`, 31 policies repointed | No | **Rollback script, rehearsed** (section 4). |
| 20 | query performance | 3 indexes, 4 functions replaced | No | **Rollback script, rehearsed** (section 4). |
| 21 | account trust | `user_reports`, `message_reports`; 5 functions | **Yes** (reports) | **Rollback script, rehearsed** (section 4). Deleting the tables drops the reports. |

## 6. A rule for future migrations

Every new migration should arrive with its own `supabase/rollbacks/<same name>.down.sql` when its change can be undone without losing data (functions, indexes, policies, rights), and with a line in its header saying so when it cannot (new tables hold data: the undo is a backup restore). Add it to the rehearsal test so the claim stays true.
