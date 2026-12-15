import type { Metadata } from "next";
import { Suspense } from "react";
import { UserRound } from "lucide-react";

import { EmptyState } from "@/components/ui/empty-state";
import { PageSkeleton } from "@/components/ui/skeleton";
import { ProfileScreen } from "@/features/social/components/profile-screen";
import { requireViewer } from "@/lib/auth/session";
import { loadProfile } from "@/lib/social/queries";
import type { FullProfile } from "@/lib/social/types";

export const metadata: Metadata = { title: "Profile" };

export default function ProfilePage() {
  return (
    <Suspense fallback={<PageSkeleton label="Opening your profile" />}>
      <OwnProfile />
    </Suspense>
  );
}

/**
 * Your own profile. Read through the same database function as everyone else's, so
 * what you see is exactly what the profile holds. If the social update has not been
 * run on this server yet, your own details are still shown, plainly marked.
 */
async function OwnProfile() {
  const viewer = await requireViewer("/profile");
  const loaded = await loadProfile(viewer.profile.username);

  if (loaded.status === "ok") return <ProfileScreen profile={loaded.data} />;
  if (loaded.status === "rate_limited") {
    return <EmptyState icon={<UserRound className="size-6" />} title="Slow down a moment" description="You opened profiles very fast. Wait a few seconds and reload." />;
  }

  const own: FullProfile = {
    limited: false,
    id: viewer.profile.id,
    username: viewer.profile.username,
    displayName: viewer.profile.displayName,
    avatarUrl: viewer.profile.avatarUrl,
    coverUrl: null,
    bio: viewer.profile.bio,
    favoriteGenres: viewer.profile.favoriteGenres,
    listeningInterests: viewer.profile.listeningInterests,
    createdAt: viewer.profile.createdAt,
    relationship: "self",
    friendshipId: null,
    following: false,
    followedBy: false,
    canFollow: false,
    counts: { friends: 0, followers: 0, following: 0 },
    mutual: { count: 0, people: [] },
    artistIds: null,
    recent: null,
    achievements: null,
    achievementCount: null,
    privacy: null,
  };
  return <ProfileScreen profile={own} degraded />;
}
