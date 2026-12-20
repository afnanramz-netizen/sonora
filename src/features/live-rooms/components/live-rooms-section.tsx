import { Lock, Users } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { GlassCard } from "@/components/ui/glass-card";
import { getAuthUser } from "@/lib/auth/session";
import { parseDiscoverParams } from "@/lib/rooms/discover-params";
import { discoverRooms, listMyInvitations, listMyRooms } from "@/lib/rooms/queries";
import type { LiveRoomSummary } from "@/lib/rooms/types";
import { roleLabel } from "@/types/rooms";

import { DiscoverRooms } from "./discover-rooms";
import { InvitationsInbox } from "./invitations-inbox";
import { JoinByCodeForm } from "./join-cards";
import { RoomCardMenu } from "./room-card-menu";
import { RoomCover } from "./room-cover";
import { SourceBadge } from "./source-badge";

function MyRoomCard({ room }: { room: LiveRoomSummary }) {
  return (
    <li className="relative has-[[aria-expanded=true]]:z-30">
      <GlassCard interactive className="flex h-full gap-3.5 p-3 pr-12">
      <RoomCover roomId={room.id} coverUrl={room.coverUrl ?? null} className="size-20 shrink-0 rounded-control" iconClassName="size-6" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <SourceBadge source={room.source} />
          {room.isPrivate ? (
            <Badge tone="neutral">
              <Lock className="size-3" aria-hidden="true" /> Private
            </Badge>
          ) : null}
          {room.status === "closed" ? <Badge tone="pending">Closed</Badge> : null}
        </div>
        <h3 className="mt-2 truncate text-base leading-tight font-bold text-ink">
          {/* One link per card; it stretches over the whole card. */}
          <Link href={`/rooms/${room.id}`} className="after:absolute after:inset-0 after:content-['']">
            {room.name}
          </Link>
        </h3>
        <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-muted">
          <Users className="size-3.5" aria-hidden="true" />
          {room.role ? (room.role === "host" ? "You host this room" : `You are a ${roleLabel(room.role).toLowerCase()}`) : "Member"}
        </p>
      </div>
      </GlassCard>
      <RoomCardMenu roomId={room.id} roomName={room.name} isHost={room.role === "host"} isPrivate={room.isPrivate} />
    </li>
  );
}

/** Real rooms: invitations waiting for the viewer, the rooms they are in, a box for invitation links, and public rooms to discover. */
export async function LiveRoomsSection({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getAuthUser();
  if (!user) return null;

  const query = await searchParams;
  const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
  const params = parseDiscoverParams({ get: (name) => first(query[name]) ?? null });

  const [mine, invitations, discovered] = await Promise.all([listMyRooms(user.id), listMyInvitations(), discoverRooms(params)]);

  return (
    <div className="space-y-10">
      <InvitationsInbox initial={invitations ?? []} />

      <section aria-labelledby="my-rooms-heading">
        <h2 id="my-rooms-heading" className="font-display text-3xl text-ink">
          Your rooms
        </h2>
        {mine === null ? (
          <p className="mt-3 max-w-xl text-sm leading-6 text-danger" role="alert">
            Your rooms could not be loaded. Reload the page in a moment. If it keeps happening, the rooms database update may not have been run yet.
          </p>
        ) : mine.length === 0 ? (
          <p className="mt-3 max-w-xl text-sm leading-6 text-ink-muted">
            You are not in any rooms yet. Create one, accept an invitation, or join a public room below.
          </p>
        ) : (
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {mine.map((room) => (
              <MyRoomCard key={room.id} room={room} />
            ))}
          </ul>
        )}
      </section>

      <GlassCard padded>
        <JoinByCodeForm />
      </GlassCard>

      <DiscoverRooms initial={discovered} initialParams={params} viewerId={user.id} />
    </div>
  );
}
