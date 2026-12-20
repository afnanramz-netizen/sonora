import { z } from "zod";

import { MUSIC_SOURCE_IDS } from "@/lib/music/sources/capabilities";
import { createRoomFormSchema } from "@/lib/validation/forms";

import { DEFAULT_INVITE_POLICY, ROOM_CAPACITY_DEFAULT } from "@/lib/rooms/settings";

import { uuidSchema } from "./common";
import { capacitySchema, descriptionSchema, invitePolicySchema, roomTagsSchema } from "./room-admin";

/** Creating a real room: the demo form's fields plus the music source. */
export const createLiveRoomSchema = createRoomFormSchema.extend({
  source: z.enum(MUSIC_SOURCE_IDS),
  /** Optional details. Left out, a room gets the same defaults the database uses. */
  description: descriptionSchema.optional(),
  maxMembers: capacitySchema.default(ROOM_CAPACITY_DEFAULT),
  invitePolicy: invitePolicySchema.default(DEFAULT_INVITE_POLICY),
  linksEnabled: z.boolean().default(true),
  modsCanRemove: z.boolean().default(true),
  tags: roomTagsSchema.optional(),
});

export const roomIdSchema = z.object({ roomId: uuidSchema });

export const addQueueItemSchema = z.object({
  roomId: uuidSchema,
  input: z.string().max(300),
  label: z.string().max(200).nullish(),
});

export const removeQueueItemSchema = z.object({ roomId: uuidSchema, itemId: uuidSchema });

/** The queue ran out: add this video and keep playing. `endedItemId` is the song that just finished. */
export const autoplayNextSchema = z.object({
  roomId: uuidSchema,
  expectedRevision: z.number().int().min(0),
  endedItemId: uuidSchema,
  videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
});

/** Put one song after another (or first, when afterItemId is null). */
export const moveQueueItemSchema = z.object({
  roomId: uuidSchema,
  itemId: uuidSchema,
  afterItemId: uuidSchema.nullable(),
});

export const shuffleQueueSchema = z.object({ roomId: uuidSchema });

export const joinByCodeSchema = z.object({ code: z.string().max(300) });

const commandSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("load"), itemId: uuidSchema, autoplay: z.boolean().optional() }),
  z.object({ type: z.literal("play") }),
  z.object({ type: z.literal("pause") }),
  z.object({ type: z.literal("seek"), positionMs: z.number().int().min(0).max(86_400_000) }),
  z.object({ type: z.literal("next") }),
  z.object({ type: z.literal("previous") }),
  /** The loaded song ended on someone's player. */
  z.object({ type: z.literal("advance"), itemId: uuidSchema }),
  z.object({ type: z.literal("repeat"), mode: z.enum(["off", "all", "one"]) }),
]);

export const playbackCommandSchema = z.object({
  roomId: uuidSchema,
  /** The revision the sender last saw. A stale one is refused, never merged. */
  expectedRevision: z.number().int().min(0),
  command: commandSchema,
});

export type CreateLiveRoomInput = z.input<typeof createLiveRoomSchema>;
export type CreateLiveRoomValues = z.output<typeof createLiveRoomSchema>;
