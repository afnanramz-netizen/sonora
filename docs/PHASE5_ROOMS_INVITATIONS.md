# Phase 5: Rooms and invitations (with basic real friends)

**Status:** **approved by the owner on 2026-12-14** (committed as `8c2e187`, live with migrations 6 and 7). In live use since: a second account has joined a room and been made a moderator. Friend requests and invitations between two accounts were not separately confirmed.

Started 2026-12-14. Written before any code, from an audit of the project as it really is. The brief called this "Phase 5"; the project plan numbers Friends as Phase 5 and Rooms and invitations as Phase 6. This work does both, in the order friends first, so the status table in [DEVELOPMENT_PROGRESS.md](DEVELOPMENT_PROGRESS.md) marks both.

## 1. Audit: what exists, what is only a picture

| Area | State found | Evidence |
| --- | --- | --- |
| Accounts, profiles | **Real.** Sign-up, sign-in, profile, avatar upload. Profiles are readable only by their owner. | migration 1; `profiles_select_own` |
| **Friends** | **Demo only.** The Friends page runs on made-up people ("Demo only. Nothing was saved."). **No friendship table exists.** | `friends-view.tsx` imports `mock-data/friends`; no `friend` in any migration |
| Rooms: create, list, join, leave, delete | **Real and live-tested.** One source per room (Spotify, YouTube, SONORA coming soon), public or private, 10 rooms per host, 50 people per room (fixed). | migration 2; 57 database tests |
| Roles | **Real in the database:** `host`, `co_host`, `member`. **No screen** to promote, demote or remove anyone; a host can only remove people with a raw delete. | `members-panel.tsx` shows labels only |
| Invitations | **One permanent invite code per room**, stored in plain text, never expires, cannot be revoked, no use limit. No invitations to a person, nothing to accept or decline. | `room_invites`, `join_room_by_code` |
| Room details | Name, category, private flag, source. **No description, cover image, capacity setting, invitation permissions.** Only the name can be edited, and there is no screen for it. | `grant update (name)` |
| Discover rooms | 12 newest public rooms, no search, filter, sort or paging, no host, no capacity. The Rooms page shows these above demo rooms. | `list_open_rooms`, `rooms-view.tsx` |
| Closing a room | Delete only (everything is erased). No closed state. | `deleteRoomAction` |
| Ownership transfer | None. The host cannot leave. | `leaveRoomAction` |
| Realtime | Private Broadcast channel per room (members only): queue, playback, membership changes. **No Presence. Nothing for invitations or friends.** | `broadcast_room_change`, `use-room-live.ts` |
| Notifications menu | Demo content. | `notifications-menu.tsx` |

Existing work that must keep working: the queue, shared playback, Spotify and YouTube rooms, add-to-room, the 57 room database tests, the live member channel.

## 2. Decisions (mine, so you can overrule them)

1. **Friends: basic and real, inside this phase** (your choice). Request by @username, accept, decline, cancel, remove, real list. **Not built:** blocking and privacy settings (a later phase).
2. **I extend the existing `rooms` and `room_members` tables. I do not create a second `listening_rooms` table.** A second table would duplicate every room and break the queue, playback and tests. New tables, with your brief's names: `room_invitations` (to a person), `room_invite_links` (shareable links). Added by me: `friendships`, `room_events` (the activity list).
3. **Role names:** the database keeps `co_host`; the app calls it **Moderator** (everything a co-host could already do stays, plus the new membership powers).
4. **Close is not delete.** Closing makes a room read-only, takes it out of discovery, cancels invitations and links and refuses new members. Delete (host only) still erases everything.
5. **Invitation links:** the token is made on the server (256 random bits). Only its SHA-256 hash reaches the database, so nobody with database access can rebuild a link. It is shown **once**, at creation. Every link has an expiry and an explicit use limit (1 = single-use, up to 100); there is no unlimited link.
6. **Old permanent codes:** rooms made before this migration keep their old code working (unless the host turns links off), with a button to switch it off for good. New rooms get no old-style code.
7. **Cover images:** a public bucket `room-covers`, random file names, writable only by the room's host (same approach as profile pictures).
8. **Direct invitations only go to friends.** You cannot invite a stranger by guessing a username (that would be a spam channel). Link invitations are for everyone else.
9. **"Most active"** means the most people in the room at the moment (membership), not live presence, because the database cannot see who has a browser open. Online status inside a room uses Realtime Presence and is shown only there.
10. **Migrations are files for you to run.** I never run one against your live database. Everything is tested in an in-memory copy first; anything on live Supabase is reported as verified only after you have run the migrations and I have tried it.

## 3. Out of scope (as your brief says)

Voice, screen sharing, synchronized playback, persistent room chat (Phases after this one). Blocking and friend privacy. Banning people. Real audio for SONORA Music rooms.

## 4. Checklist

- [x] Audit existing project
- [x] Decide scope for friends (basic and real)
- [x] Migration 6: friends (`friendships`, request/respond/remove functions, lookup by username, live updates)
- [x] Migration 7: rooms and invitations (room details, capacity, status, closing, roles and removal, ownership transfer, direct invitations, invitation links, discovery search, activity list, cover bucket, live updates)
- [x] Database tests for both migrations (including every permission in your brief), plus an upgrade test with old live data
- [x] Server rules and actions (Zod on every input, server-side permission checks)
- [x] Friends screens (replace the demo)
- [x] Rooms screens: discover, create room, room page, invite panel, invitations inbox, settings, participants, activity, join page
- [x] Realtime code: member joins and leaves, invitation status, settings and closure, Presence for online status (written; **not yet exercised against a real Supabase**)
- [x] Desktop and mobile layout checks (sample data in a temporary page, since deleted; see section 6)
- [x] Tests, lint, type-check, build
- [ ] Live check against your Supabase (only after you run migrations 6 and 7, and only with two accounts)
- [x] Docs, memory, report

## 5. What was built

**Database (two migrations for you to run, in this order):**

| File | Adds |
| --- | --- |
| `supabase/migrations/20261214100000_friends.sql` | `friendships` (pending or accepted, one row per pair), `send_friend_request`, `respond_friend_request`, `remove_friendship`, `list_friendships`; limits of 50 pending and 200 friends; live updates to the two people only. |
| `supabase/migrations/20261214120000_rooms_invitations.sql` | New room columns (description, cover, capacity 2 to 50, who may invite, links on or off, moderators may remove, open or closed); `room_events` (activity list); `room_invitations`; `room_invite_links` (hash only, no direct access); functions for roles, removal, ownership transfer, closing, invitations, links, discovery, activity; private-channel and Presence policies; the `room-covers` bucket. Safe to run again. |

**Roles and powers** (enforced in the database; the buttons only mirror them):

| Action | Host | Moderator | Member |
| --- | --- | --- | --- |
| Change settings, cover, capacity, close, delete, switch off the old code | yes | no | no |
| Promote or demote moderators, hand over the room | yes | no | no |
| Remove a member | yes (anyone) | only ordinary members, and only if the host allows it | no |
| Invite friends, make links | yes | if the invite rule allows | if the invite rule allows |
| Queue and playback | as before | as before | as before |
| Leave | not while host (hand over first) | yes | yes |

**Screens:** Friends (Friends, Requests, Sent; add by username), Rooms (invitation inbox, your rooms with covers, join by link or code, discovery with search, source filter, newest or most active, pages), Create room (cover, description, capacity, invite rule, private, links, moderators), Room page (cover header, host, avatars with online dots, activity list, member management, invite window with Friends, Link and Sent tabs, settings window, leave, closed notice), Invitation link page (preview before joining; clear sentences for expired, switched-off, used-up and closed links).

## 6. Test results (2026-12-14)

| Check | Result |
| --- | --- |
| Database tests (in-memory copy of Postgres, all migrations in order) | **8 files, 336 tests passed**: friends 21, rooms and invitations 92, old-data upgrade 7, plus the earlier profile and room suites |
| Whole suite (`npx vitest run`) | **46 files, 1131 tests passed** |
| `npx tsc --noEmit` | clean |
| `npx eslint src tests --max-warnings=0` | clean |
| `npm run build` | passed; the new routes `/api/v1/friends`, `/api/v1/invitations`, `/api/v1/rooms/discover`, `/api/v1/rooms/[roomId]/invites`, `/api/v1/rooms/[roomId]/cover` are registered |
| Signed-out requests to every new route | refused (403 without a same-site header, 401 with one); new pages redirect to sign-in |
| Browser, desktop 1280 wide and phone 375 wide | Friends, Rooms, Create room, Room page, Invite window (3 tabs), Settings window, Invitation page (valid and expired): no sideways scrolling; tall windows scroll inside themselves |

The browser checks used **sample data in a temporary page that has been deleted**, because there is no second account and migrations 6 and 7 are not on the live database. They prove layout and behaviour of the screens, not the database.

A layout bug found and fixed on the way: tall dialogs (settings, create room) were cut off with no way to scroll. They now scroll inside themselves (`globals.css`).

## 7. Not verified against the real Supabase

Everything under "Database tests" ran in an in-memory Postgres with small stand-ins for Supabase's own parts (`tests/db/supabase-stub.sql`, `realtime-stub.sql`). **Not proven live:** Realtime private channels and Presence policies, the `room-covers` bucket policies, the two-account flows (request, accept, invite, join by link, remove). The new screens show "not available yet" messages against the live database until migrations 6 and 7 are run.

## 8. Remaining limitations

- No blocking, friend privacy settings, or banning.
- Online dots exist only inside a room (no global "friends online").
- The notifications bell is still demo content; invitations arrive in the Rooms page inbox, live.
- Usernames can be looked up to send a friend request; this is limited to 10 requests a minute per person.
- Covers are cropped and shrunk in the browser; the server checks type, size and magic bytes but does not re-encode.
- SONORA Music rooms still cannot play anything (no licensed music).
- Voice, screen sharing, synchronized playback and persistent chat are untouched, as briefed.

## 9. Exact manual steps

1. Supabase Dashboard, **SQL Editor**: open `supabase/migrations/20261214100000_friends.sql`, paste, **Run**. Then the same with `20261214120000_rooms_invitations.sql`.
2. Check **Storage**: a public bucket `room-covers` now exists (created by migration 7).
3. Check **Realtime, Settings**: "Allow public access" stays **off** (private channels are used).
4. Tell me when done. With two accounts we then test: friend request and accept; invite; accept; join by link; remove; closing; cover upload; online dots.
