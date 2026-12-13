import type { Metadata } from "next";
import { Suspense } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { LiveRoomsSection } from "@/features/live-rooms/components/live-rooms-section";
import { RoomsView } from "@/features/rooms/components/rooms-view";

export const metadata: Metadata = { title: "Rooms" };

/** Real rooms (read from the database for the signed-in person) above the demo rooms. */
export default function RoomsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <RoomsView
      live={
        <Suspense fallback={<Skeleton className="h-40 w-full" />}>
          <LiveRoomsSection searchParams={searchParams} />
        </Suspense>
      }
    />
  );
}
