import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageSkeleton } from "@/components/ui/skeleton";
import { JoinWithInvite } from "@/features/live-rooms/components/join-cards";
import { parseInviteCode } from "@/lib/rooms/invite";

export const metadata: Metadata = { title: "Room invitation" };

/**
 * /rooms/join/<code>: where an invite link lands. Signed-out visitors are sent
 * to sign in first and brought back here. Opening the link never joins by
 * itself, so a link seen in a preview or a chat cannot add anyone to a room.
 */
export default function JoinRoomPage({ params }: { params: Promise<{ code: string }> }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <InviteLoader params={params} />
    </Suspense>
  );
}

async function InviteLoader({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const valid = parseInviteCode(code);
  if (!valid) notFound();
  return <JoinWithInvite code={valid} />;
}
