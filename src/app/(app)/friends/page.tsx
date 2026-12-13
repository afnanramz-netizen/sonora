import type { Metadata } from "next";
import { Suspense } from "react";

import { isSupabaseConfigured } from "@/config/env.public";
import { PageSkeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { FriendsView } from "@/features/friends/components/friends-view";
import { listFriends } from "@/lib/rooms/queries";
import { Users } from "lucide-react";

export const metadata: Metadata = { title: "Friends" };

/** Your real friends. Read per visit with your own login; the database only returns your own friendships. */
export default function FriendsPage() {
  return (
    <Suspense fallback={<PageSkeleton label="Loading your friends" />}>
      <FriendsLoader />
    </Suspense>
  );
}

async function FriendsLoader() {
  const overview = isSupabaseConfigured() ? await listFriends() : null;
  if (!overview) {
    return (
      <EmptyState
        icon={<Users className="size-6" />}
        title="Friends are not available right now"
        description="SONORA could not load your friends. If this keeps happening, the friends database update may not have been run yet."
      />
    );
  }
  return <FriendsView initial={overview} />;
}
