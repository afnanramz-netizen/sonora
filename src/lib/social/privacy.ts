import { z } from "zod";

import { PROFILE_VISIBILITIES, SECTION_VISIBILITIES, type PrivacySettings, type ProfileVisibility, type SectionVisibility } from "./types";

export const privacyInputSchema = z.object({
  profileVisibility: z.enum(PROFILE_VISIBILITIES),
  artistsVisibility: z.enum(SECTION_VISIBILITIES),
  historyVisibility: z.enum(SECTION_VISIBILITIES),
  /** Left out (or null) when the server has not had the achievements update: the database then keeps its value. */
  achievementsVisibility: z.enum(SECTION_VISIBILITIES).nullish(),
  /** Left out (or null) when the server has not had the feed update. */
  activityVisibility: z.enum(SECTION_VISIBILITIES).nullish(),
});

/** What the database returns for get_my_privacy and set_my_privacy. */
const privacyRowSchema = z.object({
  profile_visibility: z.enum(PROFILE_VISIBILITIES),
  artists_visibility: z.enum(SECTION_VISIBILITIES),
  history_visibility: z.enum(SECTION_VISIBILITIES),
  achievements_visibility: z.enum(SECTION_VISIBILITIES).optional(),
  activity_visibility: z.enum(SECTION_VISIBILITIES).optional(),
});

export function parsePrivacy(raw: unknown): PrivacySettings | null {
  const parsed = privacyRowSchema.safeParse(raw);
  if (!parsed.success) return null;
  return {
    profileVisibility: parsed.data.profile_visibility,
    artistsVisibility: parsed.data.artists_visibility,
    historyVisibility: parsed.data.history_visibility,
    achievementsVisibility: parsed.data.achievements_visibility ?? null,
    activityVisibility: parsed.data.activity_visibility ?? null,
  };
}

export const PRIVATE_DEFAULTS: PrivacySettings = { profileVisibility: "friends", artistsVisibility: "friends", historyVisibility: "nobody", achievementsVisibility: "friends", activityVisibility: "friends" };

export const PROFILE_VISIBILITY_LABEL: Record<ProfileVisibility, { label: string; description: string }> = {
  everyone: { label: "Everyone", description: "Any SONORA member can open your profile and follow you." },
  friends: { label: "Friends only", description: "Only your friends can open your profile. Nobody can follow you." },
  private: { label: "Only me", description: "Others see just your name and picture." },
};

export const SECTION_VISIBILITY_LABEL: Record<SectionVisibility, string> = {
  everyone: "Everyone who can open my profile",
  friends: "My friends",
  nobody: "Only me",
};

/** A short phrase for a profile's reach, used on your own profile page. */
export function describeReach(settings: PrivacySettings): string {
  if (settings.profileVisibility === "everyone") return "Public: any member can open it and follow you";
  if (settings.profileVisibility === "friends") return "Friends only";
  return "Only you";
}

/** Switching away from Everyone removes followers who are not friends: say so before it happens. */
export function losesFollowers(from: ProfileVisibility, to: ProfileVisibility): boolean {
  return from === "everyone" && to !== "everyone";
}
