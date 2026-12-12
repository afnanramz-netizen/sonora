/**
 * What a participant's LiveKit access token may do. This is a plain
 * description of the grant; the token itself is signed on the server
 * (Phase 8) and the LiveKit SDK is not installed yet.
 *
 * Design rules, each covered by a unit test:
 *  - The token is limited to one room and can subscribe (listen) in it.
 *  - Publishing is limited to an EXPLICIT list of sources. An empty or missing
 *    list is not safe to rely on, so we never produce one while publishing is on.
 *  - Tokens never carry admin rights. Hosts moderate through our server, which
 *    calls LiveKit with the API key after checking the host's role.
 *  - Chat and playback state travel through Supabase, so LiveKit data
 *    messages are switched off.
 *
 * The field and source names follow LiveKit's documented grant format; they
 * must be re-checked against the installed SDK when it is added.
 */
import type { RoomRole } from "@/types/rooms";

export const LIVEKIT_TRACK_SOURCES = [
  "microphone",
  "camera",
  "screen_share",
  "screen_share_audio",
] as const;

export type LiveKitTrackSource = (typeof LIVEKIT_TRACK_SOURCES)[number];

/** Short-lived on purpose. A token is only needed to join; to be tuned in Phase 8. */
export const LIVEKIT_TOKEN_TTL_SECONDS = 15 * 60;

export interface MediaPermissions {
  readonly canSpeak: boolean;
  readonly canShareScreen: boolean;
}

/** Room-level settings the host controls. */
export interface RoomMediaPolicy {
  readonly membersCanShareScreen: boolean;
}

export interface LiveKitGrantSpec {
  readonly roomJoin: true;
  readonly room: string;
  readonly canSubscribe: true;
  readonly canPublish: boolean;
  readonly canPublishSources: readonly LiveKitTrackSource[];
  readonly canPublishData: false;
  readonly canUpdateOwnMetadata: false;
}

/**
 * Works out what someone may do. The host always can. Co-hosts and members
 * start from their role's defaults and can be restricted per person
 * (for example muted) through `restrictions`.
 */
export function resolveMediaPermissions(
  role: RoomRole,
  policy: RoomMediaPolicy,
  restrictions: Partial<MediaPermissions> = {},
): MediaPermissions {
  if (role === "host") return { canSpeak: true, canShareScreen: true };

  const defaults: MediaPermissions = {
    canSpeak: true,
    canShareScreen: role === "co_host" || policy.membersCanShareScreen,
  };
  return {
    canSpeak: defaults.canSpeak && (restrictions.canSpeak ?? true),
    canShareScreen: defaults.canShareScreen && (restrictions.canShareScreen ?? true),
  };
}

export function buildLiveKitGrant(
  roomName: string,
  permissions: MediaPermissions,
): LiveKitGrantSpec {
  const sources: LiveKitTrackSource[] = [];
  if (permissions.canSpeak) sources.push("microphone");
  if (permissions.canShareScreen) sources.push("screen_share", "screen_share_audio");

  return {
    roomJoin: true,
    room: roomName,
    canSubscribe: true,
    canPublish: sources.length > 0,
    canPublishSources: sources,
    canPublishData: false,
    canUpdateOwnMetadata: false,
  };
}
