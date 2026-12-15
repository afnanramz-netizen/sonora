import { z } from "zod";

/**
 * The "Delete my account" form. Three things are asked on purpose: the password (proves the person at the
 * keyboard is the owner, not just someone with an open session), the username (a typed confirmation that
 * cannot be clicked through by accident) and a tick that says what is about to happen is understood.
 */
export const deleteAccountFormSchema = z.object({
  currentPassword: z.string().min(1, "Enter your password.").max(200, "That password is too long."),
  confirmUsername: z.string().trim().min(1, "Type your username to confirm.").max(60, "That is not your username."),
  acknowledge: z.boolean().refine((value) => value, "Tick the box to confirm you understand this cannot be undone."),
});

export type DeleteAccountForm = z.infer<typeof deleteAccountFormSchema>;

/** What "Delete my account" removes, in the words shown to the person before they confirm. Also used by the tests. */
export const DELETION_CONSEQUENCES = [
  "Your profile, picture and cover, library, playlists, friends, follows, blocks, listening record, feed items and notifications.",
  "Every message you wrote, and the files you uploaded.",
  "Every room you host, with everything in it. Its members lose the room.",
  "Your direct conversations, for both of you: what the other person wrote in them is deleted too.",
] as const;
