# SONORA Control Room, Stage 02: the Overview (completion report)

Stage 02 turns `/admin/dashboard` into a working command centre. Stage 01's sign-in, roles, routing and design system are
reused; nothing of Stage 01 was rebuilt. **Nothing here is published**: the code is on a local branch and migration 25 has not
been run on the live database.

## 1. What was built

| Part | What it does | Where its numbers come from |
| --- | --- | --- |
| Side menu | the twelve names from the brief, active marker, fold away, mobile drawer, profile and sign-out at the bottom | role table (`roles.ts`): each role sees only its own items |
| Header | "Overview", a greeting by the viewer's own hour and name, today's date in their time zone, search, refresh, bell, profile menu | the browser's clock; the bell lists what needs attention (open reports, a service not operational, numbers that could not be refreshed) |
| Search | ⌘/Ctrl+K or `/`: finds Control Room sections by name or purpose, by keyboard or pointer | the section list. Searching members, rooms and tracks belongs to their own sections (later stages) and the dialog says so |
| Six cards | Total Registered Users, Active Users, Live Listening Rooms, Total Songs Played, Playlists Created, New Users Today | `admin_overview` (below). Each has an icon, a comparison with the period before (only when the platform existed through all of it), a trend line, and a plain "Unavailable" if its number cannot be read |
| Time range | 24 Hours, 7 Days, 30 Days, 90 Days, in one row above everything it scopes | one call per range; the previous result stays on screen, dimmed, while the next loads |
| User Activity | active users and new registrations over time, tooltip, table view, legend that switches series | `admin_overview.series` |
| Listening Activity | sessions and songs over time, listening time, and 24 bars for the busiest hours | `admin_overview.series`, `peak_hours` |
| Platform Distribution | open public / open private / closed rooms and rooms live now; people by how many days they were active in the last 30 | `admin_overview.distribution` |
| Live Listening Rooms | name, owner, participants (members, listening, in a call, sharing), now playing, status, visibility, created; View room; Refresh; pages of six | `admin_live_rooms_detail` |
| Recent Platform Activity | new member, room opened, member joined a room, playlist created, song started, room closed; newest first; older ones on request; new ones appear by themselves | `admin_recent_activity`, kept current by the live channel |
| System Status | Supabase, Database, Authentication, Storage, Realtime, YouTube, Spotify: Operational, Degraded, Disconnected or Not configured | real requests (section 4) |
| Quick Actions | five links (users, rooms, moderation queue with the open count, integrations, system health), only those the role may open | navigation only; nothing destructive |

## 2. Rules the numbers follow (so they can be checked)

- All days and hours are **UTC**. A period includes the day or hour in progress, so "the last 7 days" is six full days and
  today so far, set against the seven full days before.
- **Active** means the person did something SONORA records in that period: listened in a room, sent a message, made a
  playlist or a room, joined a room, or liked a song. Merely opening the app leaves no record, so quiet browsing is not
  counted (see section 5).
- **Songs played** is a member listening to a song on a day (`listening_tracks`): the same song twice on one day by one
  member counts once. It is recorded per day, so there is no hourly figure; for 24 Hours the card shows today so far and
  yesterday and draws no comparison.
- A **listening session** counts once it has at least a second of credited listening.
- The comparison with "the period before" appears only when the platform's first profile is older than the start of that
  earlier period. Otherwise the card says there is no earlier period to compare with yet.
- A number that cannot be read is shown as "Unavailable" with the reason, never as zero.

## 3. Database (migration 25, `20261222100000_admin_overview.sql`)

Adds functions, triggers and one index; **no table is added or changed**. Undo: `supabase/rollbacks/20261222100000_admin_overview.down.sql`.
It needs migration 24. Safe to run twice. **Not run on the live database** (the standing rule: the owner runs migrations).

| Function | Who may call | What it returns |
| --- | --- | --- |
| `admin_overview(range)` | every role | totals, this period against the one before, today, now, a series (hourly or daily), busiest hours, distribution, open reports |
| `admin_live_rooms_detail(limit, offset)` | super admin, admin, moderator, support | live rooms with owner, member count, listening, in call, sharing; a private room's name, owner and music are null |
| `admin_recent_activity(limit, before)` | every role, each seeing only the kinds of its sections | events newest first, paged by time; a private room or playlist is never named |

Tables read (always through those functions, as the signed-in administrator): `profiles`, `rooms`, `room_members`,
`room_events` (`track_started`), `room_playback_state`, `room_reports` (and `user_reports`, `message_reports` once migration 21
is run), `playlists`, `listening_sessions`, `listening_tracks`, `user_presence`, `voice_sessions`,
`screen_shares`, `messages`, `user_liked_tracks`, `admin_roles`. The index `listening_sessions_started_idx` keeps reading a
time window of sessions quick as they grow.

Security: every function starts with `private.admin_require(...)`; the app never uses a service key (a test forbids it);
the live channel `admin:activity` has a receive policy for administrators only and nothing can be sent on it from a browser.

## 4. Live updates and system checks

**Realtime.** Triggers on `profiles`, `rooms`, `playlists`, `room_members` and `room_events` send a small private message
(only the kind of thing that happened) on `admin:activity` through `realtime.send`. An open Overview reads the feed and the rooms
again at once (the big numbers at most every 20 seconds), shares one channel however many parts listen, and leaves it when the
page is left. Without the channel it asks every 30 seconds; with it, every 90 seconds as a safety net, and again when the tab is
shown after a while. A missed message only delays an update. The host of a new room "joining" it, and any room event other
than a song starting, are not sent as activity.

**System status** (`overview/health.ts`, remembered for 20 seconds per server so a busy Refresh button cannot hammer anything):

| Service | What is actually asked | "Operational" means |
| --- | --- | --- |
| Database | one read of a table browsers may not read | it answered "permission denied" (42501), which only the database says, in under 2 s |
| Authentication | the auth service's own health route | it answered 200 in under 2 s |
| Storage | a file that does not exist in the profile-picture bucket | "no such file": the service is up **and** the bucket exists |
| Supabase | the three above together | all three operational (some: degraded; none: disconnected) |
| Realtime | the page's own channel | this page has joined it (reported by the browser; it cannot be checked from a server) |
| YouTube | one real request with the key, no cache | the key was accepted and the test video came back |
| Spotify | an unsigned question to Spotify's API | "401 unauthorised": Spotify is up and the app is set up. Members' own sign-ins are not tested |

No key or address is ever in an answer.

## 5. Missing database dependencies (documented, nothing invented)

1. **No history of how many rooms were live at once**, so the Live Listening Rooms card has no true trend. Its trend and
   comparison are of rooms *opened*, and it says so. A snapshot table would be needed.
2. **No record of opening the app or signing in**, only of actions, so "active" undercounts people who only browse
   (`user_presence` keeps one latest time per person). A last-seen history would fix it.
3. **No per-play record**: songs are recorded once per member per day, so there are no hourly song counts and a repeat on the
   same day is invisible.
4. **No "now playing" for Spotify rooms**: each member plays on their own, so SONORA does not know. YouTube rooms do know, but
   they are always private and so hidden. The column says "Not shared" or "Hidden (private room)".
5. **No administrator notifications table**: the bell is worked out from the numbers on screen, so it only knows what the
   Overview knows. The Notifications section is a later stage.
6. Reports about people and messages arrive with migration 21 (not run); until then only room reports are counted, and the
   card says which kinds it counted.

## 6. Tests and results

| Check | Result |
| --- | --- |
| `npm run typecheck` | 0 errors |
| `npm run lint` | 0 errors |
| `npm test` (unit + embedded-Postgres database tests) | 3,444 passed, 149 files (new: migration 25 against the real schema, 17 tests; parsing, comparison, formatting, access and safety rules, 27; the HTML of every Overview part, 21) |
| `npm run build` (real settings) | succeeded; the stand-in's address is not in it |
| `npm run e2e` (Chromium, desktop + phone) | 238 passed, 2 skipped |
| `npm run e2e:cross` (Firefox, WebKit, WebKit phone) | 349 passed, 11 skipped |
| Figures against hand-written SQL | 18 figures for each of 7, 30 and 90 days, on a seeded copy: all match |
| In a real browser, against a local stand-in of Supabase (fake people, the real migrations) | signed out is turned away (307); a normal member stays at the sign-in page with the explanation; each role sees only its menu, its feed kinds and its panels; 24h/7d/30d/90d; tooltips, table view, legend switch, keyboard on the charts; search, bell, profile menu, fold the menu; refresh; a failing database keeps the last numbers and says so; a new member appears in the feed within seconds through the real trigger and a live socket; the socket is closed when the page is left and never doubled; desktop, tablet and phone with no sideways overflow |

## 7. What was not tested, and known issues

- **Nothing was tested against the live Supabase project**, because migration 25 is not there yet. The service checks were
  asked of the live project one by one, read-only (database 42501, auth 200, storage "no such file"), and they answer as the code
  expects; the dashboard itself ran against the stand-in.
- The real Realtime service was not used (the stand-in speaks the same protocol, and the database tests use a stub for
  `realtime.send`). The first live check should be: open the Overview, add a playlist as a member, watch the feed.
- Not tried: a real phone, Safari on a Mac, a screen reader, very large data (the functions scan a time window of sessions,
  messages and tracks; fine now, and the first thing to roll up if SONORA grows large).
- Next.js's development server prints an "uncached data during a navigation" error when moving between the placeholder sections
  inside the Control Room. It is **not new**: the Stage 01 layout does the same, the production build and the browser tests are
  clean, and only the developer's console sees it.
- Signing out and signing in as someone else in one tab used to show the previous person's numbers (Next.js keeps left pages
  alive). Found during this stage and fixed by keying the page by person and role.
- The sign-in notice change (a signed-in member opening `/admin` sees the Control Room's sign-in with an explanation) is on the
  same branch; it was waiting for its own go-ahead.

## 8. Stage 03

Stage 03 can begin once Stage 02 is approved: it needs nothing more from this stage except migration 25 being run before the
Overview is published.
