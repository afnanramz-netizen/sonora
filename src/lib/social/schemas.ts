import { z } from "zod";

export const userIdSchema = z.object({ userId: z.string().uuid() });
export const followListSchema = z.object({ kind: z.enum(["followers", "following"]) });
