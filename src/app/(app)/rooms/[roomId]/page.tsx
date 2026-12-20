import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Users } from "lucide-react";
import { Suspense } from "react";

import { getSupabasePublicConfig, isSupabaseConfigured } from "@/config/env.public";
import { getSpotifyConfig } from "@/config/env.server";
import { EmptyState } from "@/components/ui/empty-state";
import { PageSkeleton } from "@/components/ui/skeleton";
import { JoinPublicRoom } from "@/features/live-rooms/components/join-cards";
import { LiveRoomView } from "@/features/live-rooms/components/live-room-view";
import { RoomView } from "@/features/rooms/components/room-view";
import { getAuthUser } from "@/lib/auth/session";
import { loginUrlWithNext } from "@/lib/auth/redirect";
import { parseMessageLink } from "@/lib/messaging/text";
import { parseSpotifyStatus } from "@/lib/music/spotify/status";
import { roomIds } from "@/lib/mock-data/rooms";
import { isLiveRoomId } from "@/lib/rooms/invite";
import { getRoomCommunity, loadRoomAccess } from "@/lib/rooms/queries";

type RoomPageProps = {
  params: Promise<{ roomId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Every demo room (and the "your-room" sample) is built ahead of time. Real rooms are read per visit. */
export function generateStaticParams() {
  return roomIds.map((roomId) => ({ roomId }));
}

export const metadata: Metadata = { title: "Listening room" };

export default function RoomPage({ params, searchParams }: RoomPageProps) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <RoomLoader params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function RoomLoader({ params, searchParams }: RoomPageProps) {
  const { roomId } = await params;

  if (!isLiveRoomId(roomId)) {
    if (!roomIds.includes(roomId)) notFound();
    return <RoomView roomId={roomId} />;
  }

  // A real room: who is asking decides what they see, and the database enforces it again.
  if (!isSupabaseConfigured()) notFound();
  const user = await getAuthUser();
  if (!user) redirect(loginUrlWithNext(`/rooms/${roomId}`));

  const access = await loadRoomAccess(roomId, user.id);
  if (access.kind === "none") notFound();
  if (access.kind === "unavailable") {
    return (
      <EmptyState
        icon={<Users className="size-6" />}
        title="This room could not be loaded"
        description="Try again in a moment. If it keeps happening, the rooms database update may not have been run yet."
      />
    );
  }
  if (access.kind === "joinable") return <JoinPublicRoom room={access.room} community={await getRoomCommunity(roomId)} />;

  const query = await searchParams;
  const raw = query.spotify;
  const spotifyStatus = parseSpotifyStatus(Array.isArray(raw) ? raw[0] : raw);
  const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? null;
  const messageLink = parseMessageLink({ get: (name) => first(query[name]) });
  const { url, publishableKey } = getSupabasePublicConfig();
  // The room's tags and moderators (null on a server that has not had the discovery update).
  const community = await getRoomCommunity(roomId);

  return (
    <LiveRoomView
      openSettings={first(query.settings) === "1"}
      initial={access.snapshot}
      live={{ supabaseUrl: url, publishableKey }}
      spotifyConfigured={getSpotifyConfig() !== null}
      spotifyStatus={spotifyStatus}
      messageLink={messageLink}
      community={community}
    />
  );
}
