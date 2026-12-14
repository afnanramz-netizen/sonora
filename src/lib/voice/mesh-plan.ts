/**
 * Pure planning for the full mesh: who connects to whom, who makes the offer, how
 * long to wait before trying again, and what to tell the person about the state
 * of all their connections. No browser objects: the engine feeds it facts and
 * carries out the answer.
 */
import { RECONNECT_DELAYS_MS } from "./constants";

export interface VoicePeer {
  readonly userId: string;
  /** The voice session of that person (changes when they rejoin or open a second tab). */
  readonly sessionId: string;
}

export interface MeshPlanInput {
  readonly me: VoicePeer;
  /** Everyone currently in voice, as the database lists them (including me). */
  readonly participants: readonly VoicePeer[];
  /** The connections that exist, by the other person's user id, with the session each was built for. */
  readonly links: ReadonlyMap<string, { readonly sessionId: string }>;
}

export interface MeshPlan {
  /** Another tab took over my seat, or my session was dropped: I must leave voice. */
  readonly displaced: boolean;
  /** Connections to start (or restart: they are listed under `close` too when the session changed). */
  readonly open: readonly VoicePeer[];
  readonly close: readonly { readonly userId: string; readonly reason: "left" | "rejoined" }[];
}

/**
 * The person with the smaller user id always makes the offer, so two people can
 * never offer to each other at the same moment (no "glare" to untangle).
 */
export function isOfferer(myUserId: string, theirUserId: string): boolean {
  return myUserId < theirUserId;
}

export function planMesh({ me, participants, links }: MeshPlanInput): MeshPlan {
  const mine = participants.find((p) => p.userId === me.userId);
  if (!mine || mine.sessionId !== me.sessionId) {
    return { displaced: true, open: [], close: [...links.keys()].map((userId) => ({ userId, reason: "left" as const })) };
  }

  const others = participants.filter((p) => p.userId !== me.userId);
  const open: VoicePeer[] = [];
  const close: { userId: string; reason: "left" | "rejoined" }[] = [];

  for (const other of others) {
    const link = links.get(other.userId);
    if (!link) {
      open.push(other);
    } else if (link.sessionId !== other.sessionId) {
      // They rejoined (or came from another tab): the old connection is dead, build a new one.
      close.push({ userId: other.userId, reason: "rejoined" });
      open.push(other);
    }
  }
  const stillHere = new Set(others.map((p) => p.userId));
  for (const userId of links.keys()) {
    if (!stillHere.has(userId)) close.push({ userId, reason: "left" });
  }
  return { displaced: false, open, close };
}

/** How long to wait before the nth retry (0 = first), or null once the tries are used up. */
export function reconnectDelay(attempt: number): number | null {
  if (!Number.isInteger(attempt) || attempt < 0) return null;
  return RECONNECT_DELAYS_MS[attempt] ?? null;
}

export type PeerStatus = "connecting" | "connected" | "reconnecting" | "failed";

export type VoiceConnectionSummary =
  /** Nobody else is in voice. */
  | "alone"
  /** Everyone is connected. */
  | "connected"
  /** Still setting up, or recovering, and nobody has failed for good. */
  | "connecting"
  /** Some are connected, some failed for good. */
  | "partial"
  /** Others are in voice but none of them could be reached. */
  | "failed";

export function summarizeConnections(statuses: readonly PeerStatus[]): VoiceConnectionSummary {
  if (statuses.length === 0) return "alone";
  const connected = statuses.filter((s) => s === "connected").length;
  const failed = statuses.filter((s) => s === "failed").length;
  if (connected === statuses.length) return "connected";
  if (failed === statuses.length) return "failed";
  if (failed > 0) return "partial";
  return "connecting";
}
