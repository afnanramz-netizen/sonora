"use client";

import { useLocalStorageState } from "@/hooks/use-local-storage";
import { myProfile } from "@/lib/mock-data/users";

/**
 * The demo profile you can edit on the Profile and Settings pages. It lives in
 * this browser only (localStorage) and is shared by the sidebar, header and
 * pages so an edit shows up everywhere. There are no accounts in Phase 2.
 */
export interface DemoProfile {
  name: string;
  username: string;
  bio: string;
}

export const defaultDemoProfile: DemoProfile = {
  name: myProfile.name,
  username: myProfile.username,
  bio: myProfile.bio,
};

export const DEMO_PROFILE_KEY = "sonora-demo-profile";

export function isDemoProfile(value: unknown): value is DemoProfile {
  if (typeof value !== "object" || value === null) return false;
  const profile = value as Record<string, unknown>;
  return (
    typeof profile.name === "string" &&
    profile.name.length > 0 &&
    profile.name.length <= 40 &&
    typeof profile.username === "string" &&
    /^[a-z0-9_]{3,24}$/.test(profile.username) &&
    typeof profile.bio === "string" &&
    profile.bio.length <= 160
  );
}

export function useDemoProfile() {
  const [profile, setProfile] = useLocalStorageState(
    DEMO_PROFILE_KEY,
    defaultDemoProfile,
    isDemoProfile,
  );
  return { profile, setProfile, hue: myProfile.hue };
}
