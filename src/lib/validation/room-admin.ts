/**
 * Inputs for room settings, roles, invitations, links and friends. Every action
 * validates again on the server, whatever the form already checked.
 */
import { z } from "zod";

import {
  INVITE_POLICIES,
  LINK_LIFETIME_MAX_HOURS,
  LINK_USES_MAX,
  LINK_USES_MIN,
  ROOM_CAPACITY_MAX,
  ROOM_CAPACITY_MIN,
  ROOM_DESCRIPTION_MAX,
} from "@/lib/rooms/settings";

import { usernameSchema, uuidSchema } from "./common";

const hasControlCharacter = (value: string) => /[\u0000-\u0009\u000b-\u001f\u007f]/.test(value);

/** Empty text means "no description". A newline is allowed; other control characters are not. */
export const descriptionSchema = z
  .string()
  .trim()
  .max(ROOM_DESCRIPTION_MAX, `Use ${ROOM_DESCRIPTION_MAX} characters or fewer.`)
  .refine((value) => !hasControlCharacter(value), "Remove special characters.")
  .transform((value) => (value.length === 0 ? null : value));

export const capacitySchema = z
  .number("Enter a number.")
  .int("Use a whole number.")
  .min(ROOM_CAPACITY_MIN, `A room needs room for at least ${ROOM_CAPACITY_MIN} people.`)
  .max(ROOM_CAPACITY_MAX, `A room holds at most ${ROOM_CAPACITY_MAX} people.`);

export const invitePolicySchema = z.enum(INVITE_POLICIES);

/** The settings a host can change after a room exists. The music source never changes. */
export const updateRoomSettingsSchema = z.object({
  roomId: uuidSchema,
  name: z.string().trim().min(3, "Give the room a name of at least 3 characters.").max(40, "Use 40 characters or fewer."),
  description: descriptionSchema,
  isPrivate: z.boolean(),
  maxMembers: capacitySchema,
  invitePolicy: invitePolicySchema,
  linksEnabled: z.boolean(),
  modsCanRemove: z.boolean(),
});

export const inviteFriendSchema = z.object({ roomId: uuidSchema, friendId: uuidSchema });
export const invitationIdSchema = z.object({ invitationId: uuidSchema });
export const respondInvitationSchema = z.object({ invitationId: uuidSchema, accept: z.boolean() });

export const createInviteLinkSchema = z.object({
  roomId: uuidSchema,
  maxUses: z.number().int().min(LINK_USES_MIN, "At least 1 use.").max(LINK_USES_MAX, `At most ${LINK_USES_MAX} uses.`),
  lifetimeHours: z.number().int().min(1, "At least 1 hour.").max(LINK_LIFETIME_MAX_HOURS, "At most 30 days."),
});
export const revokeInviteLinkSchema = z.object({ linkId: uuidSchema });
export const joinByInviteSchema = z.object({ invite: z.string().max(300) });

export const setMemberRoleSchema = z.object({
  roomId: uuidSchema,
  userId: uuidSchema,
  role: z.enum(["co_host", "member"]),
});
export const memberTargetSchema = z.object({ roomId: uuidSchema, userId: uuidSchema });

/** Friends: asked for by username, answered by request id. */
export const friendRequestSchema = z.object({ username: usernameSchema });
export const respondFriendSchema = z.object({ friendshipId: uuidSchema, accept: z.boolean() });
export const friendshipIdSchema = z.object({ friendshipId: uuidSchema });

export type UpdateRoomSettingsValues = z.input<typeof updateRoomSettingsSchema>;
export type CreateInviteLinkValues = z.input<typeof createInviteLinkSchema>;
