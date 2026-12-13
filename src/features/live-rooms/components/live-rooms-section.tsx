import { Lock, Users } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { GlassCard } from "@/components/ui/glass-card";
import { getAuthUser } from "@/lib/auth/session";
import { listMyRooms, listOpenRooms } from "@/lib/rooms/queries";
import type { LiveRoomSummary } from "@/lib/rooms/types";

import { JoinByCodeForm } from "./join-cards";
import { SourceBadge } from "./source-badge";

function LiveRoomCard({ room }: { room: LiveRoomSummary }) {
  return (
    <GlassCard as="li" interactive className="relative p-4">
      <div className="flex flex-wrap items-center gap-2">
        <SourceBadge source={room.source} />
        <Badge tone="neutral">{room.category}</Badge>
        {room.isPrivate ? (
          <Badge tone="neutral">
            <Lock className="size-3" aria-hidden="true" /> Private
          </Badge>
        ) : null}
      </div>
      <h3 className="mt-3 text-lg leading-tight font-bold text-ink">
        {/* One link per card; it stretches over the whole card. */}
        <Link href={`/rooms/${room.id}`} className="after:absolute after:inset-0 after:content-['']">
          {room.name}
        </Link>
      </h3>
      <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-muted">
        <Users className="size-3.5" aria-hidden="true" />
        {room.memberCount !== undefined
          ? `${room.memberCount} ${room.memberCount === 1 ? "member" : "members"}`
          : room.role === "host"
            ? "You host this room"
            : room.role === "co_host"
              ? "You are a co-host"
              : "You are a member"}
      </p>
    </GlassCard>
  );
}

/** Real rooms: the ones the viewer is in, public rooms they can join, and a box for invite links. */
export async function LiveRoomsSection() {
  const user = await getAuthUser();
  if (!user) return null;

  const [mine, open] = await Promise.all([listMyRooms(user.id), listOpenRooms(12)]);
  const joinable = open.filter((room) => room.role === null);

  return (
    <div className="space-y-8">
      <section aria-labelledby="my-rooms-heading">
        <h2 id="my-rooms-heading" className="font-display text-3xl text-ink">
          Your rooms
        </h2>
        {mine.length === 0 ? (
          <p className="mt-3 max-w-xl text-sm leading-6 text-ink-muted">
            You are not in any real rooms yet. Create one, or paste an invite link below.
          </p>
        ) : (
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {mine.map((room) => (
              <LiveRoomCard key={room.id} room={room} />
            ))}
          </ul>
        )}
      </section>

      <GlassCard padded>
        <JoinByCodeForm />
      </GlassCard>

      {joinable.length > 0 ? (
        <section aria-labelledby="open-rooms-heading">
          <h2 id="open-rooms-heading" className="font-display text-3xl text-ink">
            Open rooms
          </h2>
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {joinable.map((room) => (
              <LiveRoomCard key={room.id} room={room} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
