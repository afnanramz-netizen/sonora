# SONORA: Database Schema

> **PARTLY BUILT.** Migration 1 (`supabase/migrations/20261212190000_profiles_and_avatars.sql`, Phase 3) implements **section 3.1 `profiles` and the `avatars` storage bucket**, and is tested in a local Postgres simulation (`tests/db/`). **It has been run on the owner's live Supabase project** (2026-12-12): the table, its 3 policies and the bucket exist, the sign-up trigger created a real profile, and a live sign-in, profile edit and picture upload and removal worked (details in `DEVELOPMENT_PROGRESS.md`). Rules between two real confirmed accounts are still verified only in the simulation. Every other table below is still a **proposed design** that later phases will implement and test; names, columns and limits may change. Treat statements about those tables as "expected", not "done".

## 1. Conventions

| Topic | Rule |
| --- | --- |
| Database | PostgreSQL on Supabase. Application tables live in the `public` schema. |
| Keys | `uuid` primary keys with `default gen_random_uuid()`, except where a natural key is clearly better (marked below). |
| Times | `timestamptz`, stored in UTC. `created_at` on every table; `updated_at` where rows change, kept current by a trigger. |
| Names | `snake_case`. Tables are plural, enums are lower-case words. |
| Enums | Implemented as Postgres enum types or text columns with a `check` constraint. Decided in Phase 3. |
| Deletion | Foreign keys state what happens on delete (`cascade`, `set null`, `restrict`). Messages are soft-deleted (`deleted_at`) so rooms can show "message removed". |
| RLS | Row Level Security is **enabled on every table**. With no policy, access is denied. There is no "allow all" policy anywhere. |
| Who can write | Clients write only what a policy allows. Anything multi-step or sensitive (accepting a request, joining a room, redeeming an invite) goes through a SQL function so it is atomic and checked in one place. |
| Personal data | Email addresses stay in `auth.users` and are **never copied** into `public` tables. |

### Helper functions (expected)

Policies call small functions so the rules are written once and avoid recursion between tables. Each is `security definer` with a fixed `search_path` and returns only a yes/no or a role.

| Function | Returns |
| --- | --- |
| `is_room_member(room_id)` | true if the current user is an active member of the room |
| `room_role(room_id)` | `host`, `co_host`, `member` or null for the current user |
| `are_friends(user_id)` | true if the current user and `user_id` are friends |
| `is_blocked_between(user_id)` | true if either user has blocked the other |

Policies write the current user as `(select auth.uid())` so Postgres evaluates it once per query instead of once per row.

## 2. Relationship overview

```
auth.users 1───1 profiles 1───1 user_preferences
                  │
                  ├──< friend_requests >── profiles          (sender, recipient)
                  ├──< friendships >────── profiles          (user_a, user_b)
                  ├──< notifications
                  ├──< playlists ──< playlist_tracks
                  │
                  └──< rooms (host) ──< room_members >── profiles
                           │
                           ├──< room_invitations
                           ├──< messages ──< message_attachments
                           │        └──< message_reactions (additional)
                           ├──1 playback_state
                           └──< playlists (optional, room-scoped)
```

## 3. Entities

### 3.1 `profiles` (built in Phase 3, migration 1)

One row per account. The public face of a user inside SONORA.

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | uuid | no | **PK**. **FK** → `auth.users(id)` on delete cascade. Same value as the auth user id. |
| `username` | text | no | Lower-case handle. Check `profiles_username_format`: `^[a-z0-9_]{3,24}$`. **Unique** (index `profiles_username_key`). Matches `usernameSchema` in code. |
| `display_name` | text | no | Check: 1 to 40 characters, no control characters. Matches `displayNameSchema`. |
| `avatar_path` | text | yes | Path in the `avatars` bucket, always `<this user's id>/<random uuid>.<jpg\|png\|webp>` (check `profiles_avatar_path_in_own_folder`, so a profile can never point at someone else's picture). Null means the generated default avatar. |
| `bio` | text | yes | Check: at most 160 characters. |
| `favorite_genres` | text[] | no | **Added in Phase 3.** Default `{}`. At most 8 items, each 1 to 30 characters, no control characters (function `is_valid_tag_list`). |
| `listening_interests` | text[] | no | **Added in Phase 3.** Same rules as `favorite_genres`. |
| `created_at` | timestamptz | no | default `now()`. Clients cannot change it. |
| `updated_at` | timestamptz | no | Set by trigger `profiles_set_updated_at`. Clients cannot change it. |

**Relationships:** referenced by almost every other table.
**Indexes:** unique on `username` (stored lower-case). A trigram index is not added yet (search arrives with friends).
**Created by:** trigger `on_auth_user_created` → function `handle_new_user()` (`security definer`, `search_path = ''`). It runs in the same transaction as the account's creation, so an account and its profile exist together or not at all. The display name comes from the sign-up form (`raw_user_meta_data.full_name`), cleaned and capped at 40; if it is missing or unusable the profile is "Listener". The username is derived from the name; on a clash it retries with a random suffix and finally a name built from the user id. The function is written never to fail a sign-up for a naming reason. The app also repairs an account that somehow has no profile (the insert policy below allows a user to create only their own row). A one-off backfill in the migration gives a profile to accounts that existed before it.

**RLS as built** (enabled in the same migration that creates the table)

| Operation | Policy | Notes |
| --- | --- | --- |
| select | `profiles_select_own`: signed-in user, own row only | Deliberately strict for now. The wider rules (friends, people in the same room, exact-username lookup) are added by later migrations together with the features that need them, so nothing is exposed that has not been designed. The open-discovery question in section 7 stays open. |
| insert | `profiles_insert_own`: signed-in user, `id` must equal their own id | **Deviation from the Phase 1 draft** ("none from clients"): the Phase 3 brief asks for insert-own, and it lets the app repair a missing profile. A user still cannot create anyone else's profile. |
| update | `profiles_update_own`: signed-in user, own row, and the row must still be their own afterwards | Column-level privileges also limit what can change: `username`, `display_name`, `avatar_path`, `bio`, `favorite_genres`, `listening_interests`. `id`, `created_at` and `updated_at` cannot be changed by a client. |
| delete | none | A profile disappears only when its account is deleted (cascade). |
| signed-out visitors | no privileges at all | `anon` has no grant on the table and no policy. |

Helper functions `handle_new_user`, `set_updated_at` and `is_valid_tag_list` are not callable through the API by anonymous or signed-in users (privileges revoked), except that `is_valid_tag_list` must stay executable by `authenticated` because check constraints run as the writing role.

#### Storage: the `avatars` bucket (built in Phase 3, migration 1)

| Setting | Value |
| --- | --- |
| Public | **Yes, on purpose** (approved design in `TECHNICAL_ARCHITECTURE.md`): a profile picture is meant to be seen by other people, file names contain a random id so addresses cannot be guessed, and the bucket **cannot be listed** by outsiders (the select policy covers only your own folder). |
| Size limit | 2 MB (enforced by Storage) |
| Allowed types | `image/jpeg`, `image/png`, `image/webp`. **SVG and GIF are refused** (SVG can carry scripts). |
| Path | `<user id>/<random uuid>.<ext>` |

Policies on `storage.objects` (all for `authenticated`, all scoped to `bucket_id = 'avatars'` and to the folder named after the user's own id taken from the verified login): `avatars_insert_own_folder`, `avatars_select_own_folder`, `avatars_update_own_folder`, `avatars_delete_own_folder`. No policy applies to `anon`. The picture code also checks the real file type from its first bytes and the 2 MB limit on the server (`src/app/api/v1/profiles/me/avatar/route.ts`).

### 3.2 `friend_requests`

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | uuid | no | **PK** |
| `sender_id` | uuid | no | **FK** → `profiles(id)` on delete cascade |
| `recipient_id` | uuid | no | **FK** → `profiles(id)` on delete cascade |
| `status` | enum | no | `pending`, `accepted`, `declined`, `cancelled`. Default `pending`. |
| `created_at` | timestamptz | no | |
| `responded_at` | timestamptz | yes | Set when status leaves `pending`. |

**Constraints:** `sender_id <> recipient_id`. A partial unique index allows only **one pending request between two people in either direction**: unique on `(least(sender_id, recipient_id), greatest(sender_id, recipient_id)) where status = 'pending'`.
**Indexes:** `(recipient_id, status)` for the inbox, `(sender_id, status)` for sent requests.

**Expected RLS**

| Operation | Policy |
| --- | --- |
| select | You are the sender or the recipient. |
| insert | `sender_id = auth.uid()`, status `pending`, not blocked either way, recipient allows requests (see `user_preferences`). |
| update | The recipient may set `accepted` or `declined`; the sender may set `cancelled`; nothing else may change. Accepting is done by `accept_friend_request(id)`, which also creates the friendship in the same transaction. |
| delete | None. (Old rows are kept as history or cleaned by a scheduled job.) |

### 3.3 `friendships`

One row per pair, stored in a fixed order so a pair can never appear twice.

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `user_a` | uuid | no | **PK part**. **FK** → `profiles(id)` on delete cascade |
| `user_b` | uuid | no | **PK part**. **FK** → `profiles(id)` on delete cascade |
| `created_at` | timestamptz | no | |

**PK:** `(user_a, user_b)`. **Constraint:** `user_a < user_b`.
**Indexes:** `(user_b)` (the PK already covers lookups by `user_a`).

**Expected RLS**

| Operation | Policy |
| --- | --- |
| select | You are `user_a` or `user_b`. |
| insert | None from clients; created by `accept_friend_request`. |
| update | None. |
| delete | Either person may delete (unfriend). |

### 3.4 `rooms`

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | uuid | no | **PK** |
| `host_id` | uuid | no | **FK** → `profiles(id)` on delete cascade (a room cannot outlive its host in version 1) |
| `name` | text | no | Check: 1 to 60 characters |
| `description` | text | yes | Check: at most 280 characters |
| `visibility` | enum | no | `public` or `private`. Default `private`. |
| `max_members` | integer | no | Default 25. Check: between 2 and 100. Capacity limit also protects media cost. |
| `members_can_share_screen` | boolean | no | Default false. Feeds `RoomMediaPolicy`. |
| `members_can_control_playback` | boolean | no | Default false (only host and co-hosts control playback). |
| `ended_at` | timestamptz | yes | Set when the host closes the room. |
| `created_at`, `updated_at` | timestamptz | no | |

**Indexes:** `(host_id)`; partial index on `(created_at desc) where visibility = 'public' and ended_at is null` for the public room list.

**Expected RLS**

| Operation | Policy |
| --- | --- |
| select | Public, not-ended rooms: any signed-in user. Private rooms: members only. A person with an invite link sees only a minimal preview through the invitation function, never the row. |
| insert | `host_id = auth.uid()`. |
| update | Host only. |
| delete | Host only (normally the room is ended with `ended_at` instead). |

### 3.5 `room_members`

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `room_id` | uuid | no | **PK part**. **FK** → `rooms(id)` on delete cascade |
| `user_id` | uuid | no | **PK part**. **FK** → `profiles(id)` on delete cascade |
| `role` | enum | no | `host`, `co_host`, `member`. Matches `RoomRole` in code. |
| `status` | enum | no | `active` or `banned`. Leaving deletes the row; a ban keeps it so the person cannot rejoin. |
| `voice_muted` | boolean | no | Default false. Set by the host; becomes `canSpeak: false`. |
| `screen_share_blocked` | boolean | no | Default false. Becomes `canShareScreen: false`. |
| `joined_at` | timestamptz | no | |

**PK:** `(room_id, user_id)`.
**Constraints:** exactly one host per room: unique index on `(room_id) where role = 'host'`.
**Indexes:** `(user_id)` for "my rooms".

**Expected RLS**

| Operation | Policy |
| --- | --- |
| select | Members of the same room (`is_room_member(room_id)`). The public room list shows a member **count** from a function, not the rows. |
| insert | None from clients; done by `join_room` / `redeem_invitation`, which check visibility, invitation, capacity and bans. |
| update | Host: any member except themselves. Co-host: members only (not the host, not other co-hosts). Changes to `role` by the host only. |
| delete | You may delete your own row (leave). Host and co-hosts may remove members they are allowed to manage. |

### 3.6 `room_invitations`

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | uuid | no | **PK** |
| `room_id` | uuid | no | **FK** → `rooms(id)` on delete cascade |
| `inviter_id` | uuid | no | **FK** → `profiles(id)` on delete cascade |
| `invitee_id` | uuid | yes | **FK** → `profiles(id)`. Set for a direct invite to a friend; null for a shareable link. |
| `token_hash` | text | no | **Unique.** SHA-256 of a 128-bit random token. **The token itself is never stored.** |
| `max_uses` | integer | yes | Null = unlimited until expiry. |
| `use_count` | integer | no | Default 0. |
| `expires_at` | timestamptz | no | Default 7 days after creation. |
| `revoked_at` | timestamptz | yes | |
| `created_at` | timestamptz | no | |

**Indexes:** unique `(token_hash)`; `(room_id)`; `(invitee_id) where invitee_id is not null`.

**Expected RLS**

| Operation | Policy |
| --- | --- |
| select | Host and co-hosts of the room; the inviter; the direct invitee. |
| insert | Host or co-host of the room (`inviter_id = auth.uid()`). |
| update | Revoke only (`revoked_at`): host, co-hosts or the inviter. |
| delete | Host. |
| redeem | Only through `redeem_invitation(token)`: hashes the token, checks expiry, revocation, `use_count < max_uses`, capacity and bans, increments `use_count` and adds the member in one transaction. |

### 3.7 `messages`

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | uuid | no | **PK** |
| `room_id` | uuid | no | **FK** → `rooms(id)` on delete cascade |
| `sender_id` | uuid | yes | **FK** → `profiles(id)` on delete **set null** (shown as "deleted user") |
| `kind` | enum | no | `text` or `system` (joins, leaves, track changes) |
| `body` | text | yes | Check: at most 2000 characters. Null allowed when the message is only attachments. |
| `reply_to_id` | uuid | yes | **FK** → `messages(id)` on delete set null |
| `created_at` | timestamptz | no | |
| `edited_at` | timestamptz | yes | |
| `deleted_at` | timestamptz | yes | Soft delete. The body is cleared at the same time. |

**Constraint:** a non-system message needs a body or at least one attachment (enforced in the sending function).
**Indexes:** `(room_id, created_at desc, id desc)` for paging with a cursor.

**Expected RLS**

| Operation | Policy |
| --- | --- |
| select | Active members of the room. |
| insert | `sender_id = auth.uid()` and active member of the room and not banned. |
| update | Sender only, `body` only, within an edit window (proposed: 15 minutes). Soft delete: the sender, or a host or co-host of that room. |
| delete | None (soft delete only). |

### 3.8 `message_attachments`

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | uuid | no | **PK** |
| `message_id` | uuid | yes | **FK** → `messages(id)` on delete cascade. Null while the upload is pending. |
| `uploader_id` | uuid | no | **FK** → `profiles(id)` on delete cascade |
| `kind` | enum | no | `image`, `gif`, `file`. (A meme is an image.) |
| `storage_bucket` | text | yes | `attachments` |
| `storage_path` | text | yes | `<uploader uuid>/<random uuid>.<ext>` |
| `external_provider`, `external_id` | text | yes | For GIFs chosen from a third-party GIF service: only the id is stored, not a copy. Decision pending (Phase 7). |
| `file_name` | text | no | Display name, sanitised. Never used as a storage path. |
| `mime_type` | text | no | From an allow-list. |
| `size_bytes` | bigint | no | Check: between 1 and the limit in `SECURITY_PLAN.md`. |
| `width`, `height` | integer | yes | Images only. |
| `status` | enum | no | `pending`, `ready`. Becomes `ready` after the server verifies the stored object. |
| `created_at` | timestamptz | no | |

**Constraint:** either (`storage_bucket` and `storage_path`) or (`external_provider` and `external_id`) is set.
**Indexes:** `(message_id)`; `(uploader_id, created_at)`; partial `(created_at) where status = 'pending'` for cleaning up abandoned uploads.

**Expected RLS**

| Operation | Policy |
| --- | --- |
| select | `status = 'ready'` and the message's room has you as an active member; the uploader can see their own pending rows. |
| insert | `uploader_id = auth.uid()`; the linked message (if any) is yours. |
| update | None from clients (status changes in the completion function). |
| delete | Cascades from the message; the uploader may delete their own pending row. |

Storage policies mirror this: you may write only under your own uuid folder, and read an attachment only if you are a member of its room.

### 3.9 `playlists`

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | uuid | no | **PK** |
| `owner_id` | uuid | no | **FK** → `profiles(id)` on delete cascade |
| `room_id` | uuid | yes | **FK** → `rooms(id)` on delete cascade. Set for a room's shared playlist. |
| `name` | text | no | Check: 1 to 60 characters |
| `description` | text | yes | Check: at most 280 characters |
| `visibility` | enum | no | `private` (owner only) or `room` (members of `room_id`) |
| `is_collaborative` | boolean | no | Default false. If true, room members may add and reorder tracks. |
| `created_at`, `updated_at` | timestamptz | no | |

**Indexes:** `(owner_id)`; `(room_id) where room_id is not null`.

**Expected RLS:** select: owner, or members of `room_id` when `visibility = 'room'`. insert: `owner_id = auth.uid()`. update: owner; collaborators may only change tracks, not the playlist row. delete: owner.

### 3.10 `playlist_tracks`

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | uuid | no | **PK** |
| `playlist_id` | uuid | no | **FK** → `playlists(id)` on delete cascade |
| `added_by` | uuid | yes | **FK** → `profiles(id)` on delete set null |
| `provider_id` | text | no | Which music provider (`TrackRef.providerId`) |
| `provider_track_id` | text | no | The provider's id for the track (`TrackRef.providerTrackId`) |
| `position` | double precision | no | Order in the playlist. A fractional value lets a track be inserted between two others without rewriting the rest. |
| `metadata_snapshot` | jsonb | yes | Optional title, artist and duration so the list can display without calling the provider. **Only filled in if the provider's terms allow storing metadata.** To verify in Phase 10. |
| `created_at` | timestamptz | no | |

**Indexes:** `(playlist_id, position)`.
**Expected RLS:** follows the parent playlist: readers of the playlist can read; the owner (and collaborators when `is_collaborative`) can insert, update and delete.

### 3.11 `playback_state`

One row per room: the shared state described in `TECHNICAL_ARCHITECTURE.md` section 8.5. It maps to `SyncedPlaybackState` in `src/lib/music/sync.ts`.

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `room_id` | uuid | no | **PK**. **FK** → `rooms(id)` on delete cascade |
| `revision` | bigint | no | Starts at 0, +1 per change. Used for optimistic concurrency. |
| `provider_id`, `provider_track_id` | text | yes | The loaded track. Null = nothing loaded. |
| `status` | enum | no | `playing` or `paused` |
| `position_ms` | integer | no | Check: ≥ 0. Position as of `anchor_server_time`. |
| `anchor_server_time` | timestamptz | no | The server clock when `position_ms` was true. |
| `updated_by` | uuid | yes | **FK** → `profiles(id)` on delete set null |
| `updated_at` | timestamptz | no | |

**Writes:** the server reads the row, computes the next state with `applyPlaybackCommand()`, and updates `where room_id = ? and revision = <expected>`. If no row is updated, someone else changed it first and the command is retried or rejected.

**Expected RLS**

| Operation | Policy |
| --- | --- |
| select | Active members of the room. |
| insert | None from clients; created with the room. |
| update | Host and co-hosts; members only when `rooms.members_can_control_playback` is true. |
| delete | None (cascade only). |

The table is added to the Realtime publication so members receive changes live (RLS applies to what they receive).

### 3.12 `notifications`

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | uuid | no | **PK** |
| `user_id` | uuid | no | **FK** → `profiles(id)` on delete cascade. The recipient. |
| `type` | enum | no | `friend_request`, `friend_accepted`, `room_invite`, `mention`, `playlist_track_added` (list may grow) |
| `actor_id` | uuid | yes | **FK** → `profiles(id)` on delete set null. Who caused it. |
| `room_id` | uuid | yes | **FK** → `rooms(id)` on delete cascade |
| `data` | jsonb | no | Small, validated payload per type. Never secrets. Default `{}`. |
| `read_at` | timestamptz | yes | |
| `created_at` | timestamptz | no | |

**Indexes:** `(user_id, created_at desc)`; partial `(user_id) where read_at is null` for the unread badge.

**Expected RLS**

| Operation | Policy |
| --- | --- |
| select | Own rows. |
| insert | None from clients; created by SQL functions and server code, after checking the recipient's preferences. |
| update | Own rows, `read_at` only (through `mark_notifications_read`). |
| delete | Own rows. |

### 3.13 `user_preferences`

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `user_id` | uuid | no | **PK**. **FK** → `profiles(id)` on delete cascade |
| `theme` | enum | no | `dark`, `light`, `system`. Default `system`. |
| `allow_friend_requests` | enum | no | `everyone`, `friends_of_friends`, `nobody`. Default `everyone`. |
| `allow_room_invites_from` | enum | no | `friends`, `everyone`, `nobody`. Default `friends`. |
| `show_online_status` | boolean | no | Default true. |
| `notify_friend_requests` | boolean | no | Default true |
| `notify_room_invites` | boolean | no | Default true |
| `notify_mentions` | boolean | no | Default true |
| `notify_email` | boolean | no | Default false. Email sending is not planned for version 1. |
| `voice_input_mode` | enum | no | `voice_activity` or `push_to_talk`. Default `voice_activity`. |
| `autoplay_on_join` | boolean | no | Default true |
| `updated_at` | timestamptz | no | |

Audio device choices are **not** stored here: device ids differ per browser, so they stay in the browser.
**Created by:** the same trigger that creates the profile.
**Expected RLS:** select, update: own row only. insert and delete: none from clients (created and removed with the profile).

## 4. Additional tables likely needed (not in the original list)

Mentioned so the design is not surprised later. Each needs its own design in the phase that introduces it.

| Table | Why | Phase |
| --- | --- | --- |
| `message_reactions` (`message_id`, `user_id`, `emoji`, PK on all three) | "React to messages" | 7 |
| `blocks` (`blocker_id`, `blocked_id`) | Abuse prevention; used by `is_blocked_between()` | 5 |
| `reports` (`reporter_id`, target type and id, reason, status) | Abuse prevention | 7 or 12 |
| `audit_events` (actor, action, target, time) | Moderation and security trail | 12 |

## 5. Realtime publication (expected)

Tables published to Supabase Realtime: `messages`, `message_reactions`, `room_members`, `playback_state`, `notifications`. Because Realtime applies RLS to what each subscriber receives, a user only receives rows they could also `select`.

## 6. Migration plan

**Done in Phase 3:** migration 1, `20261212190000_profiles_and_avatars.sql` (profiles, profile trigger, `updated_at` trigger, tag-list helper, RLS, privileges, `avatars` bucket and policies). Tested in `tests/db/profiles-migration.test.ts` against an embedded Postgres with a small stand-in for Supabase's `auth` and `storage` parts (37 tests: trigger, constraints, RLS for signed-in and signed-out roles, storage folder rules). This is a local simulation, **not** a test of a live Supabase project. The migration has since been applied to the live project and one account was tested (see the note at the top).

**Done with the music sources work:** migration 2, `20261213150000_rooms_queue_playback.sql`: `rooms` (name, category, privacy, a music source fixed at creation; YouTube rooms must be private), `room_members` (host, co-host, member; 50-person cap; one host per room), `room_invites` (32-character code, managers only), `room_queue_items` (source id format per provider; a queue row's provider must equal the room's source; titles only for YouTube; 100-item cap), `room_playback_state` (only SONORA Music and YouTube rooms; revision must rise by exactly 1; the time anchor must be within 10 s of the database clock; the author must be the caller), helper functions (`is_room_member`, `is_room_manager`, `join_room`, `join_room_by_code`, `list_room_members`, `list_open_rooms`), a broadcast trigger per table and a `realtime.messages` policy so only room members receive a room's live messages. Tested in `tests/db/rooms-migration.test.ts` (54 tests, local simulation with a stand-in for Realtime; **not yet run on the live project**). No Spotify token table exists on purpose.

**Done with music discovery Phase B (liked songs and recently played):** migration 3, `20261213190000_liked_and_recent_tracks.sql`:
- `user_liked_tracks` (`id`, `user_id` to `auth.users` with cascade delete, `provider` `sonora|spotify|youtube`, `provider_track_id`, `created_at`). The id must have its provider's exact shape (Spotify 22 letters/digits, YouTube 11 characters, SONORA a UUID), so no free text can be stored. One like per member per song (unique). At most 5,000 per member (trigger `limit_liked_tracks`, error `too_many_liked_tracks`). Index on `(user_id, created_at desc, id desc)`. Members may select, insert and delete only their own rows; there is no update grant and no policy for anyone else.
- `user_recently_played` (`user_id`, `provider`, `provider_track_id`, `played_at`; primary key on those three). Members can only select and delete their own rows. Plays are added only through `record_recent_play(provider, track_id)` (security definer, `search_path = ''`), which refuses nobody-signed-in, updates the time of a track that is already listed, ignores a repeat within 10 seconds and keeps the newest 50.
- **Deliberately not stored:** title, artist, album, cover, length, provider URL. Spotify's terms forbid keeping copies of its content and YouTube requires API data to be refreshed or deleted within 30 days, so the id is kept and the details are read live (the same rule as `room_queue_items`). This is a conscious departure from the brief's list of fields to keep, accepted with the "ids only" decision. The provider URL is rebuilt from the id.
- Tested in `tests/db/library-migration.test.ts` (29 tests, local simulation). **Not yet run on the live project.**


**Done with music discovery Phase C (playlists):** migration 4, `20261213210000_playlists.sql` (needs migration 3):
- `playlists` (`id`, `owner_id` to `auth.users` with cascade delete, `name` 1 to 60 trimmed characters without control characters, `description` null or 1 to 280, `visibility` `private|unlisted|public` default private, `created_at`, `updated_at` kept by the existing `set_updated_at()` trigger). At most 100 per member (trigger `limit_playlists` with an advisory lock; error `too_many_playlists`). Members select their own and public rows, insert/update/delete their own; only name, description and visibility are updatable.
- `playlist_tracks` (`id`, `playlist_id` cascade, `provider` `spotify|youtube`, `provider_track_id` in the provider's exact shape, `position` integer from 1, `added_at`; unique per playlist+song and unique per playlist+position, the latter deferrable so a reorder can shift rows in one statement). **Read-only for members**: songs change only through the functions `add_playlist_tracks` (1 to 50, duplicates skipped, appended, 1,000 cap), `move_playlist_track`, `remove_playlist_track`, `add_liked_to_playlist`, `create_playlist_from_liked`, `duplicate_playlist`; reads for non-owners go through `get_playlist` and `list_playlist_tracks`.
- **Departures from section 3.9 and 3.10 above, on purpose:** `visibility` is `private|unlisted|public` instead of `private|room` (room-scoped and collaborative playlists belong to Phase F; there is no `room_id` or `is_collaborative` yet); `position` is a whole number, renumbered by the move function, instead of a fractional value (simpler to reason about and test, and playlists are capped at 1,000 songs); no title/artist/album/cover/length is stored (provider terms, same as migration 3).
- Tested in `tests/db/playlists-migration.test.ts` (57 tests, local simulation). **Not yet run on the live project.**

**Done with music discovery Phase E (saved albums and followed artists):** migration 5, `20261213230000_saved_albums_followed_artists.sql` (needs only migration 1):
- `user_saved_albums` (`id`, `user_id` to `auth.users` with cascade delete, `provider` `spotify`, `provider_album_id` 22 letters/digits, `created_at`) and `user_followed_artists` (same, with `provider_artist_id`). One row per member per item (unique). At most 2,000 per member (triggers `limit_saved_albums` / `limit_followed_artists`, errors `too_many_saved_albums` / `too_many_followed_artists`). Index on `(user_id, created_at desc, id desc)`. Members may select, insert and delete only their own rows; there is no update grant and no policy for anyone else. The provider check allows only `spotify` today (YouTube has no albums or artists, SONORA Music has no catalogue yet); widening it is a later migration.
- **Deliberately not stored:** name, artist, cover, release date, song list, provider URL (same reason as liked songs).
- The planned `music_artists` and `music_albums` (a future SONORA catalogue) are **not** built.
- Tested in `tests/db/catalog-migration.test.ts` (36 tests, local simulation). **Not yet run on the live project.**

**Music discovery Phase F (listening-room integration) needs no migration.** It adds songs to the existing `room_queue_items` table with the existing rules; see [MUSIC_DISCOVERY.md](MUSIC_DISCOVERY.md) section 12 (including why songs are added one at a time: the queue is ordered by `created_at`, which a member cannot set).

**Still to do** (later phases, one migration per concern): friends, messages, notifications, preferences and the rest of the tables in section 3 (personal playlists are done; room and collaborative playlists are not).

General rules for every migration:

1. One migration file per concern, named `YYYYMMDDHHMMSS_description.sql`, in `supabase/migrations/`.
2. Order: extensions and enums → tables → indexes → helper functions → triggers → RLS enable and policies → Realtime publication → storage buckets and policies.
3. Every table enables RLS **in the same migration that creates it**, so there is never a window without protection.
4. `supabase/seed.sql` holds **fake local development data only**, never real or personal data.
5. Database tests run against a local database (an embedded Postgres is used while Docker and the Supabase CLI are not installed here). Required tests: a second user cannot read or change another user's rows in every table; a non-member cannot read a private room, its messages or its playback state; the policies for each role in the `SECURITY_PLAN.md` permission matrix.

## 7. Open questions

- Are profiles discoverable by everyone, or only by exact username? (affects the `profiles` select policy)
- Should a room survive its host leaving (transfer host)? Version 1 assumes no.
- Retention: how long are messages and attachments kept after a room ends?
- Can the metadata of provider tracks be stored (`metadata_snapshot`)? Depends on the provider's terms.
- Are GIFs copied into Storage or only referenced? Depends on the GIF service's terms.


## Phase 5 additions (migrations 6 and 7, built 2026-12-14)

This supersedes the "expected" entities 3.2, 3.3 and 3.6 above for the parts below. Full reasoning in [PHASE5_ROOMS_INVITATIONS.md](PHASE5_ROOMS_INVITATIONS.md).

**Migration 6, `friendships`:** `id uuid`, `requester_id`, `addressee_id` (both reference `profiles` on delete cascade), `status` (`pending` or `accepted`), `created_at`, `responded_at`. One row per pair in either direction (unique on the ordered pair). Readable by the two people only; no direct writes (functions `send_friend_request`, `respond_friend_request`, `remove_friendship`, `list_friendships`). A declined or cancelled request deletes the row.

**Migration 7, `rooms` gains:** `description` (at most 280), `cover_path` (`<room id>/<uuid>.jpg|png|webp` in the public `room-covers` bucket), `max_members` (2 to 50), `invite_policy` (`host_only`, `managers`, `members`), `links_enabled`, `mods_can_remove`, `status` (`open`, `closed`), `closed_at`. Only `music_source` is immutable; the host changes only through `transfer_room_ownership`.

**Migration 7, new tables:** `room_events` (activity list, newest 200 kept per room, written only by the database), `room_invitations` (room, inviter, invitee, status `pending`, `accepted`, `declined`, `revoked`, `expired`; expiry 7 days; one pending per person per room; 50 pending per room), `room_invite_links` (room, creator, **SHA-256 hash only**, `max_uses` 1 to 100, `use_count`, `expires_at` within 30 days, `revoked_at`; no grants to app roles at all, only functions can touch it; 20 active per room).

**Functions:** `set_member_role`, `transfer_room_ownership`, `close_room`, `retire_room_code`, `invite_to_room`, `respond_to_invitation`, `revoke_invitation`, `list_my_invitations`, `list_room_invitations`, `create_invite_link`, `revoke_invite_link`, `list_room_invite_links`, `join_room_by_link`, `peek_invite_link`, `discover_rooms`, `list_room_events`, replaced `join_room`, `join_room_by_code`, `list_open_rooms`. All `security definer` with `search_path = ''`, narrow grants, short error codes.

**Realtime:** private Broadcast channels `room:<id>` (members) and `user:<id>` (that person only), Presence allowed for room members only.


## Phase 6 additions (migration 8, built 2026-12-14, **run on the live project by the owner on 2026-12-14**; columns and functions confirmed present)

File: `supabase/migrations/20261214180000_listening_engine.sql`. Safe to run twice. Full reasoning in [PHASE6_LISTENING_ENGINE.md](PHASE6_LISTENING_ENGINE.md). It had to run **before** publishing the matching app version (the new app reads `sort_key` and `repeat_mode`).

**`room_queue_items.sort_key bigint not null default 0`:** the play order. Backfilled from the old order (time added, then id) in steps of 1024 on first run. A BEFORE INSERT trigger (`assign_queue_sort_key`) always sets it to the room's highest key + 1024, ignoring any value sent. Browsers have no insert or update permission on this column. The app reads the queue by `sort_key`, then `created_at`, then `id`. Index `room_queue_items_order_idx (room_id, sort_key, created_at, id)`.

**`room_playback_state.repeat_mode text not null default 'off'`** with a check (`off`, `all`, `one`). Managers may update it through the existing revision-checked update (column grant added); the revision rules are unchanged.

**New kind in `room_events`:** `track_started` (constraint `room_events_kind_valid` re-created). The trigger `log_track_started` on `room_playback_state` writes it, with the new provider id as `detail`, only when `queue_item_id` changes to a song (not for pause, seek, repeat or unload).

**Functions (all `security definer`, `search_path` empty):**

- `move_room_queue_item(room, item, after_item default null)`: host and moderators of an open room; takes a per-room advisory lock; null `after_item` means first. Errors: `not_signed_in`, `not_allowed`, `room_closed`, `item_not_found`.
- `shuffle_room_queue(room)`: same rights and lock; keeps songs up to and including the loaded one in place and shuffles the rest; does nothing (and sends nothing) with fewer than two songs after the loaded one.
- `apply_queue_order(uuid[])` and `notify_queue_changed(room)`: internal; not callable by the browser roles.

**Realtime:** `notify_queue_changed` sends one message (`event queue_changed`, topic `room:<id>`, private) with `realtime.send`, only when an order really changed. Errors there never undo the change.


## Phase 7 additions (migration 9, built 2026-12-14, **not yet run on the live project**)

File: `supabase/migrations/20261214200000_voice_chat.sql`. Safe to run twice; it only adds. Full reasoning in [PHASE7_VOICE_CHAT.md](PHASE7_VOICE_CHAT.md). The app does not depend on it except for the voice panel, which says "not available yet" until it has run.

**`voice_sessions`** (one row per person per room, primary key `(room_id, user_id)`): `session_id` (one per browser tab; a second tab replaces the first), `muted`, `listen_only`, `joined_at`, `last_seen_at`, and a private per-person signal budget (`signal_window_start`, `signal_count`). Row level security: members of the room may read `room_id, user_id, session_id, muted, listen_only, joined_at` (the budget and `last_seen_at` are not readable). Browsers have no insert, update or delete permission; everything goes through the functions.

**Functions** (all `security definer`, empty `search_path`, signed-in only, none callable by `anon`):

- `join_voice(room, session, muted, listen_only)`: members of an open room; 8 at most; a second tab takes over; stale sessions are removed first.
- `leave_voice(room, session)`, `voice_heartbeat(room, session)` (returns false when the session was replaced, removed or never existed), `update_voice_state(...)`, `list_voice_participants(room)` (members only).
- `send_voice_signal(room, to_user, kind, data)`: `kind` is `offer`, `answer`, `candidates` (an array of at most 25) or `hangup`; both people must be in voice in the same open room; at most 16 KB; at most 600 a minute per person. The sender and both session ids are added by the database and sent with `realtime.send`.
- Internal, not callable by browsers: `notify_voice_changed`, `voice_prune` (drops sessions with no heartbeat for 45 s), the two triggers below, and the topic helpers.

**Triggers:** deleting a `room_members` row (leaving, removal) removes that person's voice session; a room becoming `closed` removes all of its sessions. Each announces the change.

**Live channels (private):** `voice:<room id>` (members receive "the list changed") and `voice-signal:<room id>:<user id>` (only that user, and only while a member). There is no insert policy for broadcast messages, so a browser cannot send on either.


## Phase 8 additions (migration 10, built 2026-12-14, **not yet run on the live project**)

File: `supabase/migrations/20261214210000_screen_share.sql`. Safe to run twice; it only adds. Full reasoning in [PHASE8_SCREEN_SHARING.md](PHASE8_SCREEN_SHARING.md). The app does not depend on it except for the Screen card, which says "not available yet" until it has run.

**`screen_shares`** (at most one row per room, primary key `room_id`): `user_id` (the presenter), `session_id` (the browser tab that started it), `surface` (`monitor`, `window`, `browser` or `unknown`; only a label), `started_at`, `last_seen_at`. Row level security: members of the room may read `room_id, user_id, session_id, surface, started_at` (when it was last refreshed stays private). Browsers have no insert, update or delete permission.

**`screen_signal_budget`** (`room_id, user_id`, `window_start`, `used`): each person's signal count. No grants and no policies: only the functions touch it.

**Functions** (all `security definer`, empty `search_path`, signed-in only, none callable by `anon`):

- `start_screen_share(room, session, surface)`: members of an open room; refused with `someone_is_presenting` while another person's share is fresh; the same person's other tab takes over.
- `stop_screen_share(room, session)`, `screen_share_heartbeat(room, session)` (false when the share was replaced, ended or dropped), `get_screen_share(room)` (drops a share with no heartbeat for 20 s first), `end_screen_share(room)` (host or moderator only).
- `send_screen_signal(room, to_user, kind, data)`: `kind` is `watch`, `unwatch`, `offer`, `answer`, `candidates` (an array of at most 25) or `hangup`; both people must be members of an open room and exactly one of them the current presenter; the presenter may send `offer`, `candidates`, `hangup`, a viewer only `watch`, `unwatch`, `answer`, `candidates`, `hangup`, and only to the presenter; at most 16 KB; at most 600 a minute per person per room. The sender and the share's session are added by the database and sent with `realtime.send`.
- Internal, not callable by browsers: `notify_screen_changed`, `screen_prune`, the two triggers below, and the topic helpers.

**Triggers:** deleting a `room_members` row (leaving, removal) removes that person's share and signal budget; a room becoming `closed` removes its share. Each announces the change.

**Live channels (private):** `screen:<room id>` (members receive "who is presenting changed") and `screen-signal:<room id>:<user id>` (only that user, and only while a member). There is no insert policy for broadcast messages, so a browser cannot send on either.

## Phase 9 additions (migration 11, built 2026-12-14, **run on the live project by the owner on 2026-12-14**; tables, functions, bucket and policies confirmed present)

File: `supabase/migrations/20261214230000_messaging.sql`. Safe to run twice; it only adds. Full reasoning in [PHASE9_MESSAGING.md](PHASE9_MESSAGING.md). Before it ran, every chat part said "not available yet" and the rest of the app was unaffected.

**The older plan in sections 3.7, 3.8 and 3.12 above (`messages`, `message_attachments`, `notifications`) is replaced by the tables below.** The shapes differ (one table for room and private messages, files that are checked before use, rolled-up notifications).

**All 11 tables have Row Level Security on, no policy and no table rights for browsers.** Everything is read and written through functions.

| Table | What it holds |
| --- | --- |
| `conversations` | One private conversation per pair of friends: `user_a < user_b` (unique pair), `last_message_at` (null until the first message, so the other person does not see an empty conversation). |
| `conversation_participants` | `(conversation_id, user_id)`: `last_read_seq`, `last_read_at`, `viewing_until` (looking at it now: no notification), `muted`. |
| `chat_room_state` | `(room_id, user_id)`: the same read and mute state for a room's chat. Deleted when the person leaves the room. |
| `messages` | `id`, `seq` (one increasing number: stable order and paging cursor), exactly one of `room_id` / `conversation_id`, `sender_id`, `body` (plain text, at most 4,000 characters), `reply_to`, `created_at`, `edited_at`, `deleted_at` (a deleted message stays as a marker with no text), `pinned_at`, `pinned_by` (rooms only). |
| `message_reactions` | `(message_id, user_id, emoji)` is the primary key: one reaction per person and emoji; emoji limited to 👍 ❤️ 😂 🎉 😮 😢 🔥 👀 by a check. |
| `message_mentions` | `(message_id, user_id)`: people @-mentioned who can read the message, never the sender. |
| `message_attachments` | A file: `storage_path` (unique), `file_name`, `mime_type`, `size_bytes` (1 byte to 50 MB), `uploader_id`, room or conversation, `status` `pending` then `ready` (with `verified_at`), `message_id` once sent. |
| `notifications` | `kind` (`direct_message`, `room_message`, `mention`, `reaction`), `group_key` (a partial unique index allows one UNREAD row per person and group, so many messages roll into one line with a `count`), `actor_id`, where it points, a short `preview`, `read_at`. |
| `notification_preferences` | One row per person: four on/off switches. No row means all on. |
| `user_presence` | `last_seen_at` for the online dot. Only friends can see it, through a function. |
| `chat_budget` | `(user_id, bucket)`: the per-person rate-limit counters. |

**Functions** (all `security definer`, empty `search_path`, signed-in only, none callable by `anon`): `get_or_create_conversation`, `touch_presence`, `send_room_message`, `send_direct_message`, `edit_message`, `delete_message` (returns the storage paths of its files), `toggle_reaction`, `pin_message`, `list_room_messages`, `list_pinned_messages`, `list_direct_messages`, `get_conversation`, `list_conversations`, `get_message`, `search_messages`, `list_shared_files`, `mark_room_read`, `mark_conversation_read`, `set_room_chat_muted`, `set_conversation_muted`, `get_chat_summary`, `list_notifications`, `mark_notifications_read`, `get/set_notification_preferences`, and for files `prepare_attachment`, `get_pending_attachment`, `complete_attachment`, `discard_attachment`, `take_stale_attachments`, `get_attachment_access`. Internal helpers (rate limits, cleaning the text, building a message, announcing) cannot be called by browsers.

**Storage:** a private bucket `chat-media` (50 MB, 16 allowed types) with insert, select and delete policies tied to the database's approvals; see the migration and the report. Paths: `room/<room id>/<uploader id>/<uuid>.<ext>` and `dm/<conversation id>/<uploader id>/<uuid>.<ext>`.

**Triggers:** removing a `room_members` row deletes that person's `chat_room_state` and the room's notifications for them.

**Live channels (private):** `chat:room:<room id>` (members), `chat:conv:<conversation id>` (the two people), `inbox:<user id>` (that person only). Messages, edits, deletes, pins, reactions and read receipts are sent by the database functions with `realtime.send`; a browser can only send presence ("is typing") on a chat channel it may join.

## Phase 9 addition: stickers and GIFs (migration 12, built 2026-12-14, **run on the live project by the owner on 2026-12-14**; columns and functions confirmed present)

File: `supabase/migrations/20261214240000_stickers_gifs.sql`. Run once, after migration 11; safe to run twice; **never run migration 11 again afterwards** (it would recreate the old four-value send functions). Full reasoning in [PHASE9_MESSAGING.md](PHASE9_MESSAGING.md) section 11. No new tables.

- **New columns on `messages`:** `kind` (`text` default, `sticker`, `gif`), `sticker_id`, `gif_id`, `gif_width`, `gif_height`, `gif_title`. Checks: a sticker needs a `sticker_id` on the list and an empty body; a GIF needs a `gif_id` matching `^[A-Za-z0-9]{5,40}$`, a width and height from 1 to 2,000, a title of 100 characters or less, and an empty body; text messages carry none of these. Deleted messages are exempt (their content is removed).
- **New helpers** (not callable by browsers): `chat_sticker_allowed(text)` (the 20 names, kept in step with `src/lib/messaging/stickers.ts` by a test), `chat_message_preview(kind, body, has_files)` ("Sent a sticker", "Sent a GIF"), `chat_media_fields(kind, sticker, gif)` (validates and cleans; raises `invalid_media`).
- **Replaced functions:** `chat_message_view` (adds `kind`, `sticker`, `gif`; hidden once deleted), `chat_conversation_row` (last-message preview knows the kinds), `send_room_message` and `send_direct_message` (new optional `p_kind`, `p_sticker_id`, `p_gif`; the old four-argument versions are dropped), `edit_message` (refuses non-text with `not_editable`), `delete_message` (also clears the sticker and GIF columns).

## Phase 10A additions (migration 13, built 2026-12-14, **run on the live project by the owner on 2026-12-14**; tables, columns, functions, bucket and policies confirmed present)

File: `supabase/migrations/20261214250000_social_foundations.sql`. Safe to run twice; run it after migrations 1 to 12. Full reasoning in [PHASE10A_SOCIAL_FOUNDATIONS.md](PHASE10A_SOCIAL_FOUNDATIONS.md).

- **New tables (RLS on, no policy, no browser rights):** `user_privacy` (`profile_visibility` everyone/friends/private, `artists_visibility` and `history_visibility` everyone/friends/nobody; no row = private defaults), `user_blocks` (`blocker_id`, `blocked_id`; not self; indexed from both sides), `user_follows` (`follower_id`, `followee_id`; not self; indexed by followee).
- **New column:** `profiles.cover_path` (own folder only, by a table check); `authenticated` may update it (the row policy limits that to the owner).
- **Storage:** bucket `profile-covers` (public by address, 2 MB, JPEG / PNG / WebP) with insert, select, update and delete policies tied to the person's own folder.
- **Functions** (all `security definer`, empty `search_path`; signed-in only): `get_profile`, `get_my_privacy`, `set_my_privacy`, `follow_user`, `unfollow_user`, `list_my_follows`, `block_user`, `unblock_user`, `list_blocks`. **Helpers** (browsers cannot call them): `is_blocked_between`, `effective_privacy`, `friend_ids`, `rule_allows`.
- **Replaced:** `send_friend_request(text)` (same name and arguments; a blocked pair is answered with `user_not_found`).

## Phase 10B additions (migration 14, built 2026-12-15, **run on the live project by the owner on 2026-12-15**; tables, column and functions confirmed present)

File: `supabase/migrations/20261214260000_listening_record.sql`. Safe to run twice; run it after migrations 1 to 13. Full reasoning and the counting rules in [PHASE10B_LISTENING_RECORD.md](PHASE10B_LISTENING_RECORD.md).

- **New column:** `user_privacy.time_zone` (null = UTC; shape check plus a function that asks the database whether it knows the zone).
- **New tables (RLS on, no policy, no browser rights):** `listening_sessions` (page id, room kept as null if deleted, source youtube/spotify, `last_beat_at`, `last_ok`, credited / shared / night seconds, `qualified_at`), `listening_days` (`user_id`, `day`, `source` primary key; seconds, shared, night, qualifying sessions), `listening_tracks` (`user_id`, `day`, `provider`, `track_id`; id format checked), `listening_companions` (`user_id`, `day`, `other_user_id`; not self). All delete with the account.
- **Functions** (all `security definer`, empty `search_path`; signed-in only): `listening_heartbeat`, `get_listening_summary`, `get_listening_top_tracks`, `clear_my_listening_history`, `get_my_time_zone`, `set_my_time_zone`. **Helper** (browsers cannot call it): `valid_time_zone`.

## Phase 11B additions (migration 20, built 2026-12-15, **run on the live project 2026-12-15 and read back from the dashboard**)

File: `supabase/migrations/20261214320000_query_performance.sql`. Safe to run twice; run it after migrations 1 to 19. Full reasoning and the measurements in [PHASE11B_DATABASE_PERFORMANCE.md](PHASE11B_DATABASE_PERFORMANCE.md).

- **New indexes:** `messages_pinned_by_idx` (`pinned_by`, only where set), `notifications_actor_idx` (`actor_id`, only where set), `activity_events_actor_all_idx` (`actor_id, created_at desc`). **Dropped:** `activity_events_actor_idx` (the old "not hidden" partial one; the new full index serves the feed and the delete check).
- **Replaced functions** (same names, signatures, answers and grants): `get_chat_summary` (unread counts stop at 100 per room and per conversation), `search_messages`, `discover_rooms`, `discover_people`.
- **No new table, column, trigger, policy or storage change.**

## Phase 11A additions (migration 19, built 2026-12-15, **run on the live project 2026-12-15 and read back from the dashboard**)

File: `supabase/migrations/20261214310000_security_hardening.sql`. Safe to run twice; run it after migrations 1 to 18. Full reasoning in [PHASE11A_SECURITY.md](PHASE11A_SECURITY.md). **Do not re-run an older migration alone afterwards** (it would restore policies that call the closed helpers); if you do, run migration 19 again.

- **New schema `private`** (not exposed by the web API; `anon` has no rights): copies of ten helper functions (`is_room_member`, `is_room_manager`, `room_role`, `is_conversation_participant`, `can_invite_to_room`, `is_room_host_text`, `can_read_chat_object`, `can_remove_chat_object`, `can_upload_chat_object`, `chat_object_in_scope`), each `security definer` with an empty search path, executable by `authenticated` and `service_role`.
- **31 policies rewritten in place** (in `public`, `storage` and `realtime`) to call the private copies; nothing else about them changed.
- **The ten public helpers**: execute right removed from `public`, `anon` and `authenticated` (database functions still call them with their owner's rights).
- **New function** `api_take(text)` (signed in only; `security definer`, empty search path): per-person limit for six fixed names, counted in `chat_budget` under `api_` names.
- **No new table, column, trigger, index or storage change.**

## Phase 10F additions (migration 18, built 2026-12-15, **run on the live project 2026-12-15 and read back from the dashboard**)

File: `supabase/migrations/20261214300000_notifications.sql`. Safe to run twice; run it after migrations 1 to 17. Full reasoning and the rules in [PHASE10F_NOTIFICATIONS.md](PHASE10F_NOTIFICATIONS.md).

- **New columns on `notifications`:** `event_id` (a feed item; removed with it), `subject_room_id` (the room a suggestion is about; removed with it), `code` (a short word: shape-checked). The allowed `kind` values grow from four to ten (`follow`, `achievement`, `feed_reaction`, `room_report`, `room_join`, `recommendation`). Two small indexes.
- **New columns on `notification_preferences`:** `follows`, `achievements`, `community` (default true), `recommendations` (default **false**), `recommend_checked_at`.
- **Functions replaced** (same names): `get_notification_preferences` (eight switches), `set_notification_preferences` (the four-argument version is dropped; the new one has eight optional arguments, so old calls resolve to it), `list_notifications` (four more fields), `touch_presence` (same, plus the hourly suggestion look inside its own safety net).
- **New internal functions** (browsers cannot call them): `notification_allowed`, `notify_user`, `recommend_room_if_due`, five makers `notify_after_follow` / `achievement` / `feed_reaction` / `report` / `join`, three clean-ups `notify_after_event_hidden` / `room_change` / `block`.
- **New triggers (8):** `notify_on_follow` (`user_follows`), `notify_on_achievement` (`user_achievements`), `notify_on_feed_reaction` (`activity_reactions`), `notify_on_report` (`room_reports`), `notify_on_join` (`room_events`, joined only), `notify_on_event_hidden` (`activity_events`), `notify_on_room_change` (`rooms`: closed or made private), `notify_on_block` (`user_blocks`).
- **No new table, no new policy, no storage or environment change.**

## Phase 10E additions (migration 17, built 2026-12-15, **run on the live project 2026-12-15 and read back from the dashboard**)

File: `supabase/migrations/20261214290000_discovery.sql`. Safe to run twice; run it after migrations 1 to 16. Full reasoning and the rules in [PHASE10E_DISCOVERY.md](PHASE10E_DISCOVERY.md).

- **New column:** `rooms.tags` (text array, default empty, at most five items, each 2 to 24 characters, lower-case, no markup or control characters, no repeats; the host may insert and update it).
- **New table (RLS on, no policy, no browser rights):** `room_reports` (`id`, `room_id` (cascade), `reporter_id` (cascade), `reason` spam / inappropriate / harassment / hate / illegal / other, `details` up to 500 characters, `status` open / reviewed / dismissed (only the owner changes it), `created_at`; one open report per person and room).
- **Functions** (signed in only): `discover_rooms` (replaced: seven arguments, more columns), `list_room_tags`, `get_room_community`, `report_room`, `list_room_reports`, `discover_people`. **Internal** (browsers cannot call them): `room_moderators_json`, `room_listening_now`, `room_joined_24h`, `room_friends_here_json`; and `is_valid_room_tags` (executable by signed-in people because a CHECK runs as the writer).
- **Indexes:** a gin index on public open rooms' tags, recent joins, listening sessions by room and last beat, reports by room.
- **Replaced** (same name): `discover_rooms`. The old five-argument version is dropped, so old calls resolve to the new one.

## Phase 10D additions (migration 16, built 2026-12-15, **run on the live project 2026-12-15 and read back from the dashboard**)

File: `supabase/migrations/20261214280000_social_feed.sql`. Safe to run twice; run it after migrations 1 to 15. Full reasoning and the rules in [PHASE10D_SOCIAL_FEED.md](PHASE10D_SOCIAL_FEED.md).

- **New tables (RLS on, no policy, no browser rights):** `activity_events` (`id`; `actor_id`; `kind` room_opened / room_joined / room_listened / achievement / followed; `room_id` (cascade), `target_id`, `code` as the kind needs; unique `dedupe_key`; `created_at`; `hidden_at`), `activity_reactions` (`event_id`, `user_id`, `emoji` primary key; the eight chat emoji only). Everything deletes with the account or the room.
- **New column:** `user_privacy.activity_visibility` (everyone / friends / nobody, default friends).
- **Functions** (signed-in only): `get_feed`, `get_listening_now`, `toggle_activity_reaction`, `hide_my_activity`. **Internal** (browsers cannot call them): `activity_can_see_person`, `activity_event_visible`, `activity_reactions_json`, `activity_record`, five `activity_after_*` trigger functions, `achv_after_activity_reaction`, `feed_id_from_topic` (the channel-name reader; allowed to `authenticated` only because the live-channel policy needs it).
- **Triggers:** `rooms` (insert; and the switch from private to public), `room_events` (joined), `listening_sessions` (qualified), `user_achievements` (insert), `user_follows` (insert), `activity_reactions` (insert, for Community Star).
- **Replaced** (same names): `effective_privacy` (5 columns; dropped and recreated), `get_my_privacy`, `set_my_privacy` (new optional fifth argument; the 4-argument version is dropped, so old calls resolve to the new one), `achievement_progress` (Community Star also counts reactions on your feed items). The Community Star wording changed.
- **Live channel:** private `feed:<user id>`; one policy (`feed_owner_receives`): only that person may receive.

## Phase 10C additions (migration 15, built 2026-12-15, **run on the live project 2026-12-15 and read back from the dashboard**)

File: `supabase/migrations/20261214270000_achievements.sql`. Safe to run twice; run it after migrations 1 to 14. Full reasoning and the rules in [PHASE10C_ACHIEVEMENTS.md](PHASE10C_ACHIEVEMENTS.md).

- **New tables (RLS on, no policy, no browser rights):** `achievement_definitions` (`code` key, name, description, category listening/social/rooms/voice/community, rarity common/uncommon/rare/epic, `rule`, `target`, `unit`, `sort_order`, `active`; the eight starting rows are seeded and refreshed on re-run), `user_achievements` (`user_id`, `code` primary key, `unlocked_at`, `seen_at`), `voice_credit` (`user_id`, `session_id` primary key; room kept as null if deleted, `last_beat_at`, `last_with_others`, `shared_seconds`, `qualified_at`). All delete with the account.
- **New column:** `user_privacy.achievements_visibility` (everyone / friends / nobody, default friends).
- **Functions** (signed-in only): `get_my_achievements`, `get_unseen_achievements`, `mark_achievements_seen`. **Internal** (browsers cannot call them): `achievement_progress`, `evaluate_achievements`, `credit_voice`, six `achv_after_*` trigger functions.
- **Triggers:** `friendships` (accepted), `room_events` (joined), `rooms` (insert), `message_reactions` (insert), `listening_sessions` (qualify / 20 night minutes / 2 shared minutes crossed), `voice_credit` (qualified).
- **Replaced** (same names): `effective_privacy` (4 columns; dropped and recreated), `get_my_privacy`, `set_my_privacy` (new optional fourth argument; the 3-argument version is dropped, so old calls resolve to the new one), `get_profile` (adds badges), `voice_heartbeat` (adds voice credit, same answer).
