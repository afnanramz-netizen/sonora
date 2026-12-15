import Link from "next/link";

import { Avatar } from "@/components/ui/avatar";
import { GlassCard } from "@/components/ui/glass-card";
import { RelativeTime } from "@/components/ui/relative-time";
import { SectionHeading } from "@/components/ui/section-heading";
import { Skeleton } from "@/components/ui/skeleton";
import { loadFeed } from "@/lib/feed/queries";
import { hueFromId } from "@/lib/profiles/profile";

import { Sentence } from "./activity-card";

/** The Home page's "Recent activity": the five newest items of your real feed, replacing the old sample list. */
export async function HomeActivity({ viewerId }: { viewerId: string }) {
  const loaded = await loadFeed("all", null, 5);
  return (
    <GlassCard as="section" aria-labelledby="activity-heading" padded>
      <SectionHeading id="activity-heading" title="Recent activity" href="/feed" linkLabel="Feed" />
      {loaded.status !== "ok" ? (
        <p className="mt-4 text-sm leading-6 text-ink-muted">
          {loaded.status === "rate_limited" ? "Slow down a little, then reload." : loaded.notSetUp ? "Activity is not available yet on this server." : "Activity could not be loaded."}
        </p>
      ) : loaded.data.items.length === 0 ? (
        <p className="mt-4 text-sm leading-6 text-ink-muted">
          Nothing yet. When you or your friends open or join public rooms or unlock achievements, it shows here.{" "}
          <Link href="/feed" className="font-semibold text-accent-text hover:underline">
            Open the feed
          </Link>
        </p>
      ) : (
        <ul className="mt-4 space-y-4">
          {loaded.data.items.map((item) => (
            <li key={item.id} className="flex items-start gap-3">
              <Avatar name={item.actor.displayName} hue={hueFromId(item.actor.id)} src={item.actor.avatarUrl} size="sm" />
              <div className="min-w-0">
                <Sentence item={item} viewerId={viewerId} />
                <p className="text-xs text-ink-faint">
                  <RelativeTime iso={item.createdAt} />
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </GlassCard>
  );
}

export function HomeActivitySkeleton() {
  return (
    <GlassCard as="section" aria-busy="true" padded>
      <span className="sr-only" role="status">
        Loading recent activity
      </span>
      <Skeleton className="h-6 w-40" />
      <div className="mt-4 space-y-4">
        {[0, 1, 2].map((n) => (
          <div key={n} className="flex items-start gap-3">
            <Skeleton className="size-8 rounded-full" />
            <Skeleton className="h-10 flex-1" />
          </div>
        ))}
      </div>
    </GlassCard>
  );
}
