import type { RoomIdentity, ScenePerson } from "../types";

/** The little the stage needs to know about a member (a subset of the room page's own member list). */
export interface StageMember {
  readonly userId: string;
  readonly role: "host" | "co_host" | "member";
  readonly username: string;
  readonly displayName: string;
  readonly avatarUrl: string | null;
  readonly joinedAt: string;
}

const RANK = { host: 0, co_host: 1, member: 2 } as const;
const RELATION = { host: "host", co_host: "moderator", member: "member" } as const;

/**
 * Who stands in the room's 3D scene. Only real members are ever returned. While the live connection is up,
 * only the people who are here now are drawn; while it is down nobody's presence is known, so members are
 * shown without any claim about being here. Host first, then co-hosts, then by who joined first.
 */
export function stagePeople(members: readonly StageMember[], onlineIds: ReadonlySet<string>, presenceLive: boolean, limit: number): ScenePerson[] {
  return members
    .filter((member) => !presenceLive || onlineIds.has(member.userId))
    .slice()
    .sort((a, b) => RANK[a.role] - RANK[b.role] || a.joinedAt.localeCompare(b.joinedAt))
    .slice(0, limit)
    .map((member) => ({
      id: member.userId,
      name: member.displayName,
      username: member.username,
      avatarUrl: member.avatarUrl,
      relation: RELATION[member.role],
      online: presenceLive ? true : null,
    }));
}

/**
 * Whether the room's music is playing, for the scene: true or false for a room with shared playback, and null
 * where there is none to show (each Spotify listener plays on their own account, and Spotify's rules forbid tying
 * its recordings to visuals). Unknown while the live connection is down: then nothing is animated as "playing".
 */
export function stagePlaying(source: string, playback: { status: "playing" | "paused"; queueItemId: string | null } | null, connectionLive: boolean): boolean | null {
  if (source !== "youtube") return null;
  if (!playback || playback.queueItemId === null) return false;
  return connectionLive && playback.status === "playing";
}

export const STAGE_ROLE_LABEL: Record<NonNullable<ScenePerson["relation"]>, string> = { host: "Host", moderator: "Co-host", member: "Member", friend: "Friend" };

export type { RoomIdentity };
