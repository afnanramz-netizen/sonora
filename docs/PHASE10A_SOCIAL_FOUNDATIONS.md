# SONORA Phase 10A: privacy, blocks, follow and public profiles

**Status:** **Approved by you on 2026-12-15** ("Approve A B C D", for steps 10A to 10D together). Built 2026-12-14; **committed as `55fe512` and published.** **Migration 13 was run on the live project by you on 2026-12-14 and read back from the dashboard (section 4a).** **The approval did not come with a reported two-account, real-room or real-unlock test, so those are still NOT confirmed live:** at the last read of your database (2026-12-15, estimated row counts) every table these four steps add was still empty (friendships, follows, blocks, privacy rows, listening sessions and days, achievements, feed items and reactions: all 0). In particular **no two-account test has been done** (sections 5 to 7 are exact about what was and was not).

This is the first of six steps of Phase 10 (see [PHASE10_PLAN.md](PHASE10_PLAN.md)). It builds only the foundations everything else will filter through: real privacy settings, blocking, one-way following, and a real profile page for every person. The feed, listening statistics, achievements, discovery and notifications are later steps and are **not** built.

---

## 1. What you get

- **A profile page for everyone, at `/u/<username>`**, and your own at `/profile`. A cover picture, avatar, name, bio, favourite genres and interests, friend / follower / following counts, people you have in common, favourite artists and recently played songs (each only when the owner allows it).
- **Real privacy settings** (Settings, Privacy), saved to your account: who can open your profile (Everyone / Friends only / Only me), who can see your favourite artists, who can see your recently played songs. Defaults are private: **friends only, artists to friends, recent songs to nobody, and nobody can be followed until they choose Everyone.**
- **Follow and unfollow** people whose profile is set to Everyone. Your own follower and following lists (only you can open them).
- **Block and unblock.** A block ends a friendship or waiting request and any follows between the two, hides each from the other, and stops friend requests. The blocked person is never told and cannot ask who blocked them.
- **Cover pictures:** choose, change or remove your cover on your profile (shrunk and re-saved in the browser, checked again on the server, stored in your own folder).
- **Friend names on the Friends page now open their profile.**
- **What was removed:** the old profile page's "Demo numbers", "Top tracks (Demo)" and "Recent activity (Demo)" blocks. Their real replacements (listening stats, achievements, activity) arrive in 10B to 10D. The Settings "Privacy" tab no longer has the three browser-only switches that did nothing; "Who can invite you to rooms" and "Show what I am listening to" stay in a clearly marked "Not active yet" box.

## 2. How it behaves (the rules)

- **One check for everything.** Another person's profile can only be read through one database function (`get_profile`). It looks at their settings, whether you are friends, and blocks in both directions. A person who does not exist and one who blocked you (or whom you blocked) look exactly the same: "not found".
- **The limited card.** If their settings do not let you in you see only their name, picture and the way to ask to be friends ("This profile is not shared with you"). A request you sent or received still shows, so you can answer or take it back.
- **Sections never go wider than the profile.** If your profile is "Only me", a friend sees the limited card even if your artists are set to Friends.
- **Hidden is not the same as empty.** A section you may not see is simply not drawn; one you may see but that has nothing says so (only on your own page).
- **Following needs a public profile.** Switching away from Everyone removes the people who follow you but are not your friends (they could no longer see you). You are asked first. Friends who follow you stay. People **you** follow are never touched.
- **Blocking:** friendship and follows between the two are deleted; neither can send the other a friend request (they get the same "No one on SONORA has that username" as for a name that does not exist); neither can follow the other. Unblocking does **not** bring a friendship or follow back.
- **Limits (in the database):** 500 follows, 200 blocks, 30 block changes an hour, 120 follow changes an hour, 30 privacy changes an hour, 120 profile views a minute. Each has a plain sentence.
- **Favourite artists and recent songs show names through the viewer's own Spotify (or YouTube) connection**, exactly like the Library: SONORA stores only ids. A viewer who has not connected Spotify sees "Connect your Spotify account to see this artist's details."

## 3. What was built

### Database (migration 13: `supabase/migrations/20261214250000_social_foundations.sql`)
Safe to run twice; it only adds, apart from one replaced function. Run it **after migrations 1 to 12.**

| New | What it is |
| --- | --- |
| `user_privacy` | `profile_visibility` (everyone / friends / private), `artists_visibility` and `history_visibility` (everyone / friends / nobody). No row = the private defaults. |
| `user_blocks` | `(blocker, blocked)`, not self, indexed from both sides. |
| `user_follows` | `(follower, followee)`, not self, indexed by followee. |
| `profiles.cover_path` | A cover in the owner's folder only (table check on the exact path shape). Owners may update it (the existing row policy limits that to their own row). |
| bucket `profile-covers` | Public by address like avatars (random file names, nobody can list it), 2 MB, JPEG / PNG / WebP; four storage policies tie add, see, replace and remove to the person's own folder. |
| functions you call | `get_profile`, `get_my_privacy`, `set_my_privacy`, `follow_user`, `unfollow_user`, `list_my_follows`, `block_user`, `unblock_user`, `list_blocks` (signed in only; `anon` cannot call them). |
| helpers (browsers cannot call them) | `is_blocked_between`, `effective_privacy`, `friend_ids`, `rule_allows`. |
| **replaced** | `send_friend_request(text)`: identical, plus "a blocked pair is answered like an unknown username". Same name and arguments, so nothing else needs to change. |

**Row Level Security:** all three new tables have RLS on, **no policy and no table rights for browsers**; everything is a function that reads `auth.uid()` itself, with `search_path = ''`. Rate limits reuse the chat budget (`chat_take`).
**Storage changes:** the new `profile-covers` bucket and its four policies (above). Nothing existing changed.
**Environment variables:** none.

### App code
- **New:** `src/lib/social/` (types, privacy rules and sentences, profile parsing, failure sentences, cover paths, schemas, server queries); `src/features/social/actions.ts` (follow, unfollow, block, unblock, save privacy, list your followers or following); `src/features/social/components/` (profile screen, action buttons, cover controls, favourite-artists and recent-songs sections, followers list, privacy panel, blocked list); `src/app/(app)/u/[username]/page.tsx`; `src/app/api/v1/profiles/me/cover/route.ts`.
- **Changed:** `src/app/(app)/profile/page.tsx` (now your real profile), `src/app/(app)/settings/page.tsx` and `settings-view.tsx` (real Privacy tab and Blocked people), `src/components/social/friend-card.tsx` and `friends-view.tsx` (names link to profiles), `src/lib/auth/routes.ts` (`/u` is a signed-in-only area).
- **Removed:** `src/features/profiles/components/profile-view.tsx` (the demo profile).
- **Before migration 13 is run:** `/profile` still works and shows your own details with a note; `/u/<name>` says profiles are not available yet; the Privacy tab says so; covers say "not available yet". Nothing else changes and nothing breaks.

## 4. Tests and results (all done on one machine, with fake accounts)

- **Whole project: type check clean, lint clean (no warnings), production build succeeds, 2,232 tests pass in 88 files (137 new).**
- **Database tests (59, real SQL in an in-memory Postgres, on top of migrations 1 to 12):** browsers cannot touch the three tables or the helpers; privacy defaults are private; settings are saved, refused when invalid, rate limited; going private removes only non-friend followers; the profile reading matrix (stranger / friend / owner x everyone / friends / private x artists / history rules, limited card, blocked both ways, relationship and request ids, counts, mutual friends capped at 6 but fully counted, 12 newest artists, 10 newest songs); follow rules and limits; block removes friendship, request and follows and hides both ways; blocked friend requests answered like an unknown name; the replaced friend-request function still behaves for everyone else (ask, accept the other way, already friends, self, 50 waiting); cover path rules and the four storage rules.
- **App tests (78 new):** profile and list parsing (including hostile shapes), username addresses, privacy words, cover paths, plain-words failures; the six actions (checked who is asking, input checked again, only the right function with only the right values, nothing raw returned); the cover route (order of checks, the file's first bytes decide its type, own folder only, no leftover file after a failed save, old cover removed only after the new one is saved); safety-net checks that no social code uses the secret key, draws text as HTML or reads the tables directly.
- **Deliberate-break checks:** I broke the migration in 65 ways and the app code in 31. All were caught; **6 first slipped through** (three table defaults, two storage rules that were hidden behind other rules, and an empty-file message), and I added tests until each was caught.
- **Real browser, read only** (localhost, signed in as you, plus a temporary page of made-up people that I deleted): profile for a stranger, a friend, yourself, a limited card, a request waiting, an empty profile, the privacy panel and blocked list, dark and light themes, phone and desktop widths. A real bug found this way and fixed: the person's name was half hidden behind the cover. Against your real project (migration not run): `/profile` shows your real details with the "not available yet" note, and the Privacy tab says it is not available yet.
- **The flaky queue test from before did not fail this time**; it is still unfixed (see the Phase 9 report).

### 4a. After you ran migration 13 (read back from your live project, read only)
- **Dashboard:** `user_privacy`, `user_blocks` and `user_follows` exist (5, 3 and 3 columns, empty), each with Row Level Security on, **no policies** and "API Disabled" (browsers cannot touch them). `profiles` has its new column (10 columns now). All 9 new functions and the 4 helpers are present, and `send_friend_request` is there. The **profile-covers** bucket exists, is public by address, 2 MB, JPEG / PNG / WebP, with its **4 policies** (`profile_covers_insert / select / update / delete_own_folder`).
- **Your real app on your real project (localhost, signed in as you):** `/profile` now loads through the real database function with no "not available yet" note: your name, the "Friends only" badge (the private default), 0 friends, 0 followers, 0 following (true: you have none), "Add a cover", Edit profile and Privacy buttons. **Settings, Privacy** shows your saved choice, "Friends only" (the default), read from the database. **`/u/ibad_ramz`** (a real second account) shows only the limited card, "This profile is not shared with you", with Add friend (I did not press it). **A name that does not exist, and a malformed address, both show "not found".**
- **Not done on purpose:** I changed no setting, followed, blocked or sent no request, and uploaded no cover. Those need the two-person run.

## 5. What is implemented but NOT tested for real
Everything in sections 1 to 3 is built. **Not tested against a real Supabase project or with real accounts:**
- migration 13 has run on your project and what it created is confirmed (4a), but nothing has been **written** through it yet (no setting saved, no follow, no block);
- following, blocking, privacy and profile viewing between two real accounts, and seeing each other's cover;
- a real cover upload to real Storage, and the real storage rules (they are tested in the test database only);
- favourite artist and recent song names (they need a connected Spotify or a YouTube key; the "not connected" sentence was seen);
- the Friends page link, the Message button and the friend-request buttons on a profile with a real second person.

## 6. How to test it (with your brother), after you run migration 13
1. **Run migration 13** (tell me and I will copy it to your clipboard; then I read it back from the dashboard).
2. Be signed in as **A** (you) on one device and **B** (your brother) on another.
3. **Private by default:** B opens `/u/<A's username>`: B sees only the card "This profile is not shared with you" (or the full profile if you are already friends). A sets nothing yet.
4. **Make A public:** A, Settings, Privacy, "Everyone", Save. B reloads the page: the full profile, a **Follow** button and **Add friend**. B presses Follow: A's profile shows 1 follower and A's followers list (tap "Followers") shows B.
5. **Cover and profile:** A adds a cover (a picture under 12 MB; it is shrunk first) and edits the bio. B reloads and sees both. Remove the cover; it disappears.
6. **Friends:** B presses Add friend; A sees "Accept request" on B's profile and on Friends. After accepting both show "Friends" and **Message** works.
7. **Sections:** A sets artists to "Everyone" and follows an artist in Library; B sees it (needs B's Spotify connected for the name). A sets recent songs to "My friends": B (friend) sees them; after A removes the friendship B does not.
8. **Going private:** A sets "Friends only" and confirms: B (if only a follower, not a friend) is removed from A's followers.
9. **Block:** A opens B's profile, `...` menu, Block. B reloads A's page: "not found". B cannot send A a friend request ("No one on SONORA has that username"). A's Settings, Privacy, Blocked people lists B; Unblock restores visibility (not the friendship).
10. **Regression:** sign in and out, Friends, rooms, synced music, voice, screen share, room chat, private messages, files.
Then tell me, and I will read the rows back (`user_privacy`, `user_follows`, `user_blocks`, the storage folder) from your dashboard, as with Phase 9.

## 7. Known limitations
1. A profile can only be reached by its address (`/u/name`), from Friends, from a followers list or from "in common". **Finding people to follow arrives in 10E (discovery).**
2. **Blocks reach only the new social features and friend requests.** They do not remove someone from a room you share, from room chat or voice, and an old private conversation stays readable (no new messages can start, since the friendship is gone).
3. A person whose profile is not shared still shows their **name and picture** to anyone who knows their username (that is already true for friend requests).
4. Cover pictures are public by address, like avatars (random file names, nobody can list them). A deleted account leaves its picture files in Storage (the database rows go).
5. The earlier browser-only privacy choices cannot be read by the server, so everyone starts on the private defaults and picks again.
6. Favourite artists and recent songs depend on the **viewer's** own Spotify or YouTube setup for names and pictures.
7. Only you see your followers and following lists; there is no list of someone else's.
8. No notification for a new follower yet (10F). The profile has no listening statistics or achievements yet (10B, 10C). No people search yet (10E).

## 8. What I need from you
- Say whether 10A is approved, or what to change.
- ~~Run migration 13~~ Done by you, and read back (4a).
- Tell me when to commit and publish (this step is **not** committed yet), then try the steps in section 6 with your brother.
- The GIPHY key and the two-person Phase 9 test are still open from before.
