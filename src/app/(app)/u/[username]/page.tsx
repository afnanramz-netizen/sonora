import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { UserRound } from "lucide-react";

import { EmptyState } from "@/components/ui/empty-state";
import { PageSkeleton } from "@/components/ui/skeleton";
import { ProfileScreen } from "@/features/social/components/profile-screen";
import { requireViewer } from "@/lib/auth/session";
import { parseUsernameParam } from "@/lib/social/public-profile";
import { loadProfile } from "@/lib/social/queries";

type ProfilePageProps = { params: Promise<{ username: string }> };

// The page name stays generic on purpose: the person's name is read only after the
// database has decided whether this visitor may see it.
export const metadata: Metadata = { title: "Profile" };

export default function PublicProfilePage({ params }: ProfilePageProps) {
  return (
    <Suspense fallback={<PageSkeleton label="Opening the profile" />}>
      <Loader params={params} />
    </Suspense>
  );
}

async function Loader({ params }: ProfilePageProps) {
  const { username: raw } = await params;
  const username = parseUsernameParam(raw);
  if (!username) notFound();

  await requireViewer(`/u/${username}`);
  const loaded = await loadProfile(username);

  if (loaded.status === "not_found") notFound();
  if (loaded.status === "rate_limited") {
    return <EmptyState icon={<UserRound className="size-6" />} title="Slow down a moment" description="You opened profiles very fast. Wait a few seconds and reload." />;
  }
  if (loaded.status === "unavailable") {
    return <EmptyState icon={<UserRound className="size-6" />} title="Profiles are not available yet" description="This part of SONORA needs an update on the server first. Nothing is wrong with your account." />;
  }
  if (!loaded.data.limited && loaded.data.relationship === "self") redirect("/profile");
  return <ProfileScreen profile={loaded.data} />;
}
