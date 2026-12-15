# SONORA: API Contracts

> **PARTLY BUILT.** Built so far: `GET /api/health`, the two email-link routes `GET /auth/confirm` and `GET /auth/callback`, the avatar route `POST` and `DELETE /api/v1/profiles/me/avatar`, and the account and profile **Server Actions** listed in sections 3 and 4. Everything else is the design later phases will implement and may adjust. Treat each endpoint as "planned" until its phase is reported complete.

## 1. Conventions

### 1.1 Transport and versioning

| Topic | Rule |
| --- | --- |
| Base path | Product routes: `/api/v1/...`. Operational routes such as `/api/health` are not versioned. |
| Format | JSON in, JSON out (`Content-Type: application/json`). Dates are ISO 8601 in UTC. Ids are UUIDs. |
| Method meaning | `GET` reads, `POST` creates or runs an action, `PATCH` changes part of something, `DELETE` removes. |
| Web and Server Actions | The web UI may call the same operation through a **Server Action**. It uses the same Zod schema and returns the same result shape. The HTTP route exists for native apps, webhooks and tools. |

### 1.2 Authentication

| Client | How it proves who it is |
| --- | --- |
| Web app | Supabase session cookie (HTTP-only), refreshed by `proxy.ts` |
| Native app (later) | `Authorization: Bearer <Supabase access token>` |

The server **always verifies the session with Supabase** before acting; it never trusts a user id sent in a body or URL as proof of identity. The user's id comes from the verified session.

The "Auth" column below uses:

- **Public**: no sign-in needed
- **User**: any signed-in user
- **Member**, **Co-host**, **Host**: signed in **and** holding at least that role in the room named in the request

Authorization is enforced twice: by the route (clear error messages) and by Row Level Security in the database (the last line of defence).

### 1.3 Responses

Success:

```json
{ "data": { } }
```

A list, paged with a cursor:

```json
{ "data": [ ], "nextCursor": "opaque-string-or-null" }
```

Error (this is `ActionResult`'s `error` in `src/types/result.ts`):

```json
{
  "error": {
    "code": "validation_failed",
    "message": "Some fields are invalid.",
    "fieldErrors": { "username": ["Use 3 to 24 letters, numbers or underscores."] }
  }
}
```

| `code` | HTTP status | Meaning |
| --- | --- | --- |
| `validation_failed` | 400 | Input did not pass validation. `fieldErrors` says which fields. |
| `unauthenticated` | 401 | No valid session. |
| `forbidden` | 403 | Signed in but not allowed. |
| `not_found` | 404 | Does not exist, **or you may not know it exists** (private rooms return this, not 403). |
| `conflict` | 409 | State clash: already friends, revision out of date, room full. |
| `rate_limited` | 429 | Too many requests. Includes a `Retry-After` header. |
| `unavailable` | 503 | A dependency is not available (for example no music provider is configured). |
| `internal` | 500 | Unexpected. The body carries only a generic message and a reference id. |

`httpStatusFor()` in `src/lib/utils/result.ts` implements this table. **(built)**

### 1.4 Validation and limits

- Bodies are validated with Zod on the server. Unknown fields are **rejected** on privileged endpoints (strict objects) and ignored elsewhere.
- Request bodies larger than 64 KB are refused (file uploads do not go through these routes).
- Cursor and `limit` parameters are validated; `limit` is capped at 100.
- Rate-limit classes (values in `SECURITY_PLAN.md`): **A** sign-in and sign-up, **B** writes, **C** reads, **D** costly actions (token, upload, search).

## 2. Operational

| Endpoint | Auth | Status |
| --- | --- | --- |
| `GET /api/health` | Public | **Built** |

Response `200`: `{ "status": "ok", "app": "SONORA" }`. It reveals nothing about configuration.

## 3. Authentication (built in Phase 3)

Sign-up, sign-in, sign-out and password reset run as **Server Actions** (functions in `src/features/auth/actions.ts`, called by the forms). They are not public HTTP endpoints. Each validates its input with Zod on the server, returns the shared `ActionResult`-style form state, and never reveals whether an email has an account.

| Server Action | Does | Notes |
| --- | --- | --- |
| `signUpAction` | Creates the account with the full name in metadata | Always answers "check your email" (same answer for an address that already exists). Confirmation required. |
| `resendVerificationAction` | Sends the confirmation email again | Neutral answer; Supabase email limits apply. |
| `signInAction` | Signs in with email + password and optional "remember me" | Generic "do not match" message; separate clear message for an unconfirmed address; `next` must be a same-site path. |
| `signOutAction` | Ends the session (this device, or all devices with `scope=all`) | Also clears the auth cookies. |
| `requestPasswordResetAction` | Sends a reset email | Neutral answer for unknown addresses. |
| `resetPasswordAction` | Sets a new password after a recovery link | Requires a recovery session checked on the server. |
| `changePasswordAction` | Changes the password from Settings | Verifies the current password first; signs out other devices. |

The two email-link routes below **are** HTTP routes:

| Endpoint | Auth | Purpose | Class |
| --- | --- | --- | --- |
| `GET /auth/confirm?token_hash=...&type=email\|signup\|recovery&next=...` | Public | Verifies the one-time token on the server (`verifyOtp`), sets the session cookie, then redirects. A `recovery` token always lands on `/reset-password`. Failure redirects to `/login?error=link_expired` (or `/forgot-password?error=link_expired`). `next` must be a path on this site. | A |
| `GET /auth/callback?code=...&next=...` | Public | Finishes a PKCE email link: exchanges the code for a session cookie. Works only in the browser that asked for the link. Missing or bad code redirects to `/login?error=link_expired`. | A |

Not built (still planned, may change): `GET /api/v1/auth/session`, `POST /api/v1/auth/sign-out` as a JSON endpoint, `DELETE /api/v1/account`.

## 4. Profiles (built in Phase 3)

Profile editing runs as a Server Action; only the picture needs an HTTP route (the browser sends a file).

| Interface | Auth | Request | Response | Notes |
| --- | --- | --- | --- | --- |
| Server Action `updateProfileAction` | User | `{ displayName, username, bio, favoriteGenres[], listeningInterests[] }` | The saved profile | Validated by the same Zod schema as the form. `username_taken` error (database code `23505`) when the name is in use. Refreshes the pages that show the profile. |
| `POST /api/v1/profiles/me/avatar` | User | `multipart/form-data` with one `file` field | `200` `{ "ok": true, "data": { "profile": { ... } } }` (the saved profile, with its new `avatarUrl`) | Same-origin check, then signed-in check, then the file. Errors use the shared shape `{ "ok": false, "error": { "code", "message" } }`: `400 validation_failed` (missing, unreadable, over 2 MB, or not a real JPEG, PNG or WebP), `401 unauthenticated`, `403 forbidden` (request from another site), `500 internal` (storage or database failure; the half-uploaded file is cleaned up), `503 unavailable` (accounts not configured). Success and errors are sent with `Cache-Control: no-store`. **Not yet exercised against a live project.** |
| `DELETE /api/v1/profiles/me/avatar` | User | | `200` with the updated profile (no picture) | Removes the picture and returns to the generated default avatar. Same checks and error shape. |

Still planned (not built): `GET /api/v1/profiles/me`, `GET /api/v1/profiles/{userId}`, `GET /api/v1/profiles/lookup?username=` (arrive with friends).

## 5. Friends (Phase 5)

| Endpoint | Auth | Request | Response |
| --- | --- | --- | --- |
| `GET /api/v1/friends` | User | | List of `{ id, username, displayName, avatarUrl, since }` |
| `DELETE /api/v1/friends/{userId}` | User | | `204` |
| `POST /api/v1/friend-requests` | User | `{ "recipientId": "uuid" }` | `201` request. `409` if already friends or a request is pending. `403` if blocked or the person accepts no requests. |
| `GET /api/v1/friend-requests?direction=incoming\|outgoing` | User | | List of requests with the other person's basic profile |
| `POST /api/v1/friend-requests/{id}/accept` | User (recipient) | | `200` `{ friendship }` |
| `POST /api/v1/friend-requests/{id}/decline` | User (recipient) | | `204` |
| `POST /api/v1/friend-requests/{id}/cancel` | User (sender) | | `204` |
| `PUT /api/v1/blocks/{userId}`, `DELETE ...` | User | | `204` |

## 6. Room management (Phase 6)

| Endpoint | Auth | Request | Response |
| --- | --- | --- | --- |
| `POST /api/v1/rooms` | User | `{ name, description?, visibility, maxMembers?, membersCanShareScreen?, membersCanControlPlayback? }` | `201` room. The creator becomes host. |
| `GET /api/v1/rooms?scope=mine\|public&cursor&limit` | User | | Rooms. `public` lists open rooms with member counts. |
| `GET /api/v1/rooms/{roomId}` | Member (or room is public) | | Room with settings, your role |
| `PATCH /api/v1/rooms/{roomId}` | Host | Any editable room field | Updated room |
| `DELETE /api/v1/rooms/{roomId}` | Host | | `204`. Ends the room (sets `ended_at`) and disconnects everyone. |
| `POST /api/v1/rooms/{roomId}/join` | User | | `200` membership. Public rooms only; private rooms need an invitation. `409` if full, `403` if banned. |
| `POST /api/v1/rooms/{roomId}/leave` | Member | | `204` |
| `GET /api/v1/rooms/{roomId}/members` | Member | | List of `{ userId, displayName, avatarUrl, role, voiceMuted, screenShareBlocked, joinedAt }` |
| `PATCH /api/v1/rooms/{roomId}/members/{userId}` | Host, or Co-host for members | Any of `{ role, voiceMuted, screenShareBlocked }` | Updated member. Mute and block also update the person's live LiveKit permissions. Only the host may change `role`. |
| `DELETE /api/v1/rooms/{roomId}/members/{userId}?ban=true\|false` | Host, or Co-host for members | | `204`. Also removes the person from LiveKit. |

## 7. Invitations (Phase 6)

| Endpoint | Auth | Request | Response |
| --- | --- | --- | --- |
| `POST /api/v1/rooms/{roomId}/invitations` | Host or Co-host | `{ "inviteeId"?: "uuid", "maxUses"?: 10, "expiresInHours"?: 168 }` | `201` `{ id, url, expiresAt }`. **The full link is shown only in this response**; only a hash is stored. |
| `GET /api/v1/rooms/{roomId}/invitations` | Host or Co-host | | Active invitations (no tokens) |
| `DELETE /api/v1/rooms/{roomId}/invitations/{id}` | Host, Co-host, or the inviter | | `204` (revokes) |
| `GET /api/v1/invitations/{token}` | User | | Preview `{ roomName, hostDisplayName, memberCount, expiresAt }`. Invalid, expired or revoked all return the same `404`. Class D. |
| `POST /api/v1/invitations/{token}/redeem` | User | | `200` `{ roomId }`. Checks expiry, uses, capacity and bans in one transaction. Class D. |

## 8. LiveKit token generation (Phase 8)

| Endpoint | Auth | Request | Response |
| --- | --- | --- | --- |
| `POST /api/v1/livekit/token` | Member | `{ "roomId": "uuid" }` | See below. Class D. |

Request body is **strict**: only `roomId` is accepted. A body that includes `role`, `identity` or permissions is rejected with `validation_failed`. (`livekitTokenRequestSchema`, **built**.)

```json
{
  "data": {
    "token": "<signed access token>",
    "serverUrl": "wss://<project>.livekit.cloud",
    "expiresAt": "2026-12-12T14:00:00Z",
    "identity": "<your user uuid>",
    "room": "sonora-room-<room uuid>",
    "permissions": { "canSpeak": true, "canShareScreen": false }
  }
}
```

Server steps: verify session → validate body → confirm the user is an **active, non-banned member** of a room that has not ended → compute permissions from role, room settings and the member's restrictions → sign a token limited to that one room with an explicit publish-source list → respond. The token is never logged. See `SECURITY_PLAN.md` section 10.

Errors: `401`, `404` (not a member, or room does not exist), `503 unavailable` if LiveKit is not configured.

## 9. Chat (Phase 7)

| Endpoint | Auth | Request | Response |
| --- | --- | --- | --- |
| `GET /api/v1/rooms/{roomId}/messages?cursor&limit` | Member | | Messages, newest first, with `nextCursor` |
| `POST /api/v1/rooms/{roomId}/messages` | Member | `{ body?: string (max 2000), attachmentIds?: uuid[] (max 4), replyToId?: uuid }`. Needs a body or an attachment. | `201` message |
| `PATCH /api/v1/rooms/{roomId}/messages/{id}` | Sender | `{ body }` | Updated message. `403` after the edit window. |
| `DELETE /api/v1/rooms/{roomId}/messages/{id}` | Sender, Host or Co-host | | `204` (soft delete) |
| `PUT /api/v1/rooms/{roomId}/messages/{id}/reactions/{emoji}` | Member | | `204` |
| `DELETE /api/v1/rooms/{roomId}/messages/{id}/reactions/{emoji}` | Member | | `204` |

**Live updates** use Supabase Realtime, not these routes. A signed-in member subscribes to the room's changes and receives: `message.created`, `message.updated`, `message.deleted`, `reaction.changed`, `member.joined`, `member.left`, `member.updated`, `playback.updated`. Row Level Security applies to what is delivered.

Message JSON:

```json
{
  "id": "uuid",
  "roomId": "uuid",
  "sender": { "id": "uuid", "displayName": "Sam", "avatarUrl": null },
  "kind": "text",
  "body": "hello",
  "attachments": [],
  "replyToId": null,
  "reactions": [{ "emoji": "🎧", "count": 2, "reactedByMe": true }],
  "createdAt": "2026-12-12T13:00:00Z",
  "editedAt": null,
  "deleted": false
}
```

Message text is plain text. The interface renders it as text, never as HTML.

## 9b. Rooms and music sources (built with the music sources work)

**Phase 6 additions** (details in [PHASE6_LISTENING_ENGINE.md](PHASE6_LISTENING_ENGINE.md)): `playbackCommandAction` now also accepts `{ type: "previous" }` (restarts the song if it has played more than 3 seconds, else goes back one), `{ type: "advance", itemId }` (the named song ended: repeat one replays it, repeat all wraps, otherwise the next song or stop; ignored if the room is no longer on that song) and `{ type: "repeat", mode: "off" | "all" | "one" }`. The shared state carries `repeatMode`. New Server Actions: `moveQueueItemAction({ roomId, itemId, afterItemId })` (`afterItemId` null means first) and `shuffleQueueAction({ roomId })`, both for the host and moderators of an open room; the database applies one reorder at a time per room. The snapshot's queue is ordered by the new `sort_key`. A new activity kind `track_started` (detail: the provider's song id) appears in the snapshot's events. No new HTTP routes.

Server Actions (`src/features/live-rooms/actions.ts`; each re-checks sign-in and input, then acts with the person's own login so database rules apply too): `createRoomAction`, `joinRoomAction`, `joinByCodeAction`, `leaveRoomAction`, `deleteRoomAction`, `addQueueItemAction`, `removeQueueItemAction`, `playbackCommandAction` (host and co-hosts; carries `expectedRevision`; a stale revision is refused with `conflict`, never merged).

| Endpoint | Auth | Response |
| --- | --- | --- |
| `GET /api/v1/rooms/{roomId}/snapshot` | Member, same-site | `{ snapshot }`: room, viewer role, members, queue, playback state, invite code (managers only), `serverNowMs`. Non-members get `not_found`. |
| `GET /api/v1/playback/clock` | None | `{ serverNowMs }`, never cached. Used to measure each device's clock offset. |
| `GET /api/v1/realtime/token` | Signed in, same-site | `{ accessToken, expiresAt, userId }`: the member's OWN short-lived token, for joining their rooms' private live channels. Held in memory only. `userId` (their own id) lets the page refuse a token that belongs to someone else (Phase 11C). One tab now asks about once an hour, not once per page or panel. |
| `GET /auth/spotify/start?next=` | Signed in | Redirect to Spotify's approval page (PKCE). |
| `GET /auth/spotify/callback` | Signed in | Exchanges the code, sets the HttpOnly connection cookie, returns to the room with `?spotify=<result>`. |
| `GET /api/v1/music/spotify/token` | Signed in, same-site | `{ accessToken, expiresAt }` (never the refresh token). `not_found` means "not connected". |
| `GET /api/v1/music/spotify/track?id=` | Signed in, same-site | One track's name, artists, cover and link, read from Spotify for that member and not stored. |
| `POST /api/v1/music/spotify/disconnect` | Signed in, same-site | Removes the connection cookie. |

Invite links are `/rooms/join/{code}`; opening one asks for confirmation and never joins by itself.

### 9h. Friends, invitations, discovery and covers (Phase 5)

Read routes (same-site check, signed in, 120 a minute, never cached; the database decides what is returned): `GET /api/v1/friends` (friends, incoming, outgoing), `GET /api/v1/invitations` (invitations to me), `GET /api/v1/rooms/discover?q&source&sort&page` (public open rooms only; `q` at most 60 characters, `page` 1 to 500), `GET /api/v1/rooms/[roomId]/invites` (invitations and links of a room, never a token; members who may invite).

Cover route: `POST /api/v1/rooms/[roomId]/cover` (image body, jpeg/png/webp, 2 MB; magic bytes checked; host only) and `DELETE` (host only); same-origin check required.

Server Actions (each re-checks sign-in, input with Zod, then acts with the person's own login): `sendFriendRequestAction`, `respondFriendRequestAction`, `removeFriendshipAction`; `updateRoomSettingsAction`, `setMemberRoleAction`, `removeMemberAction`, `transferOwnershipAction`, `closeRoomAction`, `retireRoomCodeAction`; `inviteFriendAction`, `respondInvitationAction`, `revokeInvitationAction`, `createInviteLinkAction` (the only place a link token exists: returned once, hashed before it reaches the database), `revokeInviteLinkAction`. `joinByCodeAction` accepts a link token or an old code.

### 9c. Music search (Phase A of discovery; full design in [MUSIC_DISCOVERY.md](MUSIC_DISCOVERY.md))

| Endpoint | Auth | Response |
| --- | --- | --- |
| `GET /api/v1/music/search?source=&type=&q=&cursor=` | Signed in, same-site, 40 a minute per member | `{ page }`: `{ source, type, status, items[], nextCursor, message, retryAfterSec }`. `source` is `sonora`, `spotify` or `youtube`; `type` is `track`, `artist`, `album` or `playlist` (default `track`); `q` is 2 to 100 characters. Expected states (`coming_soon`, `not_configured`, `not_connected`, `reconnect`, `not_allowed`, `rate_limited`, `unsupported`, `unavailable`) come back as **200** with a `status`. |
| `GET /api/v1/music/youtube/popular` | Signed in, same-site | `{ page, regionCode }`: YouTube's own most-popular Music chart for the configured country. |

`nextCursor` is opaque to the page: a numeric offset for Spotify, YouTube's own page token for YouTube. A `cursor` that does not have that shape is refused with `400`.

### 9d. Library: liked songs and recently played (discovery Phase B)

All of these are for the signed-in member's OWN library only, same-site, 120 requests a minute per member, never cached. A track is always `provider` (`spotify` or `youtube`) plus the provider's id; `"spotify:<id>"` / `"youtube:<id>"` is the one-string form used in addresses.

| Endpoint | Response |
| --- | --- |
| `GET /api/v1/library/liked?provider=&order=newest\|oldest&cursor=` | `{ items: [{ provider, providerId, at }], nextCursor, total }`, 20 at a time; `cursor` is the offset of the next page. |
| `GET /api/v1/library/liked/status?items=spotify:ID,youtube:ID` (up to 50) | `{ liked: ["spotify:ID", ...] }`: which of them the member has liked. |
| `GET /api/v1/library/recent?cursor=` | `{ items, nextCursor, total }`: the newest 50 plays, 20 at a time. |
| `GET /api/v1/library/resolve?items=...` (up to 20) | `{ results: [{ provider, providerId, status, track, message, retryAfterSec }] }`, one per id in the same order. `status` is `ok`, `not_connected`, `reconnect`, `not_allowed`, `not_configured`, `rate_limited`, `not_found` or `unavailable`; `track` is the live title, artists, cover and length (present only for `ok`). Read from Spotify with the member's own connection and from YouTube with the server's key; nothing is stored. |

If migration 3 has not been run, the first three answer `503 unavailable` with the message "Your library is not set up on this server yet: the database update (migration 3) has not been run." A malformed id, provider, order or cursor is `400 validation_failed`.

Server Actions (`src/features/library/actions.ts`; each re-checks sign-in and input and acts with the member's own login): `setLikedAction({ provider, providerId, liked })` (safe to repeat), `recordPlayAction({ provider, providerId })` (called when a room player starts a track; never blocks playback), `clearRecentAction()`. Extra fields in the input are refused.

### 9f. Artist and album pages, saved albums, followed artists (discovery Phase E)

Same rules as 9c and 9d: signed in, same-site, 120 requests a minute per member, never cached. Spotify is read with the member's own connection; nothing is stored. Ids are Spotify's 22 letters and digits; anything else is `400 validation_failed` (or `404 not_found` in an address).

| Endpoint | Response |
| --- | --- |
| `GET /api/v1/music/artists/<id>` | `{ status, message, retryAfterSec, data }`. `data` is the artist (`title`, `artworkUrl`, `externalUrl`, `genres` always empty: Spotify gives apps none) when `status` is `ok`. |
| `GET /api/v1/music/artists/<id>/albums?cursor=` | `{ status, message, retryAfterSec, data: { items, nextCursor } }`: albums and singles/EPs, 10 at a time (Spotify's Personal-tier maximum), `cursor` an offset up to 500. Each item has `albumType`, `releaseDate`, `totalTracks`, `artistRefs`. |
| `GET /api/v1/music/albums/<id>` | `{ status, message, retryAfterSec, data: { album, tracks, tracksComplete } }`: up to 250 songs in the album's order, each a track result with the album's cover. |
| `GET /api/v1/library/albums?order=newest\|oldest&cursor=` and `.../artists?...` | `{ items: [{ providerId, at }], nextCursor, total }`, 20 at a time: the member's OWN saved albums / followed artists. |
| `GET /api/v1/library/albums/status?items=ID,ID` and `.../artists/status?...` (up to 50) | `{ marked: ["ID", ...] }`: which of them the member has saved / follows. |
| `GET /api/v1/library/albums/resolve?items=ID,ID` and `.../artists/resolve?...` (up to 20) | `{ results: [{ providerId, status, item, message, retryAfterSec }] }`, one per id in the same order, read from Spotify now. |

`status` (the first three and `resolve`) is `ok`, `not_connected`, `reconnect`, `not_allowed`, `rate_limited`, `not_found` or `unavailable`; every one except `ok` comes with a plain sentence in `message` and is an HTTP 200, because it is an expected situation. If migration 5 has not been run, the library routes answer `503 unavailable` with "Saved albums and followed artists are not set up on this server yet: the database update (migration 5) has not been run."

Server Actions (`src/features/library/catalog-actions.ts`; each re-checks sign-in and input and acts with the member's own login): `setAlbumSavedAction({ albumId, saved })` and `setArtistFollowedAction({ artistId, followed })`, both safe to repeat; extra fields are refused. Saving or following changes only SONORA's own lists.

### 9g. Adding songs to a room (discovery Phase F)

| Endpoint | Response |
| --- | --- |
| `GET /api/v1/rooms/mine?item=<provider>:<id>` (`item` optional) | `{ rooms: [{ id, name, source, isPrivate, role }], containing: [roomId, ...] }`: the rooms the signed-in member is in (newest first, at most 50). With `item` (a Spotify or YouTube song id, checked by shape), `containing` lists the rooms whose queue already holds it. Same-site, signed in, 120 a minute, never cached. A bad `item` is `400 validation_failed`. |

Server Action (`src/features/live-rooms/actions.ts`): `addSongsToRoomAction({ roomId, refs: [{ provider, providerId }, ...] })` with 1 to 50 refs, all from one provider (`spotify` or `youtube`), extra fields refused. It re-checks sign-in, the write allowance, that the member is in the room and that the room's source matches, skips songs already on the queue, and adds the rest **one at a time in the order given**. It returns `{ added, alreadyThere, notAdded, stoppedBy }` where `stoppedBy` is `null`, `"queue_full"` or `"error"`. If nothing could be added at all, the usual failure comes back instead (`not_found`, `forbidden`, `conflict` for a full queue, `validation_failed` for a wrong source). Only the provider and the song's id are saved; the label is always empty.

## 9c. Voice chat (Phase 7)

One HTTP route; everything else is a database function called with the member's own login (see [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md)) and two private live channels.

| Endpoint | Auth | Response |
| --- | --- | --- |
| `GET /api/v1/voice/ice?roomId=<uuid>` | Signed in, same-site, member of that room, room open. 30 a minute per person. | `{ iceServers: [{ urls, username?, credential? }], relayAvailable, expiresAt }`. STUN servers always; a TURN entry only when the server has TURN configured (`relayAvailable: true`). TURN credentials made from a shared secret expire (`expiresAt`, default one hour). `400` bad id, `401`, `403` not same-site, `404` not a member, `409` room closed, `429`. Never cached. |

Database functions (browser to Supabase, no HTTP route of ours): `join_voice`, `leave_voice`, `voice_heartbeat`, `update_voice_state`, `list_voice_participants`, `send_voice_signal`. Their short error codes (`voice_full`, `room_closed`, `not_allowed`, `not_in_voice`, `peer_not_in_voice`, `too_many_signals`, `signal_too_large`, `invalid_signal`) are turned into plain sentences by `src/lib/voice/errors.ts`.

## 9d. Screen sharing (Phase 8)

No new HTTP route. Screen sharing reuses `GET /api/v1/voice/ice?roomId=<uuid>` as it is (members of an open room get the STUN servers, plus TURN when it is configured; never cached); the name says "voice" but it only checks room membership.

Database functions (browser to Supabase, no HTTP route of ours): `start_screen_share`, `stop_screen_share`, `screen_share_heartbeat`, `get_screen_share`, `end_screen_share`, `send_screen_signal`. Their short error codes (`someone_is_presenting`, `room_closed`, `not_allowed`, `nobody_presenting`, `too_many_signals`, `signal_too_large`, `invalid_signal`) are turned into plain sentences by `src/lib/screen/errors.ts`. Details in [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md).

## 9h. Messaging (Phase 9)

Three HTTP routes (for files); everything else is a database function called with the member's own login (see [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md)) and three kinds of private live channel. All three routes check, in this order: the server is set up, the request comes from a SONORA page (writes), the person is signed in. Answers are never cached.

| Endpoint | Auth | What it does |
| --- | --- | --- |
| `POST /api/v1/chat/attachments` | Signed in, same-site. Body `{ roomId \| conversationId, fileName, size }`. | Checks the file (allowlist, extension, size against `CHAT_MAX_UPLOAD_MB`), removes this person's abandoned uploads, asks the database to approve it (membership, friendship, rate, pending cap), and returns `{ attachmentId, path, uploadUrl, fileName, mimeType, kind }`. The upload URL is a short-lived Storage ticket for that ONE path. `400` input, `401`, `403`, `404`, `409` room closed, `429`, `503` not set up. |
| `POST /api/v1/chat/attachments/<id>` | Signed in, same-site, the uploader. | Step 2: reads the file's first bytes through a range request and refuses a file that is not what its type says (it is deleted), then asks the database to compare Storage's own record (size, type) with what was approved, and marks the file ready. |
| `GET /api/v1/chat/attachments/<id>` | Signed in; the person must be able to read the message (or be the uploader before sending). | Returns `{ url, expiresAt, fileName, mimeType, sizeBytes, kind }`: a signed link that lasts 5 minutes (documents download under their own name). |
| `DELETE /api/v1/chat/attachments/<id>` | Signed in, same-site, the uploader. | Cancels or discards a file that is not in a message, and removes its bytes. |
| `DELETE /api/v1/chat/messages/<id>` | Signed in, same-site. The database decides who may (the author; in a room also the host or a Moderator). | Deletes the message (the text, reactions and mentions go; a "deleted" marker stays) and removes its files from Storage with the same person's login. Returns `{ files, filesRemoved }`. |
| `GET /api/v1/chat/gifs?q=<words>&offset=<n>` | Signed in, same-site. Needs `GIPHY_API_KEY` on the server (otherwise `503`, "GIFs are not set up on this server yet."). | Searches GIPHY (or lists what is popular when `q` is empty), 24 at a time, rating PG. Words are cleaned and cut to 50 characters, `offset` must be 0 to 400. 30 searches a minute per person (`429`), answers kept 10 minutes per search and page. Returns `{ items: [{ id, width, height, title }], next }` and nothing else: no address, no key, no GIPHY text; entries that are not a plain id with a sane size are dropped. A GIPHY failure is `503` "GIFs could not be loaded. Try again in a moment.", a GIPHY busy signal is `429`. |

Database functions (browser to Supabase): `get_or_create_conversation`, `send_room_message`, `send_direct_message`, `edit_message`, `toggle_reaction`, `pin_message`, `list_room_messages`, `list_direct_messages`, `list_pinned_messages`, `list_conversations`, `get_conversation`, `get_message`, `search_messages`, `list_shared_files`, `mark_room_read`, `mark_conversation_read`, `set_room_chat_muted`, `set_conversation_muted`, `get_chat_summary`, `list_notifications`, `mark_notifications_read`, `get_notification_preferences`, `set_notification_preferences`, `touch_presence`. Their short error codes (`not_allowed`, `not_friends`, `room_closed`, `rate_limited`, `too_long`, `empty_message`, `invalid_reply`, `invalid_attachment`, `too_many_attachments`, `file_type_not_allowed`, `file_too_large`, `too_many_pending`, `too_many_pins`, `not_found`, `upload_missing`, `upload_mismatch`, `invalid_emoji`, `invalid_query`) are turned into plain sentences by `src/lib/messaging/errors.ts`.

**Stickers and GIFs (migration 12):** `send_room_message` and `send_direct_message` also take `p_kind` (`text`, `sticker` or `gif`, default `text`), `p_sticker_id` (one of 20 names) and `p_gif` (`{ id, width, height, title }`, the id being 5 to 40 letters or numbers). A text send with the old four values still works. Errors: `invalid_media` and `not_editable`. A message now also carries `kind`, `sticker` and `gif`; the picture address of a GIF is never stored, it is built by the app from the id.

Pages: `/messages` (conversation list) and `/messages/<conversation id>`; a link to one message is `?message=<id>&seq=<n>` on a room or conversation page.

## 9i. Profiles, privacy, follows and blocks (Phase 10A)

One HTTP route (the cover picture); everything else is a database function called with the person's own login, through Server Actions (see [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md)). Pages: `/u/<username>` (anyone's profile, as the viewer is allowed to see it; your own redirects to `/profile`) and `/profile` (yours).

| Endpoint | Auth | What it does |
| --- | --- | --- |
| `POST /api/v1/profiles/me/cover` | Signed in, same-site. Multipart form with one `file` field. | Checks the file's first bytes (JPEG, PNG or WebP, at most 2 MB), stores it in the person's own folder of the `profile-covers` bucket, points `profiles.cover_path` at it, removes the old file only after that. Returns `{ coverUrl }`. `503` "Cover pictures are not available yet on this server." until migration 13 runs. |
| `DELETE /api/v1/profiles/me/cover` | Signed in, same-site. | Clears the cover and removes its file. |

Server Actions (`src/features/social/actions.ts`): `followUserAction`, `unfollowUserAction`, `blockUserAction`, `unblockUserAction` (each `{ userId }`), `setPrivacyAction` (`{ profileVisibility, artistsVisibility, historyVisibility }`), `listFollowsAction` (`{ kind: "followers" | "following" }`, your own lists only). Database functions: `get_profile(username)`, `get_my_privacy()`, `set_my_privacy(...)`, `follow_user`, `unfollow_user`, `list_my_follows`, `block_user`, `unblock_user`, `list_blocks`. Their short error codes (`follow_not_allowed`, `cannot_follow_self`, `cannot_block_self`, `too_many_follows`, `too_many_blocks`, `invalid_privacy`, `user_not_found`, `rate_limited`) become plain sentences in `src/lib/social/failures.ts`. `send_friend_request` now answers a blocked pair with `user_not_found`.

## 9j. The listening record and Insights (Phase 10B)

One HTTP route (genres); everything else is a database function called with the person's own login (the heartbeat directly from the browser, the rest through Server Actions and server pages). Page: `/insights` (your own record only; the address takes `?range=7d|30d|month|lastmonth|year` or `?from=YYYY-MM-DD&to=YYYY-MM-DD`, anything else becomes the last 7 days).

| Endpoint | Auth | What it does |
| --- | --- | --- |
| `GET /api/v1/insights/genres?from=&to=` | Signed in (the library guard), same-site. Dates must be real, in order, at most 366 days. | Reads the person's own 40 most-listened Spotify songs in the range from the database, then asks Spotify NOW, with the person's own connection, for those songs and their artists, and returns `{ status, message, genres[{genre, seconds}], songs, coveredSongs, coveredSeconds, totalSeconds }`. Nothing from Spotify is stored. `status` is `ok`, `empty`, `not_connected`, `reconnect`, `not_allowed`, `rate_limited` or `unavailable`, each with a plain sentence. |

Database functions: `listening_heartbeat(room, page id, playing, visible, song)` returns `counted` or `replaced` (it takes no minutes or totals from anyone; see the rules in [PHASE10B_LISTENING_RECORD.md](PHASE10B_LISTENING_RECORD.md)), `get_listening_summary(from, to)`, `get_listening_top_tracks(from, to, limit)`, `clear_my_listening_history()`, `get_my_time_zone()`, `set_my_time_zone(zone)`. Server Actions (`src/features/insights/actions.ts`): `setTimeZoneAction`, `clearListeningHistoryAction`. Short error codes (`not_member`, `room_closed`, `invalid_range`, `invalid_time_zone`, `rate_limited`) become plain sentences.

## 9k. Achievements (Phase 10C)

No HTTP route. Everything is a database function called with the person's own login, through Server Actions and server pages. Page: `/achievements` (your own collection only). The unlock reveal is mounted once in the signed-in layout.

Database functions: `get_my_achievements()` (every active achievement with your own progress, already capped at the target; it also unlocks anything you have already reached, then answers), `get_unseen_achievements()` (your unlocks you have not seen, oldest first, at most five), `mark_achievements_seen(codes)` (yours only, once; at most 20 codes). Server Actions (`src/features/achievements/actions.ts`): `getUnseenAchievementsAction`, `markAchievementsSeenAction`. **Nothing callable from the app can unlock, grant or claim an achievement**: unlocking happens only inside the database (`evaluate_achievements`, run by triggers and by `get_my_achievements`), and a test fails if the achievements code ever calls anything else.

Changed contracts: `get_profile` now also returns `achievements` (the newest twelve with name, rarity, category, unlock time) and `achievement_count`, both `null` when the owner does not share them, and the owner's own `privacy` now has `achievements_visibility`. `set_my_privacy(profile, artists, history, achievements)` takes an optional fourth value (null or left out keeps it); `get_my_privacy()` returns the fourth key. `voice_heartbeat` answers exactly as before.

## 9l. Social feed (Phase 10D)

No HTTP route. Everything is a database function called with the person's own login, through Server Actions and server pages. Pages: `/feed` (your own feed only) and the "Recent activity" block on Home (the five newest items; it replaced a sample list).

Database functions (signed in only; `anon` cannot call them): `get_feed(filter, limit, cursor_score, cursor_id)` answers `{ items, next }`; `filter` is `all`, `friends`, `rooms` or `achievements`; `limit` is clamped to 1 to 30 (20 when left out); `next` is `{ score, id }` to pass back for the following page, or `null` at the end; a cursor must be given whole or not at all. `get_listening_now()` answers the friends and followed people who are listening in a PUBLIC room right now (room named, never the song). `toggle_activity_reaction(event, emoji)` adds your reaction or takes it back and answers that item's reactions as you now see them. `hide_my_activity(event)` removes one of YOUR items from the feed. Server Actions (`src/features/feed/actions.ts`): `loadFeedPageAction`, `loadListeningNowAction`, `toggleReactionAction`, `hideActivityAction`. **Nothing callable from the app can write an event**: events are written only by database triggers, and a test fails if the feed code ever calls anything else.

Item shape: `{ id, kind (room_opened | room_joined | room_listened | achievement | followed), created_at, relationship (self | friend | following), actor {id, username, display_name, avatar_path}, room {id, name, category, music_source, member_count} | null, target {...} | null, achievement {code, name, category, rarity} | null, reactions {emoji: count}, mine [emoji] }`.

Errors (codes in the message, shown as plain sentences by the app): `not_signed_in`, `invalid_filter`, `invalid_cursor`, `invalid_emoji`, `event_not_found` (an item you cannot see, one that does not exist and one that is not yours to remove all look the same), `rate_limited` (54000).

Live: each person's own private channel `feed:<user id>` receives a content-free "look again" message when something that person may see is recorded. Changed contracts: `set_my_privacy(profile, artists, history, achievements, activity)` takes an optional fifth value (null or left out keeps it); `get_my_privacy()` returns the fifth key `activity_visibility`; `effective_privacy` has a fifth column.

## 9m. Discovery and communities (Phase 10E)

No new HTTP route. The existing `GET /api/v1/rooms/discover` accepts four more words in its address: `category` (one of the five), `tag` (one well-formed tag) and the sorts `trending` and `listening` besides `newest` and `active` (the old name for "most people", shown as Popular); anything odd falls back to the default. Its answer's rooms now carry `tags`, `moderators`, `listeningNow`, `joinedToday` and `friendsHere`, and the page carries `popularTags`.

Database functions (signed in only; `anon` cannot call them): `discover_rooms(query, source, sort, limit, offset, category, tag)` (the earlier five-value call still works); `list_room_tags(limit)` (the most used tags among public, open rooms); `get_room_community(room)` (`{ tags, moderators, listening_now, joined_24h, friends_here }`, or null when the person may not see the room); `report_room(room, reason, details)`; `list_room_reports(room)` (`{ open_count, items }`, host and moderators only, never who reported); `discover_people(query, genre, limit, offset)` (`{ total, items }`). Server Actions (`src/features/discovery/actions.ts`): `discoverPeopleAction`, `reportRoomAction`, `listRoomReportsAction`.

A person in `discover_people`: `{ id, username, display_name, avatar_path, bio (first 120 characters), relationship (friend | pending_out | pending_in | none), following, can_follow, score, reasons: { mutual: { count, people[up to 3] }, tags[up to 3], rooms[up to 2 names], artists (a count), follows_you } }`.

Errors (codes in the message, shown as plain sentences): `invalid_reason`, `invalid_details`, `room_not_found` (a private or closed room you are not in looks the same as one that does not exist), `cannot_report_own_room`, `already_reported`, `not_allowed` (reading reports of a room you do not run), `rate_limited` (54000).

Changed contracts: `rooms.tags` (text array, at most five, lower-case; the host may set it with the existing room insert and update). `discover_rooms` returns more columns than before.

## 9n. Notifications for the social features (Phase 10F)

No new HTTP route. The bell and the settings keep using the existing chat functions, extended:

- `list_notifications(limit, before)` now returns, per item, `kind` (ten values: the four chat kinds `direct_message`, `room_message`, `mention`, `reaction`, and `follow`, `achievement`, `feed_reaction`, `room_report`, `room_join`, `recommendation`), and four new fields: `code` (the achievement code, the report reason, or why a room is suggested: `friends` or `tags`), `eventId` (the feed item reacted to), `subjectRoomId` and `subjectRoomName` (the room a suggestion is about; the name only while that room is public and open). Older fields are unchanged. The app drops a kind it does not know.
- `get_notification_preferences()` returns eight switches: `directMessages`, `roomMessages`, `mentions`, `reactions` (now also covers feed reactions), `follows`, `achievements`, `community` (joins and reports for rooms you run), `recommendations` (default **off**).
- `set_notification_preferences(...)` takes eight optional values (`p_direct_messages`, `p_room_messages`, `p_mentions`, `p_reactions`, `p_follows`, `p_achievements`, `p_community`, `p_recommendations`; null leaves one as it is). A call with only the old four still works. The app sends the four newer values only when one of them changed, so it also works against a server without migration 18.
- `touch_presence()` is unchanged to callers; inside its own safety net it may now make one room suggestion (opt-in, at most one a day, looked for at most hourly).
- Nothing creates a notification except database triggers and that one function; browsers cannot call `notify_user`, `notification_allowed` or `recommend_room_if_due`.

Errors (as before): `not_signed_in`, `rate_limited` (54000; settings 60 a minute).

## 9o. Security hardening (Phase 11A)

- **New route `POST /api/v1/csp-report`** (no sign-in; browsers send it): receives Content-Security-Policy violation reports in either report format, reads at most 8 KB, keeps only the rule, the blocked origin, the page path and report-or-enforce, writes one log line, and answers `204` with no body whatever happened. At most 60 reports a minute per address are logged.
- **New database function `api_take(bucket)`** (signed in only): counts one call against the person's allowance for one of `music_search` (40 a minute), `library_read` (120), `member_action` (120), `gif_search` (30), `voice_ice` (30), `friend_request` (10); raises `rate_limited` (54000) past the limit and `invalid_bucket` (22023) for any other name. The app calls it through `src/lib/rate-limit/shared.ts`, after its own in-memory check, and falls back to the in-memory limit alone when the function is missing or the database is unreachable.
- **Removed from browsers:** `is_room_member`, `is_room_manager`, `room_role`, `is_conversation_participant`, `can_invite_to_room`, `is_room_host_text`, `can_read_chat_object`, `can_remove_chat_object`, `can_upload_chat_object`, `chat_object_in_scope` can no longer be called through the API (they exist as copies in the `private` schema for the database's own rules).
- **Changed:** the `sonora-spotify` cookie is sealed (`v2.…`) when `SONORA_COOKIE_SECRET` is set; the readable form is still read.
- Every response now also carries `Content-Security-Policy-Report-Only` (production builds).

## 9p. Query performance (Phase 11B)

No route or signature changed. One value changed meaning: in `get_chat_summary()` (answer: `notifications`, `directUnread`, `rooms[{roomId, unread}]`) the unread numbers for a room and for a conversation **stop at 100** (`directUnread` is the sum of the per-conversation numbers); the screens show "99+" above 99 already. `search_messages`, `discover_rooms` and `discover_people` return exactly what they returned before.

## 9q. Health and error reporting (Phase 11D)

| Route | Who | What |
| --- | --- | --- |
| `GET /api/health` | anyone | `{ status: "ok", app }`. The app is running. Unchanged. |
| `GET /api/health/ready` | anyone (uptime checks) | `{ status: "ready" }` with 200 when the database and the sign-in service answer, `{ status: "degraded" }` with 503 otherwise. **Nothing else is ever in the answer.** At most one real check per 10 seconds per server. |
| `POST /api/v1/client-error` | SONORA's own pages (visitors too) | An error report from a browser: `{ where, name, code?, status?, digest?, message?, path?, context, diagnostics, online?, visible? }`. Same-site only, 4 KB, 30 a minute per address; every field is checked and scrubbed again; one log line is written; always `204` with an empty body. |

## 10. Music playback synchronization (Phase 10)

All routes need a configured, licensed music provider. Until then they return `503 unavailable`.

| Endpoint | Auth | Request | Response |
| --- | --- | --- | --- |
| `GET /api/v1/music/search?q=...&cursor` | User | | `{ tracks: TrackMetadata[] }` from the provider. Class D. |
| `GET /api/v1/rooms/{roomId}/playback` | Member | | Current `SyncedPlaybackState` |
| `POST /api/v1/rooms/{roomId}/playback/commands` | Host or Co-host (Member if the room allows) | A command plus `expectedRevision` (below) | New state. `409 conflict` if `expectedRevision` is out of date. |
| `POST /api/v1/rooms/{roomId}/playback/session` | Member | `{ "track": { "providerId": "...", "providerTrackId": "..." } }` | A `PlaybackSession` for this listener, **only if `evaluatePlaybackRights()` allows it**. Otherwise `403 forbidden` with the reasons. |
| `GET /api/v1/playback/clock` | User | | `{ "serverNowMs": 1796000000000 }` for clock-offset estimation. Class C. |

Commands (`PlaybackCommand` in `src/lib/music/sync.ts`):

```json
{ "type": "load", "track": { "providerId": "p", "providerTrackId": "t" }, "startPositionMs": 0, "autoplay": true, "expectedRevision": 7 }
{ "type": "play",  "expectedRevision": 8 }
{ "type": "pause", "expectedRevision": 8 }
{ "type": "seek",  "positionMs": 60000, "expectedRevision": 8 }
```

State:

```json
{
  "revision": 8,
  "track": { "providerId": "p", "providerTrackId": "t" },
  "status": "playing",
  "positionMs": 12000,
  "anchorServerTimeMs": 1796000000000,
  "updatedBy": "uuid"
}
```

Rights failure example:

```json
{ "error": { "code": "forbidden", "message": "This track cannot be played here.", "reasons": ["group_listening_not_granted"] } }
```

### 9e. Playlists (discovery Phase C)

Reads are route handlers, same-site, 120 requests a minute per member, never cached. Every playlist is addressed by its UUID; a playlist the caller may not open answers **404** exactly as a missing one does (nobody can learn that a private playlist exists). A song is `provider` + provider id, as in 9d.

| Endpoint | Response |
| --- | --- |
| `GET /api/v1/playlists` | `{ items: [{ id, name, description, visibility, trackCount, updatedAt }] }`: the caller's own playlists, newest change first. |
| `GET /api/v1/playlists?containing=spotify:ID` (or `youtube:ID`) | The same plus `containing: [playlistId, ...]`: which of the caller's playlists already hold that song (used by the add dialog). |
| `GET /api/v1/playlists/{id}` | `{ id, name, description, visibility, trackCount, ownerName, isOwner, createdAt, updatedAt }`; `ownerName` is `null` for a private playlist. |
| `GET /api/v1/playlists/{id}/tracks?cursor=` | `{ items: [{ trackId, provider, providerId, position, at }], nextCursor, total }`, 20 at a time in playlist order. |

If migration 4 has not been run these answer `503 unavailable` ("Playlists are not set up on this server yet: the database update (migration 4) has not been run."). A malformed id, cursor or `containing` value is `400 validation_failed`; an id that is not a UUID is `404`.

Server Actions (`src/features/playlists/actions.ts`; each re-checks sign-in and input, refuses extra fields, and acts with the member's own login; the database decides ownership): `createPlaylistAction({ name, description?, visibility })`, `updatePlaylistAction({ playlistId, name, description, visibility })`, `deletePlaylistAction`, `duplicatePlaylistAction({ playlistId })` (always a new private playlist of the caller, named "Copy of ..."), `addToPlaylistAction({ playlistId, refs: [{ provider, providerId }] })` (1 to 50, duplicates skipped, returns how many were added), `removeFromPlaylistAction({ playlistId, trackId })`, `moveInPlaylistAction({ playlistId, trackId, targetId })` (the song takes the place of the target song), `addLikedToPlaylistAction({ playlistId, provider? })` (returns `{ added, truncated }`), `shareLikedSongsAction({ name, visibility: unlisted|public, provider? })` (returns `{ id, added, truncated }`; refuses with a plain message and creates nothing when there are no liked songs). Failure codes: `validation_failed` (with `fieldErrors`), `unauthenticated`, `not_found`, `conflict` (limits: 100 playlists, 1,000 songs), `rate_limited`, `unavailable`.

### Playlists (Phase 11, the original plan; superseded for personal playlists by 9e)

| Endpoint | Auth | Purpose |
| --- | --- | --- |
| `POST /api/v1/playlists` | User | Create (`name`, `description?`, `roomId?`, `visibility`, `isCollaborative?`) |
| `GET /api/v1/playlists?scope=mine\|room&roomId=` | User / Member | List |
| `GET /api/v1/playlists/{id}` | Owner or Member of its room | Playlist with tracks |
| `PATCH /api/v1/playlists/{id}`, `DELETE ...` | Owner | Change or delete |
| `POST /api/v1/playlists/{id}/tracks` | Owner, or Member if collaborative | Add `{ track, afterTrackId? }` |
| `PATCH /api/v1/playlists/{id}/tracks/{trackId}` | Same | Reorder `{ afterTrackId }` |
| `DELETE /api/v1/playlists/{id}/tracks/{trackId}` | Same | Remove |

## 11. File uploads (avatars built in Phase 3, attachments Phase 7)

**Avatars (built):** as a deliberate simplification, the picture is sent to `POST /api/v1/profiles/me/avatar` (section 4) and the server writes it to Storage, because the file is small (2 MB limit) and the server must check the real file type before anything is stored. The signed-URL design below remains the plan for chat attachments.

**Attachments (planned):** files go **directly to Storage** with a signed URL; they never pass through the API.

| Endpoint | Auth | Request | Response |
| --- | --- | --- | --- |
| `POST /api/v1/uploads` | User (Member for attachments) | `{ purpose: "avatar" \| "attachment", roomId?, fileName, mimeType, sizeBytes }` | `201` `{ uploadId, uploadUrl, expiresAt, requiredHeaders }` |
| `POST /api/v1/uploads/{uploadId}/complete` | The uploader | | `200` `{ attachment }` after the server confirms the object exists and matches the declared type and size |

Refused with `validation_failed` when the type is not on the allow-list, the size is over the limit (limits in `SECURITY_PLAN.md`), or `roomId` is missing for an attachment. Class D.

Downloading an attachment: `GET /api/v1/attachments/{id}/url` (Member) returns a short-lived signed URL.

## 12. Notifications (Phase 11)

| Endpoint | Auth | Request | Response |
| --- | --- | --- | --- |
| `GET /api/v1/notifications?unread=true&cursor&limit` | User | | Notifications with `unreadCount` |
| `POST /api/v1/notifications/read` | User | `{ "ids": ["uuid"] }` or `{ "all": true }` | `204` |
| `DELETE /api/v1/notifications/{id}` | User | | `204` |
| `GET /api/v1/preferences` | User | | Preferences |
| `PATCH /api/v1/preferences` | User | Any preference field | Updated preferences |

New notifications arrive live through Realtime (`notification.created`, own rows only).

## 13. Webhooks (Phase 8 and later)

| Endpoint | Auth | Purpose |
| --- | --- | --- |
| `POST /api/webhooks/livekit` | **Signature**, not a session | Receives LiveKit events (participant joined or left, room finished) to keep presence accurate. The signature is verified before the body is trusted. |

## 14. Change process

An endpoint's contract changes only in this file first, together with its Zod schema and tests. A breaking change to a published `/api/v1` route needs a new version once any native client exists.
