# SONORA: API Contracts

> **PROPOSED CONTRACT.** Only `GET /api/health` exists today. Everything else is the design later phases will implement and may adjust. Treat each endpoint as "planned" until its phase is reported complete.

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

## 3. Authentication (Phase 4)

Sign-up, sign-in, password reset and OAuth start run through Supabase Auth from Server Actions. SONORA's own routes:

| Endpoint | Auth | Purpose | Class |
| --- | --- | --- | --- |
| `GET /auth/callback?code=...&next=...` | Public | Finishes email-link or OAuth sign-in: exchanges the code for a session cookie, then redirects. `next` must be a path on this site (open redirects are refused). | A |
| `GET /api/v1/auth/session` | Public | Returns `{ "data": { "user": { "id": "..." } } }` or `{ "data": { "user": null } }`. | C |
| `POST /api/v1/auth/sign-out` | User | Ends the session. Response `204`. | B |
| `DELETE /api/v1/account` | User | Deletes the account and its data. Body `{ "confirm": "DELETE" }`. Response `204`. | A |

## 4. Profiles (Phase 4)

| Endpoint | Auth | Request | Response | Notes |
| --- | --- | --- | --- | --- |
| `GET /api/v1/profiles/me` | User | | `{ id, username, displayName, avatarUrl, bio, createdAt }` | |
| `PATCH /api/v1/profiles/me` | User | Any of `{ username, displayName, bio }` | Updated profile | `409 conflict` if the username is taken. |
| `GET /api/v1/profiles/{userId}` | User | | Public profile fields | `404` if you may not see it (see RLS in `DATABASE_SCHEMA.md`). |
| `GET /api/v1/profiles/lookup?username=sam_1` | User | | `{ id, username, displayName, avatarUrl }` | Exact match only. Class D. |
| `POST /api/v1/profiles/me/avatar` | User | See "File uploads" (`purpose: "avatar"`) | | |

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

### Playlists (Phase 11)

| Endpoint | Auth | Purpose |
| --- | --- | --- |
| `POST /api/v1/playlists` | User | Create (`name`, `description?`, `roomId?`, `visibility`, `isCollaborative?`) |
| `GET /api/v1/playlists?scope=mine\|room&roomId=` | User / Member | List |
| `GET /api/v1/playlists/{id}` | Owner or Member of its room | Playlist with tracks |
| `PATCH /api/v1/playlists/{id}`, `DELETE ...` | Owner | Change or delete |
| `POST /api/v1/playlists/{id}/tracks` | Owner, or Member if collaborative | Add `{ track, afterTrackId? }` |
| `PATCH /api/v1/playlists/{id}/tracks/{trackId}` | Same | Reorder `{ afterTrackId }` |
| `DELETE /api/v1/playlists/{id}/tracks/{trackId}` | Same | Remove |

## 11. File uploads (Phase 4 for avatars, Phase 7 for attachments)

Files go **directly to Storage** with a signed URL; they never pass through the API.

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
