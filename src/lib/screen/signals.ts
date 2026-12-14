/**
 * The messages the presenter and a viewer send each other to set up one
 * connection.
 *
 * They travel through send_screen_signal() in the database, which stamps WHO
 * sent them (`from`, `presenterSession`), checks that exactly one of the two is
 * the presenter, checks the direction and the size. What arrives in `data` came
 * from another person's browser, so it is validated again here before it is
 * allowed near a peer connection. The SDP and candidate shapes are the same ones
 * voice uses (src/lib/voice/signals.ts).
 */
import { z } from "zod";

import { MAX_CANDIDATES_PER_SIGNAL } from "@/lib/voice/constants";
import { candidateSchema, linkSchema, newLinkId, sessionDescription } from "@/lib/voice/signals";

export const SCREEN_SIGNAL_KINDS = ["watch", "unwatch", "offer", "answer", "candidates", "hangup"] as const;
export type ScreenSignalKind = (typeof SCREEN_SIGNAL_KINDS)[number];

const envelope = {
  /** Set by the database from the sender's login. */
  from: z.uuid(),
  /** The session of the share that was current when this was sent: a message for an older share is ignored. */
  presenterSession: z.uuid(),
};

export const incomingScreenSignalSchema = z.discriminatedUnion("kind", [
  z.object({ ...envelope, kind: z.literal("watch"), data: z.object({ link: linkSchema }) }),
  z.object({ ...envelope, kind: z.literal("unwatch"), data: z.object({ link: linkSchema }) }),
  z.object({ ...envelope, kind: z.literal("offer"), data: sessionDescription("offer") }),
  z.object({ ...envelope, kind: z.literal("answer"), data: sessionDescription("answer") }),
  z.object({ ...envelope, kind: z.literal("candidates"), data: z.array(candidateSchema).min(1).max(MAX_CANDIDATES_PER_SIGNAL) }),
  z.object({ ...envelope, kind: z.literal("hangup"), data: z.object({ link: linkSchema, reason: z.string().max(40).optional() }) }),
]);

export type IncomingScreenSignal = z.infer<typeof incomingScreenSignalSchema>;

/** A received message, or null when it is not a well-formed signal (it is then dropped). */
export function parseIncomingScreenSignal(raw: unknown): IncomingScreenSignal | null {
  const result = incomingScreenSignalSchema.safeParse(raw);
  return result.success ? result.data : null;
}

/** What this browser sends (the database adds the sender). */
export type OutgoingScreenSignal =
  | { kind: "watch"; data: { link: string } }
  | { kind: "unwatch"; data: { link: string } }
  | { kind: "offer"; data: { link: string; type: "offer"; sdp: string } }
  | { kind: "answer"; data: { link: string; type: "answer"; sdp: string } }
  | { kind: "candidates"; data: { link: string; candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null; usernameFragment?: string | null }[] }
  | { kind: "hangup"; data: { link: string; reason?: string } };

export { newLinkId };
