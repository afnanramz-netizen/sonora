"use client";

import { ChevronDown, ChevronUp, Eye, Mic, MonitorUp, ScreenShare, Users } from "lucide-react";
import { useEffect, useState } from "react";

import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormAlert } from "@/components/ui/form-alert";
import { IconButton } from "@/components/ui/icon-button";
import { useRoomSessionStore } from "@/features/room-session/room-session-provider";
import { useVoiceSnapshot } from "@/features/voice/hooks/use-voice";
import type { VoiceController } from "@/features/voice/voice-controller";
import { hueFromId } from "@/lib/profiles/profile";
import type { LiveRoomMember } from "@/lib/rooms/types";
import { SCREEN_MAX_VIEWERS } from "@/lib/screen/constants";
import { ownSurfaceLabel, surfaceLabel } from "@/lib/screen/surface";
import { cn } from "@/lib/utils/cn";

import { useScreenSnapshot } from "../hooks/use-screen";
import type { PeerStatus } from "../engine/types";
import type { ScreenController } from "../screen-controller";
import { ScreenStage } from "./screen-stage";

const LINK_LABEL: Record<PeerStatus, { label: string; tone: "ready" | "pending" | "live" }> = {
  connected: { label: "Watching", tone: "ready" },
  connecting: { label: "Connecting…", tone: "pending" },
  reconnecting: { label: "Reconnecting…", tone: "pending" },
  failed: { label: "Couldn't connect", tone: "live" },
};

/**
 * Screen sharing for a listening room, in the room's page. When nobody is sharing
 * it is one quiet row; when someone is, it opens into the shared screen. It never
 * touches the music or voice: they are separate connections, separate buttons.
 * See docs/PHASE8_SCREEN_SHARING.md.
 *
 * Watching is opt-in (press Watch), so nobody's data or the presenter's upload is
 * spent on a share nobody asked to see. Leaving the room's page pauses watching;
 * coming back resumes it.
 */
export function ScreenPanel({
  controller,
  voice,
  roomName,
  viewerId,
  members,
  onlineIds,
  presenceLive,
  canModerate,
  roomClosed,
}: {
  controller: ScreenController;
  voice: VoiceController;
  roomName: string;
  viewerId: string;
  members: readonly LiveRoomMember[];
  onlineIds: ReadonlySet<string>;
  presenceLive: boolean;
  /** The host or a moderator: may end someone else's share. */
  canModerate: boolean;
  roomClosed: boolean;
}) {
  const { screen, availability } = useScreenSnapshot(controller);
  const voiceSnapshot = useVoiceSnapshot(voice);
  const store = useRoomSessionStore();
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [theatre, setTheatre] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);

  // Watching only runs while this page is showing; Next.js keeps a page you left but switches its effects off.
  useEffect(() => {
    controller.setPageVisible(true);
    return () => controller.setPageVisible(false);
  }, [controller]);

  const share = screen.share;
  const presenter = share ? members.find((member) => member.userId === share.userId) : undefined;
  const presenterName = share?.isMe ? "You" : (presenter?.displayName ?? "Someone");
  const iAmPresenting = screen.presenter.phase === "sharing";
  const watching = !iAmPresenting && share !== null && !share.isMe && screen.viewer.wanted;
  const ended = screen.viewer.phase === "ended" && screen.viewer.endedUserId !== null;
  const endedName = ended ? (members.find((member) => member.userId === screen.viewer.endedUserId)?.displayName ?? "The presenter") : null;
  const theatreOn = theatre && watching;

  // The shared screen covering the page changes what the room's YouTube video may do (see ScreenStage).
  useEffect(() => {
    store.setCover({ theatre: theatreOn });
    return () => store.setCover({ theatre: false });
  }, [store, theatreOn]);

  if (availability === "no_accounts") return null;

  const voiceJoined = voiceSnapshot.voice.phase === "active" && !voiceSnapshot.voice.listenOnly;
  const canShare = screen.capture.supported && screen.ready && !roomClosed && screen.presenter.phase === "idle" && !share;
  const inVoice = new Set(voiceSnapshot.voice.participants.map((participant) => participant.userId));
  const watchers = new Map(screen.presenter.viewers.map((viewer) => [viewer.userId, viewer.status] as const));

  /* ---- the row's own words ---- */
  const status = iAmPresenting
    ? `You are sharing ${ownSurfaceLabel(screen.presenter.surface)}`
    : screen.presenter.phase === "starting"
      ? "Waiting for the browser's picker…"
      : share
        ? `${presenterName} is sharing ${surfaceLabel(share.surface)}`
        : screen.notSetUp
          ? "Not available yet on this server"
          : availability === "unsupported"
            ? "This browser cannot take part"
            : "Nobody is sharing";

  const shareButton = canShare ? (
    <Button size="sm" onClick={() => void controller.startSharing()}>
      <MonitorUp className="size-4" aria-hidden="true" /> Share screen
    </Button>
  ) : null;

  return (
    <section aria-label="Screen sharing" className="glass-strong sn-voice-rise mt-5 rounded-panel p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <ScreenShare className="size-5 text-accent-text" aria-hidden="true" />
        <h2 className="font-display text-xl text-ink">Screen</h2>
        {share ? (
          <Badge tone="live">
            <span className="size-1.5 rounded-full bg-danger" aria-hidden="true" /> Live
          </Badge>
        ) : null}
        <span className="min-w-0 text-xs text-ink-muted">{status}</span>
        {screen.notSetUp ? (
          <button type="button" className="inline-flex min-h-6 items-center text-xs font-semibold text-accent-text underline underline-offset-2" onClick={() => void controller.recheck()}>
            Check again
          </button>
        ) : null}

        <div className="ml-auto flex items-center gap-2">
          {shareButton}
          {iAmPresenting ? (
            <Button size="sm" variant="danger" onClick={() => void controller.stopSharing()}>
              Stop sharing
            </Button>
          ) : null}
          {share && !share.isMe && !watching ? (
            <Button size="sm" onClick={() => controller.watch()}>
              <Eye className="size-4" aria-hidden="true" /> Watch
            </Button>
          ) : null}
          {watching ? (
            <Button size="sm" variant="secondary" onClick={() => controller.unwatch()}>
              Stop watching
            </Button>
          ) : null}
          {share && !share.isMe && canModerate ? (
            <Button size="sm" variant="ghost" onClick={() => setConfirmEnd(true)}>
              End their share
            </Button>
          ) : null}
          <IconButton label={peopleOpen ? "Hide who is here" : "Show who is here"} size="sm" tone="ghost" aria-expanded={peopleOpen} onClick={() => setPeopleOpen((open) => !open)}>
            {peopleOpen ? <ChevronUp className="size-5" aria-hidden="true" /> : <ChevronDown className="size-5" aria-hidden="true" />}
          </IconButton>
        </div>
      </div>

      {screen.problem ? (
        <FormAlert tone={screen.problem.kind === "not_set_up" ? "info" : "danger"} className="mt-3">
          <span className="font-semibold">{screen.problem.title}</span>
          {screen.problem.hint ? ` ${screen.problem.hint}` : ""}{" "}
          <button type="button" className="font-semibold underline underline-offset-2" onClick={() => controller.dismissProblem()}>
            Dismiss
          </button>
        </FormAlert>
      ) : null}
      {availability === "unsupported" ? <FormAlert tone="info" className="mt-3">This browser cannot take part in screen sharing. Try a recent Chrome, Edge, Firefox or Safari.</FormAlert> : null}
      {ended && !share ? (
        <FormAlert tone="info" className="mt-3">
          {endedName} stopped sharing.{" "}
          <button type="button" className="font-semibold underline underline-offset-2" onClick={() => controller.unwatch()}>
            Dismiss
          </button>
        </FormAlert>
      ) : null}
      {!screen.capture.supported && !share && availability === "ok" && !screen.notSetUp ? (
        <FormAlert tone="info" className="mt-3">
          {screen.capture.reason === "insecure" ? (
            screen.capture.message.hint
          ) : (
            <>
              <span className="font-semibold">You cannot share your screen from this device.</span> Phones and tablets do not allow it. To share,
              open this room on a laptop or computer. You can still watch here when someone else shares.
            </>
          )}
        </FormAlert>
      ) : null}

      {/* Someone else is sharing. */}
      {share && !share.isMe ? (
        watching ? (
          <div className="mt-3">
            <ScreenStage
              stream={screen.viewer.stream}
              phase={screen.viewer.phase}
              attempts={screen.viewer.attempts}
              presenterName={presenterName}
              presenterHue={hueFromId(share.userId)}
              presenterAvatar={presenter?.avatarUrl ?? null}
              surfaceText={surfaceLabel(share.surface)}
              theatre={theatreOn}
              onTheatre={setTheatre}
              onStopWatching={() => {
                setTheatre(false);
                controller.unwatch();
              }}
              onRetry={() => controller.retryWatching()}
              voice={voiceJoined ? { muted: voiceSnapshot.voice.mic.muted, onToggle: () => voice.setMuted(!voiceSnapshot.voice.mic.muted) } : null}
            />
          </div>
        ) : (
          <div className="sn-screen-canvas relative mt-3 flex aspect-video min-h-[12rem] w-full flex-col items-center justify-center gap-3 overflow-hidden rounded-card px-6 text-center text-white ring-1 ring-white/10">
            <Avatar name={presenterName} hue={hueFromId(share.userId)} src={presenter?.avatarUrl ?? null} size="lg" />
            <p className="text-sm font-semibold">{presenterName} is sharing {surfaceLabel(share.surface)}</p>
            <p className="max-w-sm text-xs text-white/65">Press Watch to see it. Your music and voice carry on as they are.</p>
            <Button size="sm" onClick={() => controller.watch()}>
              <Eye className="size-4" aria-hidden="true" /> Watch
            </Button>
          </div>
        )
      ) : null}

      {/* This person is sharing. */}
      {iAmPresenting ? (
        <div className="mt-3 space-y-3">
          <div className="sn-screen-canvas rounded-card p-4 text-white ring-1 ring-white/10">
            <p className="text-sm font-semibold">Everyone in this room can see {ownSurfaceLabel(screen.presenter.surface)}.</p>
            <p className="mt-1 text-xs leading-5 text-white/65">
              Your music and voice carry on. To share something else, stop and share again. Closing the browser&apos;s own &quot;sharing&quot; bar also stops it.
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold text-ink-muted">
              Watching now: {screen.presenter.viewers.filter((viewer) => viewer.status === "connected").length} of up to {SCREEN_MAX_VIEWERS}
            </p>
            {screen.presenter.viewers.length === 0 ? (
              <p className="mt-1 text-xs text-ink-faint">Nobody has pressed Watch yet.</p>
            ) : (
              <ul className="mt-2 flex flex-wrap gap-2" aria-label="People watching">
                {screen.presenter.viewers.map((viewer) => {
                  const member = members.find((candidate) => candidate.userId === viewer.userId);
                  const link = LINK_LABEL[viewer.status];
                  return (
                    <li key={viewer.userId} className="flex items-center gap-2 rounded-full border border-border bg-ink/5 py-1 pr-3 pl-1">
                      <Avatar name={member?.displayName ?? "Someone"} hue={hueFromId(viewer.userId)} src={member?.avatarUrl ?? null} size="xs" />
                      <span className="text-xs font-semibold text-ink">{member?.displayName ?? "Someone"}</span>
                      <Badge tone={link.tone}>{link.label}</Badge>
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="mt-2 text-xs leading-5 text-ink-faint">
              One share is sent to each viewer separately, so about {SCREEN_MAX_VIEWERS} people can watch at once. The picture gets lighter as more watch.
            </p>
          </div>
        </div>
      ) : null}

      {/* Who is in the room. */}
      {peopleOpen ? (
        <div className="mt-3 border-t border-border pt-3">
          <p className="flex items-center gap-2 text-xs font-semibold text-ink-muted">
            <Users className="size-4" aria-hidden="true" /> In {roomName} ({members.length})
          </p>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2" aria-label="People in the room">
            {members.map((member) => {
              const isPresenter = share?.userId === member.userId;
              const link = watchers.get(member.userId);
              return (
                <li key={member.userId} className="flex items-center gap-2.5 rounded-control bg-ink/5 p-2">
                  <Avatar name={member.displayName} hue={hueFromId(member.userId)} src={member.avatarUrl} size="sm" status={presenceLive ? (onlineIds.has(member.userId) ? "online" : "offline") : undefined} />
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">
                    {member.displayName}
                    {member.userId === viewerId ? <span className="font-normal text-ink-muted"> (you)</span> : null}
                  </span>
                  {isPresenter ? <Badge tone="live">Sharing</Badge> : null}
                  {link ? <Badge tone={LINK_LABEL[link].tone}>{LINK_LABEL[link].label}</Badge> : null}
                  {inVoice.has(member.userId) ? (
                    <span className={cn("flex items-center text-accent-text")} title="In voice">
                      <Mic className="size-4" aria-hidden="true" />
                      <span className="sr-only">In voice</span>
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmEnd}
        onClose={() => setConfirmEnd(false)}
        title={`End ${presenterName}'s screen share?`}
        description="Their share stops for everyone. They can start it again."
        confirmLabel="End share"
        busyLabel="Ending…"
        busy={false}
        onConfirm={() => {
          setConfirmEnd(false);
          void controller.endSharing();
        }}
      />
    </section>
  );
}
