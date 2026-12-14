# SONORA Phase 9: messaging, direct messages and media sharing

**Status:** **Approved by you on 2026-12-14**, including the emoji, stickers and GIFs addition (section 11). Published: the main build as `114d809`, the addition as `17bf0c4`. **Migrations 11 and 12 were run on the live project by you and read back from the dashboard.** **What the live database shows (read only, 2026-12-14):** 2 messages, both from your account in your room "yo. yo" (the text "YO" and an emoji-only message); 2 notifications of kind `room_message` for two other members of that room; 1 read position (yours). **No private conversations, no files, no reactions.** So a real send, the chat channel, the read position and the notifications for other members are confirmed live, and the emoji picker was used for real. **Not confirmed live: a second account sending or receiving, private messages, file uploads against real Storage, reactions, replies, edits, pins, stickers and GIFs. I have not marked those as passed (sections 5 to 8 stay exact about what was tested).**

Room chat inside listening rooms, private one-to-one messages between friends, file and picture sharing, reactions, replies, pins, mentions, notifications and search. All of it real: real accounts, real database rows, real files in private storage.

---

## 1. What the audit found

- **Nothing for messaging exists yet.** There are no message, conversation or notification tables. The bell in the top bar and its "2 unread" are demo content (`src/lib/mock-data/notifications.ts`); the Notifications switches in Settings are saved on the device only and do nothing.
- **Reusable as it is:**
  - `friendships` and `are_friends()` (only friends can start a private conversation);
  - `rooms`, `room_members` (roles `host`, `co_host` shown as "Moderator", `member`), `is_room_member()`, `room_role()`, `room_is_open()`;
  - `profiles` (name, username, avatar path) and the avatar URL helper;
  - the private-channel pattern: the database sends with `realtime.send` / `broadcast_changes`, a policy lets only the right people receive, and browsers cannot send (Phases 6 to 8);
  - the browser's live connection (`openLiveConnection`: the session lives in HttpOnly cookies, so a short-lived token is fetched and held in memory; it works for RPC calls, Realtime and Storage);
  - the upload pattern of the avatar route: same-site check, signed-in check, the file's real type read from its first bytes, a bucket with its own size and type limits, and storage policies keyed on the object's path;
  - the result helpers (`ok`, `fail`), the in-memory rate limiter, the design components (glass cards, badges, buttons, avatars, drawer, confirm dialog, toasts), and the room page's layout.
- **The Supabase secret ("service role") key is not used anywhere in the app, and stays that way.** Every action below runs as the signed-in member, so the database's and Storage's own rules are the guard.
- **Vercel functions accept at most about 4.5 MB per request.** A video cannot pass through one of SONORA's routes, so large files go **straight from the browser to Storage** with a short-lived upload ticket that the server only hands out after checking everything it can.
- **Storage is already set up for avatars and room covers** (public-ish buckets with policies by path). Chat files need a **private** bucket.

## 2. Architecture

### 2.1 One table of messages for rooms and for private conversations

`messages` holds both kinds (a row belongs to exactly one room **or** one conversation, enforced by a check). Reactions, attachments, mentions, search and pins therefore exist once. Only the rules for who may see a message differ: members of the room, or the two people in the conversation.

| Table | What it is |
| --- | --- |
| `conversations` | One private conversation between two friends. A unique pair key makes "start a conversation" return the existing one. |
| `conversation_participants` | The two people, when each last read, and whether each muted it. |
| `messages` | Body, sender, optional reply, edited and deleted marks, pinned mark (rooms), and a time. |
| `message_reactions` | One row per person, message and emoji (a person cannot react twice with the same emoji). |
| `message_attachments` | A file: where it is stored, its name, type, size, and whether it was checked. Pending until a message links it. |
| `message_mentions` | Who a message @-mentioned (only people in that room). |
| `chat_room_state` | A person's read position and mute switch for one room. |
| `notifications` | A person's real notifications (direct message, room messages, mention, reaction). |
| `notification_preferences` | What a person wants to hear about. |
| `user_presence` | When a person was last seen (for "online" in private conversations). |
| `chat_budget` | Per-person counters for the rate limits. |

### 2.2 Everything that changes data goes through a database function

As in Phases 7 and 8. A browser cannot insert, update or delete a message, reaction or notification directly: `send_room_message`, `send_direct_message`, `edit_message`, `delete_message`, `toggle_reaction`, `pin_message`, `mark_read`, `prepare_attachment`, `complete_attachment` and the rest read the sender from `auth.uid()` themselves. **A sender id typed by a browser is never read.** Each function checks membership or participation, friendship (for private conversations), length, content rules and the rate limit.

Reading also goes through functions (`list_room_messages`, `list_direct_messages`, `list_conversations`, `search_messages`, ...), which return the whole picture of a message (reactions, attachments, mentions, sender name) in one call and take a cursor, so pages are small and no one can read a conversation by changing an id.

### 2.3 Live delivery

- **Chat channels, only while open:** `chat:room:<id>` and `chat:conv:<id>`. The database announces new, edited, deleted and pinned messages and reactions on them (`realtime.send`); a room member (or conversation participant) may receive and nobody can send. Presence on the same channel carries "is typing".
- **One inbox channel per signed-in person:** `inbox:<user id>`, announcing "a new private message arrived" and "a notification arrived". This is the only chat subscription that is always on, and it carries no message text beyond a short preview the person is allowed to see.
- **No global subscription to every conversation.** A conversation or room channel is joined when its panel opens and left when it closes. Missed announcements are harmless: the panel re-reads when it regains focus or reconnects.

### 2.4 Typing indicators are decoration

Typing uses Realtime Presence on the chat channel (browsers may send presence there, nothing else). It is shown and then forgotten, and it never carries message content, so a forged one can only show a wrong "is typing" for a few seconds. Message content only ever arrives from the database.

### 2.5 Files

1. The browser picks a file. SONORA's route `prepare` checks: signed in, member or participant, the type is on the **allowlist**, the extension matches the type, the size is within the limit, and the rate limit. The database creates a pending attachment row and returns a path; the route returns a short-lived **upload ticket** for that exact path.
2. The browser sends the file **directly to Storage** (progress and cancel work) into a **private** bucket. The bucket itself refuses over-size files and types not on the list.
3. The browser tells the route `complete`. The route reads the file's **first bytes** back and checks they really are what was declared (JPEG, PNG, GIF, WebP, MP4, WebM, MP3, M4A, WAV, OGG, PDF, plain text, CSV, Office documents); a mismatch deletes the file. The database function `complete_attachment` then checks, from Storage's **own record** of the object, that the size and type are what was declared and within limits, and marks it ready.
4. Only a ready attachment can be linked to a message, and only by its uploader.
5. To show a file, the browser asks the route `url`; the database says whether this person may see this file (room member, or participant), and the route returns a **signed link that lasts five minutes**. Pictures, video and audio play from it; documents download.
6. Deleting a message removes its attachment rows and its files. A moderator can delete another member's room message and its files too.

**Dangerous files are not on the list at all** (no programs, scripts, web pages, SVG, archives, macros). A hand-made client that skips the route can still only store allowed types within the size limit, and cannot attach a file that was not completed.

**Limits and configuration:** at most 25 MB a file by default (the environment variable `CHAT_MAX_UPLOAD_MB` can lower or raise it up to the bucket's hard ceiling of 50 MB), at most 4 files per message.

### 2.6 Notifications

- **What notifies:** a private message; room messages (rolled into one line per room, with a count, so a busy room never floods); an @mention; a reaction to your message.
- **What does not:** your own actions; a room you muted (but an @mention of you still gets through, as in most chat apps); anything you switched off in your preferences; and, in the browser, messages in the thread you are looking at (they are marked read at once and no note is shown).
- **Preferences are stored on your account** (not on the device) and are changed in Settings.
- **No browser push notifications.** That needs a permission prompt and a service worker, which this phase does not build.

### 2.7 Search

`search_messages` looks at room messages and private messages **the caller may read**, and at shared **file names**, with a cursor and a page size. `list_conversations` takes a search word to find people. Search uses plain case-insensitive matching of escaped text; fine for the size SONORA is now, and the doc says plainly that a text-search index would be the next step at much larger volumes.

### 2.8 Presence in private conversations

"Online" means "seen in the last two minutes". The app tells the database it is open every 45 seconds while a tab is visible (`touch_presence`); a person's friends can see that time, nobody else can. It is not instant (up to about a minute late) and it is honest about that.

## 3. Decisions

1. **One `messages` table**, not separate room and direct tables (the brief allows it, and it avoids duplicating reactions, attachments and search).
2. **Reactions use a short list of emoji** (👍 ❤️ 😂 🎉 😮 😢 🔥 👀), enforced by the database. Any single emoji could be allowed later.
3. **Plain text only.** Messages are stored and shown as text, never as HTML. Web links become links (opened safely); @username becomes a highlighted name.
4. **Edits and deletes:** you can edit and delete your own messages. A room host or Moderator can delete (and pin) others' room messages. A deleted message leaves a small "Message deleted" note so replies still make sense.
5. **Read state:** private messages show Sent and Read (read means the other person opened the conversation after it). Room messages show an unread count and a "new messages" line, not a per-message tick.
6. **Mute keeps @mentions.** A muted room stays quiet except when someone @mentions you.
7. **Friends only for private conversations**, and sending stops (reading continues) if the friendship ends.
8. **Optimistic sending:** a message appears at once, marked "Sending"; if it fails it turns into a clear "Not sent. Retry or remove" line, never silently vanishes.
9. **The secret key is not used.** Everything runs as the member.
10. **Messaging needs migration 11** and the new storage bucket in it. Until it is run, only the chat parts say "not available yet".

## 4. What was built

### Files created
**Database and tests of it**
- `supabase/migrations/20261214230000_messaging.sql` (migration 11, about 2,500 lines, you run it)
- `tests/db/messaging-migration.test.ts` (110 tests)

**Shared rules (no React, fully tested), `src/lib/messaging/`**
`limits.ts`, `reactions.ts`, `files.ts` (the file allowlist, name cleaning, first-bytes check), `text.ts` (safe message pieces, @mention typing, message links), `thread-state.ts` (list order, optimistic reactions, read markers, grouping), `errors.ts`, `types.ts` (checks everything that comes back from the database), `notifications.ts` (wording and where each notification leads), `route-support.ts` (server only: the guard every chat route uses)

**Server routes, `src/app/api/v1/chat/`**
`attachments/route.ts` (approve an upload, hand out the upload ticket), `attachments/[attachmentId]/route.ts` (check a finished upload, signed link to open a file, cancel), `messages/[messageId]/route.ts` (delete a message and its files)

**The chat engine, `src/features/messaging/engine/`**
`hub.ts` (one shared live connection), `thread-controller.ts` (one chat: paging, optimistic send with rollback, edit, delete, react, pin, read state, typing, uploads), `inbox-controller.ts` (badges, conversation list, notifications, preferences, "I am online"), `supabase-thread-backend.ts`, `supabase-inbox-backend.ts`, `http-upload.ts` (upload with progress and cancel), `rpc.ts`, `types.ts`

**Screens, `src/features/messaging/` and pages**
`chat-provider.tsx`, `use-thread.ts`, `file-links.ts`; components: `chat-panel`, `message-list`, `message-bubble`, `composer`, `reaction-picker`, `attachment-view`, `message-text`, `chat-search`, `shared-files`, `room-chat-card`, `conversation-list`, `conversation-thread`, `messages-view`, `new-message-modal`, `message-friend-button`, `unread-badge`, `chat-notification-settings`; pages `/messages` and `/messages/[conversationId]`; `src/features/settings/tabs.ts`

**Tests (unit)** 12 new files, 204 tests (see section 5)

### Files modified
`src/components/layout/notifications-menu.tsx` (the bell is now real; the demo notifications are gone from it), `app-topbar.tsx`, `app-sidebar.tsx`, `mobile-tab-bar.tsx`, `src/config/nav.ts` (Messages added), `src/app/(app)/layout.tsx` (the chat provider), `src/features/live-rooms/components/live-room-view.tsx` and the room page (the Chat card, opening a message link), `src/features/friends/components/friends-view.tsx` (a Message button on each friend), `src/features/settings/` and the settings page (chat notification choices saved in your account; a link can open the Notifications tab), `src/app/globals.css` (a highlight for a linked message), `src/lib/auth/routes.ts` (`/messages` is signed-in only), `src/config/env.schema.ts` and `env.server.ts` and `.env.example` (`CHAT_MAX_UPLOAD_MB`), `tests/db/harness.ts` and `supabase-stub.sql` (the new migration; storage objects carry a `metadata` column like the real ones), `tests/unit/env.test.ts`, `tests/unit/route-protection.test.ts` (the chat guard, no HTML, no secret key).

Nothing else about rooms, music, voice or screen sharing was changed. The old "demo notifications" list is still used by nothing but its own data file and test; the dashboard and profile keep their (demo, labelled) activity lists.

### Database changes (migration 11, run on the live project 2026-12-14)
- **11 tables:** `conversations`, `conversation_participants`, `chat_room_state`, `messages` (room messages and private messages in one table), `message_reactions`, `message_mentions`, `message_attachments`, `notifications`, `notification_preferences`, `user_presence`, `chat_budget`. Foreign keys everywhere, unique and check constraints (one place per message, 4,000 characters, only allowed emoji, one reaction per person and emoji, a pair of friends has one conversation, a file is at most 50 MB), and indexes for the lists, paging, notifications and search.
- **About 30 functions people can call** (everything that changes or reads chat) and about 20 internal helpers. All are `security definer` with an empty search path and read `auth.uid()` themselves.
- **Triggers:** leaving a room clears your chat place and that room's notifications.
- **Realtime rules:** five policies on `realtime.messages` (members of a room, the two people of a conversation, the owner of an inbox may receive; they may send presence ("typing") on a chat channel they may join, and nothing else).
- **Safe to re-run:** `create ... if not exists`, `drop policy if exists`, idempotent bucket insert. The tests apply it twice.

### Storage bucket changes
One new bucket, **`chat-media`: private** (not public), 50 MB per file, 16 allowed types (JPEG, PNG, WebP, GIF, MP4, WebM, MP3, M4A, WAV, OGG, PDF, plain text, CSV, DOCX, XLSX, PPTX). Three policies on `storage.objects`: **upload** only to a path the database approved for you in the last hour (a "pending" row for exactly that path), **read** only for people in the room or conversation and only for files that are in a message (you can also read your own file before sending it), **delete** only for the uploader or a room's host or Moderator. No update policy, so a checked file can never be replaced. Avatars and room covers are untouched.

### RLS and security changes
- All 11 tables have Row Level Security on **and no policy and no table rights for browsers**: nobody can read or write them directly. Everything goes through the functions.
- Every function checks who is asking (member of the room, person in the conversation, friend), reads the sender from the login (never from the request), cleans and limits the text, and spends from a per-person budget: messages 30 a minute, edits 30, reactions 60, pins 30, read marks 120, searches 30, file approvals 20 per 10 minutes (and at most 8 waiting), file links 300 a minute, settings 60, new conversations 30 per 10 minutes.
- **The secret ("service role") key is not used by chat anywhere** (a test enforces this).
- Messages are plain text, never HTML (a test enforces this for all chat files); links are http or https only, opened with `rel="noopener noreferrer nofollow"`.

### Environment variables
One new one, optional: **`CHAT_MAX_UPLOAD_MB`** (1 to 50, default 25). It is a size limit, not a secret. Set it in Vercel only if you want something other than 25 MB. The storage bucket's own ceiling is 50 MB whatever you set.

## 5. Tests and results

- **Whole project: type-check clean, lint clean (no warnings), 2,031 tests passing in 81 files (330 new), production build succeeds.** Before Phase 9 it was 1,701.
- **Database tests (110, real Postgres in memory, the real migration):** nobody can touch the tables or functions they should not; room messages need membership and an open room; private messages need friendship and stay between two people (every other person, and every guessed id, is refused for reading, sending, searching, muting, marking read, opening files); the sender is always the real sender; edit and delete rules (author, host or Moderator); reactions (allowed list, never twice); pins (Moderators, at most 10); unread counts and read positions (clamped, never backwards); notifications (rolled up, muted, switched off, a mention still reaches a muted room, a chat you are looking at is quiet); search (permissions, wildcards taken literally, paging); the file rules (every allowed type, every refused one, size ceiling, rate limits, pending cap, who can upload to which path, who can read, who can remove, abandoned uploads handed back for cleanup); who may receive and who may send on each live channel; cleanup when a room, person or conversation goes.
- **Mutation checks:** I broke the migration in about 65 deliberate ways (remove a permission check, allow SVG, ignore the file size, let anyone pin...). All but 5 were caught at once. Two of those 5 were real gaps in my tests (fixed, then caught). The other 3 change nothing in practice because another check already covers them (for example the "own folder" check in the upload rule is also implied by the approval row).
- **Route tests (26):** the order of checks (set up, same site, signed in, input, database), a refusal from the database becomes plain words, a file that is not what its name says is thrown away (a program called "photo.png"), links last five minutes, deleting a message removes its files with the person's own login. 17 deliberate breaks, all caught.
- **Engine and rules tests (about 175):** optimistic sending and its rollback, ordering, paging, live events, typing, reading, uploads with progress and cancel, the inbox, the shared connection, the Supabase backends, file and text rules. 55 deliberate breaks of the engine: 54 caught at once; a test was added for the last (an older search answering after a newer one) and it is caught too.
- **Real browser, the real screens, an in-page fake server** (a temporary demo page, now deleted): sending (with "Sending…"), failing and Retry/Remove, replying, editing, deleting with the confirm box, reactions, pins, typing, a live message while scrolled up ("1 new message"), @mention suggestions, links and HTML shown as plain text, file upload with progress and cancel and a refused type, search and shared files, loading older messages, offline and reconnect, a closed room, mute, the Messages page (conversation list, "Read" ticks, online dot), the bell with unread numbers and "Mark all as read", the phone layout and the light theme. Real problems found this way and fixed: a failed message's Retry buttons sat below the visible area; message actions cluttered every message on a phone (they now show on tap); the Messages page ran under the fixed music player; conversations could tie in order (database); one error code matched inside a longer one.
- **Real dev server, your real Supabase project (migration 11 not run):** the chat screens must say "not available yet" and nothing else may break. They did, after two real bugs were found and fixed: the room's Chat card said "Couldn't reach SONORA" (it joined its live channel before checking that the database had chat; it now checks first and says "Chat is not available yet"), and `/settings` crashed (a helper I had added lived in a browser-only file but was called from the server). Pages checked: Messages, a real room, Settings (Notifications tab), Friends. The browser console shows 404s for the missing chat functions until migration 11 runs; that is expected.

### 5a. After you ran migration 11 (read back from your live project, read only)
- **Dashboard:** all 11 new tables exist with the expected column counts and Row Level Security on, no policies and "cannot be accessed via the Data API" (browsers cannot touch them). All 30 chat functions and the room-leave trigger function are present, "Definer" where they should be. The **chat-media** bucket is there, **private** (no "Public" badge, unlike avatars and room covers), 50 MB, 16 allowed types, **3 policies**. **5 new chat policies** on the live channels (3 receive, 2 presence-send).
- **Your real app on your real project (localhost, signed in as you):** the Messages page loads the conversation list ("No messages yet"). The room's Chat card loads for real ("Start the conversation") and the composer shows, which means the live private channel opened and "typing" presence joined. The database answered 200 to `get_chat_summary`, `list_pinned_messages`, `list_room_messages`, `list_conversations` and 204 to `touch_presence`, and a `user_presence` row now exists for you. The 404s in the console are gone.
- **A real bug, found by you on localhost:** in your room "yo. yo" the Chat card said "Something went wrong. Try again in a moment." Cause (read from the browser console): Supabase hands back the SAME live channel when asked for a name it already has, even one that is still shutting down, and a joined channel refuses new listeners ("cannot add `presence` callbacks ... after `subscribe()`"). When a chat was closed and opened again at once (React does this in development; Next.js does it when a page is hidden and shown), the second one hit the first. The same thing explains the one-off "Your conversations could not be loaded" right after the migration. Fixed: a chat now waits for any earlier channel of the same name to be gone before opening, and a chat closed while it is still opening leaves nothing behind (4 new tests with a stand-in that behaves like the real library; they fail without the fix). The earlier checks missed it because my stand-in did not behave like the real library. **Checked again in your real room "yo. yo"**: the chat opens, and it still opens after moving to Friends, Rooms, Messages and back. As a second line of defence the inbox also **retries by itself** (after 2, 6 and 20 seconds) if its first connection fails. Tested.
- **Not done on purpose:** I sent no test message, uploaded no file and changed nothing in your data beyond the page loads above. Those need the two-person run.

## 6. The checks from your brief

| Group | What it covers | How it was checked | Needs two accounts |
| --- | --- | --- | --- |
| Room chat (1 to 8) | send and receive, names, pictures, times, history, typing, reply, edit, delete, reactions, read state, scroll, older messages | database tests, engine tests, real browser with a fake server | **Yes** (a second person sending live) |
| Direct messages (9 to 14) | friends only, list, start from a friend, history, unread, read ticks, online dot, previews, search | same | **Yes** |
| Media (15 to 21) | picture, video, audio, PDF and document upload, previews, size and type refusal, progress, cancel, signed links, delete cleans up | rules and routes tested with fakes; upload with progress and cancel in a real browser against a fake server | **Yes, and real Storage** (never run against Supabase Storage) |
| Notifications (22 to 25) | DM, room, mention, reaction notifications, unread numbers, preferences, mute, mark read | database tests, real browser bell | **Yes** (a second person causing them) |
| Regression (26 to 31) | sign-in, friends, rooms, synced music, voice, screen sharing | all existing automated tests still pass (2,025); the room page and Friends page load with the new parts in a real browser; **not re-run live with two people** | **Yes** |

I have not marked any of these "passed live". They are "built and tested as described", and the live ones are waiting for the two-person run in section 9.

## 7. Implemented, and what still needs real infrastructure

**Built and tested (software side):** everything in section 4.

**Needs a real two-account test (migration 11 is now run and read back) before it can be called working:** live delivery over Supabase Realtime (private channels and "typing" presence), the real friendship checks with two real accounts, real notifications arriving in another person's bell, read ticks arriving live.

**Needs a real Storage test:** the direct browser-to-Storage upload with a signed ticket (written to match Supabase's own upload request, with a fallback to Supabase's own call if the progress request cannot be made), the first-bytes check through a range request, signed links, deleting files. One specific thing to confirm: Storage records an uploaded file's size and type in its `metadata` as `size` and `mimetype`; the database check accepts `contentLength` and `contentType` as well.

**Not built, on purpose:** browser push notifications (needs your permission prompt and a service worker, which the brief said not to add without them), end-to-end encryption, link previews, voice messages, a hide-my-online-status switch. (GIF search was left out of the first build and added afterwards: section 11.)

## 8. Known limitations

1. **Files and a second account not run against real Supabase yet** (see sections 5a and 7). The database, bucket, policies, the open chat channel and a real text send are confirmed; the first real uploads, private messages and messages between two accounts may show small differences.
2. **A message could appear twice** if the connection drops at the exact moment a message is sent and the person then presses Retry. There is no per-message "already sent" tag yet.
3. **A removed room member's open chat channel** can keep receiving live messages until it reconnects or its login renews (up to about an hour). They are refused at once for everything else (reading, sending, files), and their notifications and place in the chat are deleted.
4. **Files of a deleted account or room are not removed from Storage** (the database rows go; the bytes need Storage's API). Abandoned uploads are removed the next time that person uploads; a full sweep would need a scheduled job.
5. **Search is plain text matching** (no index). Fine for friends and small rooms; a text-search index is the next step at larger sizes. Reading functions (history, lists) are not rate limited by SONORA.
6. **"Online" in private conversations** is "seen in the last two minutes", visible to friends, with no switch to hide it, and up to about a minute late.
7. **Room history is visible to people who join later** (a choice, like most chat apps); unread counts only count what came after joining.
8. **Signed file links last five minutes.** Anyone who has the address can use it until it expires.
9. **Only 8 reactions**, plain text messages (no bold or lists), at most 4 files and 4,000 characters per message. DOCX, XLSX and PPTX are checked only as "a ZIP", since that is as far as the first bytes go; the allowed type and extension rules do the rest. Older Word, Excel and PowerPoint files (which can carry macros) are not allowed.
10. **Touch targets** in the message toolbar are 32 pixels (the composer's are 40); fine for WCAG's minimum, smaller than the 44 used on the voice dock.
11. **Chat in the room page** is open by default; closing the card also disconnects it, and a number shows what you missed.

## 9. How to test with two people (after the migration is run and the code is published)

You need two accounts that are friends (you and your brother), in one room, on two devices.
1. **Migration 11 is already run** (section 5a). Nothing to do.
2. Publish (you tell me; the live site then has chat).
3. **Room chat:** both open the room. Send messages both ways; they should appear on the other side within a second, with names, pictures and times. Start typing on one device: the other shows "… is typing". Reply to a message, edit your own, delete your own (the other side shows "Message deleted"). React with an emoji on one device; the other updates. The host pins a message; the pin bar shows on both. Scroll up on one device while the other sends: a "new messages" button appears instead of jumping.
4. **Private messages:** on Friends, press Message. Send both ways. The sender's message shows one tick, then two ticks and "Read" once the other opens the conversation. The other's bell and the Messages number should rise while they are elsewhere in the app, and go down when they open it. Check the green online dot.
5. **Files:** send a picture, a short video, an MP3, a PDF and a Word file. Each should show a progress bar, then a preview or a file card on both devices. Try a file ending in .exe, one over the size limit and a picture renamed from a text file: each should be refused with a clear reason. Cancel an upload halfway. Delete a message with a file, then check in Supabase Storage that the file is gone.
6. **Notifications:** with the room muted on one device, send a normal message (no alert) and an @mention (alert). In Settings, Notifications, switch "Reactions" off and react to that person's message (no alert). Mark all as read.
7. **Search:** search a word in the room, in a conversation and on the Messages page; search a file name.
8. **Make sure nothing else broke:** sign in and out, friends, create and join a room, play a YouTube song together, join voice, share a screen.
9. **Read-back from the database** (I will do this from the Supabase logs and tables when you tell me you ran it): the function calls in the Edge Logs, the rows in `messages`, and that no row was written by anyone but the right sender.

## 10. What I need from you
- ~~Say whether Phase 9 is approved, or what to change.~~ Approved by you on 2026-12-14.
- ~~Run migration 11~~ Done by you, and read back (section 5a).
- ~~Tell me when to commit and publish.~~ Done: committed and published as `114d809` (2026-12-14).
- Optional: `CHAT_MAX_UPLOAD_MB` in Vercel if you want a limit other than 25 MB.

I have not started Phase 10.

## 11. Addendum: emoji, stickers and GIFs (built 2026-12-14, after your request; **migration 12 run on the live project by you on 2026-12-14 and read back**; committed and published as `17bf0c4`; approved with Phase 9)

You asked for emoji, stickers and GIFs in the message box. They are in. A smile button next to the paperclip opens one panel with three tabs.

**What each tab does**
- **Emoji:** about 380 emoji in 8 groups (smileys, hands, hearts, nature, food, music and play, places, things), a search box (try "heart eyes"), and a "recent" row remembered on your own device only. Tapping one puts it into the text box where the cursor is; it does not send. The panel stays open so you can add several. Every emoji is a single character with no skin tones and no joined sequences, so it looks the same on every phone. The 8 reactions on messages are unchanged.
- **Stickers:** 20 stickers drawn by SONORA itself (YO!, LOL, LOVE, FIRE, GOOD VIBES, HYPE, GG, THANKS, WOW, NO WAY, OK, BRB, SLEEPY, DANCE, COOL, SORRY, MISS YOU, GOOD SONG, TURN IT UP, REPLAY): a coloured badge, an icon and bold letters, drawn in code, so there are no image files, no licence to worry about and nothing to download. Tapping one sends it at once, large and without a bubble. They are not copies of any other app's stickers.
- **GIFs:** search and a "popular now" list from GIPHY, with a "Powered by GIPHY" link. Tapping one sends it at once. **This tab needs a GIPHY key (below); until then it says "GIFs are not set up on this server yet. Stickers and emoji work."**

**How a sticker or GIF is stored (small on purpose).** A sticker is just its short name (for example `yo`), and the database only accepts the 20 names on its list. A GIF is only its GIPHY id (letters and numbers, 5 to 40), its size and a short title. The app builds the picture address itself from the id (`media.giphy.com`), so nobody can send a message that points at some other website. A sticker or GIF cannot be edited (the Edit button is not shown and the database refuses). Deleting one removes the id as well, and a deleted message shows "Message deleted" as before. Replies, pins, the conversation list ("Sent a sticker", "Sent a GIF"), search results and notifications all describe them in plain words.

**Why GIPHY.** Google's Tenor GIF service shut down its programme on 30 June 2026, and GIPHY is the established replacement with a free key. The key lives only on the server (`GIPHY_API_KEY`), is never sent to the browser, and every search goes through SONORA's own route `GET /api/v1/chat/gifs` (signed in, same-site, 30 searches a minute per person, answers kept 10 minutes so a popular search costs one GIPHY call, family-friendly "PG" rating only). That route returns only an id, a size and a title.

### What changed
- **New migration (12):** `supabase/migrations/20261214240000_stickers_gifs.sql`. It adds six columns to `messages` (`kind`, `sticker_id`, `gif_id`, `gif_width`, `gif_height`, `gif_title`) with checks that a sticker or GIF has exactly the right fields and an empty text, replaces the message view, the conversation list row, `send_room_message`, `send_direct_message`, `edit_message` and `delete_message` with versions that know about the new kinds, and adds two helpers browsers cannot call. A plain text send still works with the old four values, so the site keeps working before and after the migration. **Run it once, after migration 11, and never run migration 11 again afterwards** (it would bring back the old send functions; migration 12 can be run twice safely). Supabase may show the same "Potential issues detected" box because the file replaces functions and alters a table: no new tables are made, so "Run and enable RLS" and "Run without RLS" are both fine.
- **New code:** `src/lib/messaging/{stickers,gifs,emoji-data}.ts`, `src/app/api/v1/chat/gifs/route.ts`, `src/features/messaging/components/{composer-picker,sticker-art}.tsx`; edits to the composer, message bubble, chat panel, thread controller, Supabase backend, message types, errors and the env files (`.env.example`, `env.schema.ts`, `env.server.ts`).
- **If a server has not had migration 12:** a sticker or GIF fails with Retry and the plain message "Stickers and GIFs are not available yet on this server." Text and files are not affected. (The live project now has it; the published website does not have this code yet, so it will not show the picker until you publish.)

### Tests
- `tests/db/stickers-gifs-migration.test.ts` (22 new, real SQL in an in-memory Postgres): sticker and GIF validation, a bad id, bad sizes, table checks, an upgrade from migration 11 with old messages kept, deleted messages hiding their content, empty text still refused, the helpers not callable by browsers, edits refused.
- `tests/unit/messaging-media.test.ts` (18), `tests/unit/chat-gif-route.test.ts` (14), and new cases in the thread-controller and backend tests: the sticker list in the code matches the database list exactly, emoji set rules and search, GIF id and URL rules, how GIPHY's answer is cut down, the route's order of checks, no key or upstream text ever returned, caching per page, rate limit, failure messages, optimistic send and retry, and that the backend sends only the fields it should.
- I deliberately broke the new code in about 45 ways (28 in the migration, 17 in the app code); the tests caught all of them after I added tests for the six that first slipped through.
- Whole project: type check clean, lint clean, production build succeeds with the new route listed. Full test run: **2,094 of 2,095 pass**. The one failure is `tests/db/listening-engine-migration.test.ts`, "puts each new song after the last one" (an older test, which this work did not change): it sorts songs by their saved time and fails about one run in five when two songs are saved in the same millisecond. It is a test flaw, not a problem in the queue itself, and I have not touched it.
- **Checked in a real browser** (localhost, signed in, read only): the smile button opens the panel; an emoji picked from the grid went into the text box ("so good 😀") without sending anything; search found 😍 for "heart eyes"; the Stickers tab shows all 20; the GIFs tab shows the "not set up" message. **I have not sent a sticker or GIF on the live project, and GIFs have not been tried with a real GIPHY key.**

### Limits worth knowing
1. **GIPHY's free key is a "beta" key: 100 searches an hour for the whole site** (not per person). SONORA's 10-minute memory of answers stretches that a long way for a small group. A production key needs an application to GIPHY and "Powered by GIPHY" attribution; the text link is there now, and GIPHY may ask for their logo.
2. **A GIF is loaded by each viewer's browser straight from GIPHY** (that is how it avoids using your upload limits), so GIPHY can see those viewers' IP addresses, as with any GIF in any chat app.
3. Stickers are a typographic pack, not illustrations. If you want a different look, the 20 definitions in `src/lib/messaging/stickers.ts` can be changed, but each new sticker also needs its name added to the database list in a new migration.
4. Emoji are a curated set, not all of Unicode; there are no skin tones and no custom emoji.
5. GIPHY's rating filter is "PG". It is GIPHY's own moderation, which is good but not perfect.

### What I need from you for this addition
- ~~Run migration 12~~ Done by you ("Success. No rows returned"). Read back from the dashboard, read only: `send_room_message` and `send_direct_message` each exist once, with the new `p_kind`, `p_sticker_id` and `p_gif` arguments (the old four-value versions are gone); `chat_sticker_allowed`, `chat_message_preview` and `chat_media_fields` exist; `messages` now has 18 columns including `kind`, `sticker_id`, `gif_id`, `gif_width`, `gif_height`, `gif_title`. The existing room chat still loads against it (history call answered 200, the old "YO" message shows, no error). The table checks themselves were not read back (the dashboard does not list them); the tests cover them.
- **For GIFs only:** make a free key at developers.giphy.com, put it in `.env.local` as `GIPHY_API_KEY=` and, for the live site, in Vercel as the environment variable `GIPHY_API_KEY`. Do not paste the key to me.
- ~~Say when to commit and publish.~~ Done: committed and published as `17bf0c4` (2026-12-14).
