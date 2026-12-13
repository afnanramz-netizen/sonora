import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageSkeleton } from "@/components/ui/skeleton";
import { JoinWithInvite } from "@/features/live-rooms/components/join-cards";
import { hashInviteToken } from "@/lib/rooms/invite-secret";
import { parseInvite } from "@/lib/rooms/invite-token";
import { peekInviteLink } from "@/lib/rooms/queries";

export const metadata: Metadata = { title: "Room invitation", robots: { index: false, follow: false } };

/**
 * /rooms/join/<token>: where an invitation link lands. Signed-out visitors are sent
 * to sign in first and brought back here. Opening the link never joins by itself,
 * so a link seen in a preview or a chat cannot add anyone to a room; the person
 * sees what the room is and confirms. The address can carry a secret, so the page
 * is never indexed, and the site's Referrer-Policy header gives other sites only
 * the origin, never this address.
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
  const invite = parseInvite(code);
  if (!invite) notFound();

  if (invite.kind === "legacy") return <JoinWithInvite secret={invite.code} preview={null} />;

  // A token the database does not know gets the same "not found" as a made-up address.
  const preview = await peekInviteLink(hashInviteToken(invite.token));
  if (!preview) notFound();
  return <JoinWithInvite secret={invite.token} preview={preview} />;
}
