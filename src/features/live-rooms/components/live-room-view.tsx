"use client";

import { ArrowLeft, Copy, Lock, LogOut, Trash2, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FormAlert } from "@/components/ui/form-alert";
import { GlassCard } from "@/components/ui/glass-card";
import { Modal } from "@/components/ui/modal";
import { deleteRoomAction, leaveRoomAction } from "@/features/live-rooms/actions";
import { useRoomLive, type RoomLiveConfig } from "@/features/live-rooms/hooks/use-room-live";
import { useServerClock } from "@/features/live-rooms/hooks/use-server-clock";
import { getSourceCapabilities } from "@/lib/music/sources/capabilities";
import type { SpotifyStatus } from "@/lib/music/spotify/status";
import { invitePath } from "@/lib/rooms/invite";
import type { RoomSnapshot } from "@/lib/rooms/types";

import { MembersPanel } from "./members-panel";
import { SourceBadge } from "./source-badge";
import { SpotifyRoom } from "./spotify-room";
import { YouTubeRoom } from "./youtube-room";

/**
 * A real room. The first picture of it arrives from the server; after that
 * the page keeps itself current (live channel plus a safety-net re-read).
 * What the middle of the page shows is decided by the room's music source.
 */
export function LiveRoomView({
  initial,
  live,
  spotifyConfigured,
  spotifyStatus,
}: {
  initial: RoomSnapshot;
  live: RoomLiveConfig | null;
  spotifyConfigured: boolean;
  spotifyStatus: SpotifyStatus | null;
}) {
  const router = useRouter();
  const toast = useToast();
  const { snapshot, status, removed, refetch, applyPlayback } = useRoomLive(initial, live);
  const clock = useServerClock(snapshot.room.source === "youtube");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { room, viewer, members, queue, playback, inviteCode } = snapshot;
  const capabilities = getSourceCapabilities(room.source);
  const isHost = viewer.role === "host";
  const canManage = viewer.role === "host" || viewer.role === "co_host";
  const host = members.find((member) => member.userId === room.hostId);

  if (removed) {
    return (
      <EmptyState
        icon={<Users className="size-6" />}
        title="You are no longer in this room"
        description="The room may have been closed, or you were removed from it."
        action={
          <Link href="/rooms" className={buttonClasses({ size: "md" })}>
            Back to rooms
          </Link>
        }
      />
    );
  }

  async function copyInvite() {
    if (!inviteCode) return;
    const link = `${window.location.origin}${invitePath(inviteCode)}`;
    try {
      await navigator.clipboard.writeText(link);
      toast({ title: "Invite link copied", description: "Anyone signed in to SONORA who opens it can join.", tone: "success" });
    } catch {
      toast({ title: "Could not copy the link", description: link, tone: "warning" });
    }
  }

  async function leave() {
    setBusy(true);
    setError(null);
    const result = await leaveRoomAction({ roomId: room.id });
    setBusy(false);
    if (!result.ok) {
      setError(result.error.message);
      return;
    }
    toast({ title: `You left ${room.name}`, tone: "info" });
    router.push("/rooms");
    router.refresh();
  }

  async function remove() {
    setBusy(true);
    setError(null);
    const result = await deleteRoomAction({ roomId: room.id });
    setBusy(false);
    setConfirmDelete(false);
    if (!result.ok) {
      setError(result.error.message);
      return;
    }
    toast({ title: `${room.name} was deleted`, tone: "info" });
    router.push("/rooms");
    router.refresh();
  }

  const liveBadge =
    status === "live" ? (
      <Badge tone="ready">Live updates on</Badge>
    ) : status === "connecting" ? (
      <Badge tone="pending">Connecting…</Badge>
    ) : (
      <Badge tone="neutral">Refreshing every few seconds</Badge>
    );

  return (
    <div>
      <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <Link
            href="/rooms"
            className="inline-flex h-10 items-center gap-2 rounded-full pr-3 text-sm font-semibold text-ink-muted transition-colors hover:text-ink"
          >
            <ArrowLeft className="size-4" aria-hidden="true" /> All rooms
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h1 className="font-display text-[clamp(2.25rem,4.5vw,3.5rem)] leading-[1.05] text-ink">{room.name}</h1>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <SourceBadge source={room.source} showMode />
            <Badge tone="neutral">{room.category}</Badge>
            <Badge tone="neutral">
              {room.isPrivate ? <Lock className="size-3" aria-hidden="true" /> : null}
              {room.isPrivate ? "Private" : "Public"}
            </Badge>
            {liveBadge}
          </div>
          <p className="mt-3 text-sm text-ink-muted">
            {isHost ? "You are hosting" : "Hosted by"}
            {!isHost ? <span className="font-semibold text-ink"> {host?.displayName ?? "someone"}</span> : null}
            {" · "}
            {members.length} {members.length === 1 ? "member" : "members"}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-3">
          {canManage && inviteCode ? (
            <Button variant="secondary" onClick={() => void copyInvite()}>
              <Copy className="size-4" aria-hidden="true" /> Copy invite link
            </Button>
          ) : null}
          {isHost ? (
            <Button variant="danger" onClick={() => setConfirmDelete(true)}>
              <Trash2 className="size-4" aria-hidden="true" /> Delete room
            </Button>
          ) : (
            <Button variant="danger" disabled={busy} onClick={() => void leave()}>
              <LogOut className="size-4" aria-hidden="true" /> Leave
            </Button>
          )}
        </div>
      </div>

      {error ? <FormAlert tone="danger" className="mt-5">{error}</FormAlert> : null}

      <div className="mt-8 grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0">
          {room.source === "youtube" ? (
            <YouTubeRoom
              roomId={room.id}
              queue={queue}
              playback={playback}
              viewerId={viewer.id}
              members={members}
              canControl={canManage}
              clockReady={clock.ready}
              serverNow={clock.serverNow}
              applyPlayback={applyPlayback}
              refetch={refetch}
            />
          ) : room.source === "spotify" ? (
            <SpotifyRoom
              roomId={room.id}
              queue={queue}
              viewerId={viewer.id}
              members={members}
              canManage={canManage}
              configured={spotifyConfigured}
              initialStatus={spotifyStatus}
              refetch={refetch}
            />
          ) : (
            <EmptyState
              icon={<Users className="size-6" />}
              title="SONORA Music is coming soon"
              description="SONORA does not have licensed music yet, so this source cannot play anything. Rooms that use Spotify or YouTube work today."
            />
          )}
        </div>

        <div className="min-w-0 space-y-6">
          <GlassCard as="section" aria-labelledby="source-heading" padded>
            <h2 id="source-heading" className="font-display text-2xl text-ink">
              How the music works here
            </h2>
            <p className="mt-2 text-sm leading-6 text-ink-muted">{capabilities.summary}</p>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-6 text-ink-muted">
              {capabilities.limitations.map((limitation) => (
                <li key={limitation}>{limitation}</li>
              ))}
            </ul>
          </GlassCard>
          <MembersPanel members={members} viewerId={viewer.id} />
        </div>
      </div>

      <Modal
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete this room?"
        description="The room, its queue and its invite link are removed for everyone. This cannot be undone."
        size="sm"
      >
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
            Keep the room
          </Button>
          <Button variant="danger" disabled={busy} onClick={() => void remove()}>
            {busy ? "Deleting…" : "Delete room"}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
