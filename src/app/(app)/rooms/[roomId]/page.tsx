import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageSkeleton } from "@/components/ui/skeleton";
import { RoomView } from "@/features/rooms/components/room-view";
import { roomIds } from "@/lib/mock-data/rooms";

type RoomPageProps = { params: Promise<{ roomId: string }> };

/** Every demo room (and the "your-room" sample) is built ahead of time. */
export function generateStaticParams() {
  return roomIds.map((roomId) => ({ roomId }));
}

export const metadata: Metadata = { title: "Listening room" };

export default function RoomPage({ params }: RoomPageProps) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <RoomLoader params={params} />
    </Suspense>
  );
}

async function RoomLoader({ params }: RoomPageProps) {
  const { roomId } = await params;
  if (!roomIds.includes(roomId)) notFound();
  return <RoomView roomId={roomId} />;
}
