import { UserRoundSearch } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { PageSkeleton } from "@/components/ui/skeleton";
import { PeopleView } from "@/features/discovery/components/people-view";
import { requireViewer } from "@/lib/auth/session";
import { loadOwnGenres, loadPeople } from "@/lib/people/queries";

export const metadata: Metadata = { title: "People" };

export default function PeoplePage() {
  return (
    <Suspense fallback={<PageSkeleton label="Finding people" />}>
      <Loader />
    </Suspense>
  );
}

/**
 * People you may like. The database decides who may be shown (only people who made
 * their profile public, and never anyone blocked) and why; this page only asks. If
 * the server has not had the update yet, the page says so and nothing else is affected.
 */
async function Loader() {
  const viewer = await requireViewer("/people");
  const [first, genres] = await Promise.all([loadPeople({ query: null, genre: null, page: 1 }), loadOwnGenres(viewer.id)]);

  return (
    <div>
      <PageHeader title="People" description="Find people with music in common. Everyone you see chose to be found, and every suggestion says why." />
      {first.status === "ok" ? (
        <PeopleView initial={first.data} ownGenres={genres} />
      ) : (
        <EmptyState
          className="mt-8"
          icon={<UserRoundSearch className="size-6" />}
          title={first.status === "rate_limited" ? "Slow down a little" : "People are not available yet"}
          description={
            first.status === "rate_limited"
              ? "You opened this very quickly. Wait a moment and reload the page."
              : first.notSetUp
                ? "This part of SONORA needs an update on the server first. Nothing is wrong with your account."
                : "People could not be loaded. Try again in a moment."
          }
        />
      )}
    </div>
  );
}
