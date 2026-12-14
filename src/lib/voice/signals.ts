/**
 * The messages two people in voice send each other to set up a connection.
 *
 * They travel through send_voice_signal() in the database, which stamps WHO sent
 * them (`from`, `fromSession`) and checks the shape and size. What arrives in
 * `data` came from another person's browser, so it is validated again here
 * before it is allowed near a peer connection: kind by kind, with length limits.
 */
import { z } from "zod";

import { MAX_CANDIDATES_PER_SIGNAL } from "./constants";

export const SIGNAL_KINDS = ["offer", "answer", "candidates", "hangup"] as const;
export type SignalKind = (typeof SIGNAL_KINDS)[number];

/** Names one connection attempt between two people, so late messages from an older attempt are ignored. */
export const linkSchema = z
  .string()
  .min(8)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/);

export const sdpSchema = z.string().min(1).max(12_000);

export const sessionDescription = (type: "offer" | "answer") =>
  z.object({ link: linkSchema, type: z.literal(type), sdp: sdpSchema });

export const candidateSchema = z.object({
  link: linkSchema,
  candidate: z.string().max(1_000),
  sdpMid: z.string().max(64).nullable().optional(),
  sdpMLineIndex: z.number().int().min(0).max(255).nullable().optional(),
  usernameFragment: z.string().max(64).nullable().optional(),
});

const envelope = {
  /** Set by the database from the sender's login. */
  from: z.uuid(),
  /** The sender's voice session when it was sent. */
  fromSession: z.uuid(),
  /** The receiver's voice session when it was sent. */
  toSession: z.uuid(),
};

export const incomingSignalSchema = z.discriminatedUnion("kind", [
  z.object({ ...envelope, kind: z.literal("offer"), data: sessionDescription("offer") }),
  z.object({ ...envelope, kind: z.literal("answer"), data: sessionDescription("answer") }),
  z.object({ ...envelope, kind: z.literal("candidates"), data: z.array(candidateSchema).min(1).max(MAX_CANDIDATES_PER_SIGNAL) }),
  z.object({ ...envelope, kind: z.literal("hangup"), data: z.object({ link: linkSchema, reason: z.string().max(40).optional() }) }),
]);

export type IncomingSignal = z.infer<typeof incomingSignalSchema>;

/** A received message, or null when it is not a well-formed signal (it is then dropped). */
export function parseIncomingSignal(raw: unknown): IncomingSignal | null {
  const result = incomingSignalSchema.safeParse(raw);
  return result.success ? result.data : null;
}

/** What this browser sends (the database adds the sender). */
export type OutgoingSignal =
  | { kind: "offer"; data: { link: string; type: "offer"; sdp: string } }
  | { kind: "answer"; data: { link: string; type: "answer"; sdp: string } }
  | { kind: "candidates"; data: { link: string; candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null; usernameFragment?: string | null }[] }
  | { kind: "hangup"; data: { link: string; reason?: string } };

/** A fresh, hard-to-guess name for one connection attempt. */
export function newLinkId(random: () => string = () => crypto.randomUUID()): string {
  return random().replace(/-/g, "").slice(0, 16);
}
