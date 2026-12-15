import { Newspaper } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { PageSkeleton } from "@/components/ui/skeleton";
import { FeedView } from "@/features/feed/components/feed-view";
import { requireViewer } from "@/lib/auth/session";
import { loadFeed, loadListeningNow } from "@/lib/feed/queries";

export const metadata: Metadata = { title: "Feed" };

export default function FeedPage() {
  return (
    <Suspense fallback={<PageSkeleton label="Opening your feed" />}>
      <Loader />
    </Suspense>
  );
}

/**
 * What your friends and the people you follow are doing in public rooms. The
 * database decides what you may see (privacy choices, blocks, room privacy); this
 * page only asks. If the server has not had the update yet, it says so and nothing
 * else is affected.
 */
async function Loader() {
  const viewer = await requireViewer("/feed");
  const [first, now] = await Promise.all([loadFeed("all", null), loadListeningNow()]);

  return (
    <div>
      <PageHeader title="Feed" description="What your friends and the people you follow are doing in public rooms." />
      {first.status === "ok" ? (
        <FeedView viewerId={viewer.id} initial={first.data} listening={now.status === "ok" ? now.data : []} />
      ) : (
        <EmptyState
          className="mt-8"
          icon={<Newspaper className="size-6" />}
          title={first.status === "rate_limited" ? "Slow down a little" : "The feed is not available yet"}
          description={
            first.status === "rate_limited"
              ? "You opened this very quickly. Wait a moment and reload the page."
              : first.notSetUp
                ? "This part of SONORA needs an update on the server first. Nothing is wrong with your account."
                : "The feed could not be loaded. Try again in a moment."
          }
        />
      )}
    </div>
  );
}
