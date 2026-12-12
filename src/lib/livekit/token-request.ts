import { z } from "zod";

import { uuidSchema } from "@/lib/validation/common";

/**
 * Body of the "give me a LiveKit token" request. The browser may name only
 * the room. Identity, role and permissions are decided by the server from the
 * signed-in session and the database. strictObject rejects any extra field,
 * so a client that tries to send its own `role` or `identity` gets an error
 * instead of being silently ignored.
 */
export const livekitTokenRequestSchema = z.strictObject({
  roomId: uuidSchema,
});

export type LiveKitTokenRequest = z.infer<typeof livekitTokenRequestSchema>;
