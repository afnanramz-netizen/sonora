"use client";

import { ArrowLeft, DoorClosed, Flag, Lock, LogOut, Settings, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { FormAlert } from "@/components/ui/form-alert";
import { GlassCard } from "@/components/ui/glass-card";
import { leaveRoomAction } from "@/features/live-rooms/actions";
import { FeatureErrorBoundary } from "@/components/shared/feature-error-boundary";
import { FeatureFailed } from "@/components/shared/feature-failed";
import type { RoomLiveConfig } from "@/features/live-rooms/hooks/use-room-live";
import { useRoomItemDetails } from "@/features/live-rooms/hooks/use-room-item-details";
import { useRoomSessionStore } from "@/features/room-session/room-session-provider";
import { RoomChatCard } from "@/features/messaging/components/room-chat-card";
import { useRoomSession } from "@/features/room-session/use-room-session";
import { RoomStage } from "@/features/universe/room-stage/room-stage";
import { stagePeople, stagePlaying } from "@/features/universe/room-stage/stage-people";
import { FIGURE_LIMIT, identityFor } from "@/features/universe/rooms/adapter";
import { ScreenPanel } from "@/features/screen/components/screen-panel";
import { VoicePanel } from "@/features/voice/components/voice-panel";
import { getSourceCapabilities } from "@/lib/music/sources/capabilities";
import type { SpotifyStatus } from "@/lib/music/spotify/status";
import { hueFromId } from "@/lib/profiles/profile";
import { canDo, type RoomRules } from "@/lib/rooms/permissions";
import type { RoomCommunity, RoomSnapshot } from "@/lib/rooms/types";
import { roleLabel } from "@/types/rooms";

import { ActivityPanel } from "./activity-panel";
import { InvitePanel } from "./invite-panel";
import { MembersPanel } from "./members-panel";
import { RoomCover } from "./room-cover";
import { RoomSettingsModal } from "./room-settings-modal";
import { ReportRoomDialog } from "@/features/discovery/components/report-room-dialog";
import { SourceBadge } from "./source-badge";
import { SpotifyRoom } from "./spotify-room";
import { YouTubeRoom } from "./youtube-room";
import { attempt } from "@/lib/actions/attempt";

const SHOWN_AVATARS = 7;
/** How many recent "started a song" lines get a title looked up. */
const TITLED_EVENTS = 30;

/** The YouTube ids to look up: everything in the queue, and the songs named in recent activity. */
function songIdsToResolve(queue: RoomSnapshot["queue"], events: RoomSnapshot["events"]): string[] {
  const ids = new Set(queue.map((item) => item.providerItemId));
  for (const event of events.slice(0, TITLED_EVENTS)) {
    if (event.kind === "track_started" && event.detail) ids.add(event.detail);
  }
  return [...ids];
}

/**
 * A real room. The first picture of it arrives from the server; after that
 * the page keeps itself current (live channel plus a safety-net re-read).
 * What the middle of the page shows is decided by the room's music source; what
 * the buttons offer is decided by the viewer's role (src/lib/rooms/permissions.ts),
 * and the database enforces the same rules again on every action.
 */
/** Clicking the room in its 3D header brings the music (player, queue) into view. */
function showMusic() {
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.getElementById("room-music")?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
}

export function LiveRoomView({
  initial,
  live,
  spotifyConfigured,
  spotifyStatus,
  messageLink = null,
  community = null,
  openSettings = false,
}: {
  initial: RoomSnapshot;
  live: RoomLiveConfig | null;
  spotifyConfigured: boolean;
  spotifyStatus: SpotifyStatus | null;
  /** A message this page was opened to (from a "copy link" or a search result). */
  messageLink?: { id: string; seq: number } | null;
  /** The room's tags, moderators and liveliness. Null when the server has not had the discovery update. */
  community?: RoomCommunity | null;
  /** The page was opened from "Edit room" on a room card. */
  openSettings?: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  // The live connection, the YouTube player and voice run in the app shell, not in this page, so they
  // keep going when this page is left. This page shows them and steers them.
  const session = useRoomSession(initial, live, initial.viewer.id);
  const sessionStore = useRoomSessionStore();
  const { snapshot, status, removed, onlineIds, refetch, clock } = session;
  const [inviting, setInviting] = useState(false);
  const [settings, setSettings] = useState({ open: openSettings, epoch: 0 });
  // Next.js may show a page it kept rather than a new one, so a later "Edit room" is picked up here.
  const [askedFor, setAskedFor] = useState(openSettings);
  if (askedFor !== openSettings) {
    setAskedFor(openSettings);
    if (openSettings) setSettings((current) => ({ open: true, epoch: current.epoch + 1 }));
  }
  // The address is tidied, so reloading the page does not open the settings again.
  useEffect(() => {
    if (openSettings) window.history.replaceState(window.history.state, "", window.location.pathname);
  }, [openSettings]);
  const [reporting, setReporting] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { room, viewer, members, queue, playback, events, inviteCode } = snapshot;
  const capabilities = getSourceCapabilities(room.source);
  const rules: RoomRules = { status: room.status, invitePolicy: room.invitePolicy, linksEnabled: room.linksEnabled, modsCanRemove: room.modsCanRemove };
  const closed = room.status === "closed";
  const isHost = viewer.role === "host";
  const canManage = (viewer.role === "host" || viewer.role === "co_host") && !closed;
  // Who may change what plays. Managing the room (removing people or other people's songs) stays with canManage.
  const canControlMusic = !closed && (canManage || snapshot.membersCanControl === true);
  const mayInvite = canDo("invite_friend", viewer.role, rules) || canDo("create_link", viewer.role, rules);
  const host = members.find((member) => member.userId === room.hostId);
  // Titles and covers for the queue and for the "started a song" lines, read from YouTube (never saved).
  const detailIds = room.source === "youtube" ? songIdsToResolve(queue, events) : [];
  const details = useRoomItemDetails("youtube", detailIds);
  const titleOfSong = (providerItemId: string) =>
    queue.find((item) => item.providerItemId === providerItemId)?.label ?? details[providerItemId]?.track?.title ?? null;
  const presenceLive = status === "live";
  const onlineHere = presenceLive ? members.filter((member) => onlineIds.has(member.userId)).length : 0;
  // The room's 3D environment (the same one the universe shows for it), with the real members who are here.
  const stageIdentity = identityFor({ category: room.category, tags: community?.tags ?? [] });
  const stageFigures = stagePeople(members, onlineIds, presenceLive, FIGURE_LIMIT[stageIdentity]);

  if (removed) {
    return (
      <EmptyState
        icon={<Users className="size-6" />}
        title="You are no longer in this room"
        description="The room may have been deleted, or you were removed from it."
        action={
          <Link href="/rooms" className={buttonClasses({ size: "md" })}>
            Back to rooms
          </Link>
        }
      />
    );
  }

  async function leave() {
    setBusy(true);
    setError(null);
    const result = await attempt(() => leaveRoomAction({ roomId: room.id }));
    setBusy(false);
    setConfirmLeave(false);
    if (!result.ok) {
      setError(result.error.message);
      return;
    }
    toast({ title: `You left ${room.name}`, tone: "info" });
    sessionStore.end(); // voice, video and the live connection for this room stop
    router.push("/rooms");
    router.refresh();
  }

  const liveBadge =
    status === "live" ? (
      <Badge tone="ready">Live updates on</Badge>
    ) : status === "connecting" ? (
      <Badge tone="pending">Connecting…</Badge>
    ) : status === "reconnecting" ? (
      <Badge tone="pending">Connection lost. Reconnecting…</Badge>
    ) : (
      <Badge tone="neutral">Refreshing every few seconds</Badge>
    );

  return (
    <div>
      <Link
        href="/rooms"
        className="inline-flex h-10 items-center gap-2 rounded-full pr-3 text-sm font-semibold text-ink-muted transition-colors hover:text-ink"
      >
        <ArrowLeft className="size-4" aria-hidden="true" /> All rooms
      </Link>

      <section className="relative mt-2 overflow-hidden rounded-card border border-border-strong" aria-labelledby="room-title">
        <RoomCover roomId={room.id} coverUrl={room.coverUrl} className="absolute inset-0" iconClassName="size-16 opacity-60" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/55 to-black/25" aria-hidden="true" />
        <RoomStage className="absolute inset-0" identity={stageIdentity} roomName={room.name} people={stageFigures} playing={stagePlaying(room.source, playback, presenceLive)} onShowMusic={showMusic} />
        {/* Clicks pass through this text to the scene behind it; nothing in it is a control. */}
        <div className="pointer-events-none relative flex min-h-64 flex-col justify-end gap-4 p-5 text-white sm:p-8 md:min-h-[27rem]">
          <div className="flex flex-wrap items-center gap-2">
            <SourceBadge source={room.source} showMode />
            <Badge tone="neutral" onMedia>{room.category}</Badge>
            <Badge tone="neutral" onMedia>
              {room.isPrivate ? <Lock className="size-3" aria-hidden="true" /> : null}
              {room.isPrivate ? "Private" : "Public"}
            </Badge>
            {closed ? <Badge tone="pending" onMedia><DoorClosed className="size-3" aria-hidden="true" /> Closed</Badge> : null}
          </div>
          <h1 id="room-title" className="font-display text-[clamp(2.25rem,5vw,3.75rem)] leading-[1.05] text-balance">
            {room.name}
          </h1>
          {room.description ? <p className="max-w-2xl text-sm leading-6 whitespace-pre-line text-white/85 sm:text-base">{room.description}</p> : null}
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm text-white/85">
            <p>
              {isHost ? "You are hosting" : "Hosted by"}
              {!isHost ? <span className="font-semibold text-white"> {host?.displayName ?? "someone"}</span> : null}
            </p>
            <div className="flex items-center gap-3">
              <div className="flex -space-x-2.5" role="list" aria-label="People in the room">
                {members.slice(0, SHOWN_AVATARS).map((member) => (
                  <span key={member.userId} role="listitem">
                    <Avatar name={member.displayName} hue={hueFromId(member.userId)} src={member.avatarUrl} size="sm" status={presenceLive ? (onlineIds.has(member.userId) ? "online" : "offline") : undefined} />
                  </span>
                ))}
              </div>
              <p>
                <span className="font-semibold text-white">{members.length}</span> / {room.maxMembers}
                {presenceLive ? <span> · {onlineHere} here now</span> : null}
              </p>
            </div>
          </div>
        </div>
      </section>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        {mayInvite ? (
          <Button onClick={() => setInviting(true)}>
            <UserPlus className="size-4" aria-hidden="true" /> Invite people
          </Button>
        ) : null}
        {canDo("edit_settings", viewer.role, rules) ? (
          <Button variant="secondary" onClick={() => setSettings((current) => ({ open: true, epoch: current.epoch + 1 }))}>
            <Settings className="size-4" aria-hidden="true" /> Settings
          </Button>
        ) : isHost ? (
          <Button variant="secondary" onClick={() => setSettings((current) => ({ open: true, epoch: current.epoch + 1 }))}>
            <Settings className="size-4" aria-hidden="true" /> Delete or manage
          </Button>
        ) : null}
        {canDo("leave_room", viewer.role, rules) ? (
          <Button variant="danger" disabled={busy} onClick={() => setConfirmLeave(true)}>
            <LogOut className="size-4" aria-hidden="true" /> Leave room
          </Button>
        ) : null}
        {community !== null && !isHost ? (
          <Button variant="ghost" onClick={() => setReporting(true)}>
            <Flag className="size-4" aria-hidden="true" /> Report room
          </Button>
        ) : null}
        <span className="ml-auto">{liveBadge}</span>
        <span className="text-sm text-ink-muted">Your role: {roleLabel(viewer.role)}</span>
      </div>

      {closed ? (
        <FormAlert tone="info" className="mt-5">
          This room is closed. You can still read it, but no one new can join and nothing can be added or played. You can leave whenever you like.
        </FormAlert>
      ) : null}
      {error ? <FormAlert tone="danger" className="mt-5">{error}</FormAlert> : null}

      {/* Voice chat is part of the page here, so it can never cover the video (YouTube's rules). On
          other pages the shell shows a floating version while you are in voice. */}
      {session.voice ? (
        <FeatureErrorBoundary
          name="room.voice"
          fallback={(retry) => <FeatureFailed className="mt-5" title="Voice chat stopped working" hint="The rest of the room is fine." onRetry={retry} />}
        >
          <VoicePanel
            controller={session.voice}
            roomId={room.id}
            roomName={room.name}
            viewerId={viewer.id}
            members={members}
            roomClosed={closed}
            placement="page"
          />
        </FeatureErrorBoundary>
      ) : null}

      {/* Screen sharing: one quiet row until someone shares. It uses its own connections, so music and voice are untouched. */}
      {session.screen && session.voice ? (
        <FeatureErrorBoundary
          name="room.screen"
          fallback={(retry) => <FeatureFailed className="mt-3" title="Screen sharing stopped working" hint="The rest of the room is fine." onRetry={retry} />}
        >
          <ScreenPanel
            controller={session.screen}
            voice={session.voice}
            roomName={room.name}
            viewerId={viewer.id}
            members={members}
            onlineIds={onlineIds}
            presenceLive={presenceLive}
            canModerate={canManage}
            roomClosed={closed}
          />
        </FeatureErrorBoundary>
      ) : null}

      <div className="mt-8 grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div id="room-music" className="min-w-0 scroll-mt-24">
          {room.source === "youtube" ? (
            <YouTubeRoom
              roomId={room.id}
              queue={queue}
              playback={playback}
              viewerId={viewer.id}
              members={members}
              details={details}
              canControl={canControlMusic}
              canManage={canManage}
              clockReady={clock.ready}
              serverNow={clock.serverNow}
              refetch={refetch}
              video={session.video}
              registerSlot={session.registerSlot}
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
          <MembersPanel
            members={members}
            viewerId={viewer.id}
            viewerRole={viewer.role}
            rules={rules}
            roomId={room.id}
            maxMembers={room.maxMembers}
            onlineIds={onlineIds}
            presenceLive={presenceLive}
            onChanged={() => void refetch()}
          />
          <RoomChatCard
            roomId={room.id}
            roomName={room.name}
            members={members}
            canModerate={viewer.role === "host" || viewer.role === "co_host"}
            closed={closed}
            jumpTo={messageLink}
          />
          <ActivityPanel events={events} viewerId={viewer.id} titleOf={room.source === "youtube" ? titleOfSong : undefined} />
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
        </div>
      </div>

      <InvitePanel open={inviting} onClose={() => setInviting(false)} roomId={room.id} roomName={room.name} role={viewer.role} rules={rules} members={members} />
      {isHost ? (
        <RoomSettingsModal
          key={settings.epoch}
          open={settings.open}
          onClose={() => setSettings((current) => ({ ...current, open: false }))}
          room={room}
          inviteCode={inviteCode}
          tags={community ? [...community.tags] : null}
          onSaved={() => void refetch()}
        />
      ) : null}
      {community !== null && !isHost ? <ReportRoomDialog open={reporting} onClose={() => setReporting(false)} roomId={room.id} roomName={room.name} /> : null}
      <ConfirmDialog
        open={confirmLeave}
        onClose={() => setConfirmLeave(false)}
        title={`Leave ${room.name}?`}
        description={room.isPrivate ? "This room is private, so you will need a new invitation to come back." : "You can join again later while there is space."}
        confirmLabel="Leave room"
        busyLabel="Leaving…"
        busy={busy}
        onConfirm={() => void leave()}
      />
    </div>
  );
}
