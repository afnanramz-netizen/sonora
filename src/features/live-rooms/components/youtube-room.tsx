"use client";

import { ExternalLink } from "lucide-react";
import { useEffect, useRef } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { Badge } from "@/components/ui/badge";
import { FormAlert } from "@/components/ui/form-alert";
import { GlassCard } from "@/components/ui/glass-card";
import { Switch } from "@/components/ui/switch";
import { LikeButton } from "@/features/library/components/like-button";
import { AddToPlaylistButton } from "@/features/playlists/components/add-to-playlist-button";
import type { RoomVideoActions, RoomVideoState, RoomVideoView } from "@/features/room-session/store";
import { useSongChange } from "@/features/live-rooms/hooks/use-song-change";
import type { ResolvedTrack } from "@/lib/music/library/types";
import type { RoomCommand } from "@/lib/music/sources/playback-commands";
import { externalItemUrl } from "@/lib/music/sources/queue-input";
import type { LiveQueueItem, LivePlayback, LiveRoomMember } from "@/lib/rooms/types";

import { NowPlayingCard } from "./now-playing-card";
import { QueuePanel } from "./queue-panel";
import { UpNextCard } from "./up-next-card";

/** The default volume a member starts with in a room (the real one lives in the player). */
const DEFAULT_ROOM_VOLUME = 80;

/** What the page shows for the first moment, before the app shell has started the player. */
const STARTING: RoomVideoState = {
  following: false,
  playerReady: false,
  playerStatus: "unstarted",
  loadError: null,
  videoError: null,
  needsPress: false,
  notice: null,
  busy: false,
  volume: DEFAULT_ROOM_VOLUME,
  muted: false,
  playerLength: null,
  hasVideo: false,
};
const NO_ACTIONS: RoomVideoActions = {
  setFollowing: () => {},
  watchOnMyOwn: () => {},
  send: async () => {},
  setVolume: () => {},
  setMuted: () => {},
  close: () => {},
};

/**
 * The page's side of a YouTube room: the titles, the queue and the buttons. The
 * YouTube player itself is not in here. It lives in the app shell (see
 * src/features/room-session), so it keeps playing when this page is left, and
 * it is laid over the empty box below while that box is on screen.
 */
export function YouTubeRoom({
  roomId,
  queue,
  playback,
  viewerId,
  members,
  details,
  canControl,
  canManage,
  clockReady,
  serverNow,
  refetch,
  video,
  registerSlot,
}: {
  roomId: string;
  queue: readonly LiveQueueItem[];
  playback: LivePlayback | null;
  viewerId: string;
  members: readonly LiveRoomMember[];
  /** Titles and covers read live from YouTube (never saved), by video id. */
  details: Readonly<Record<string, ResolvedTrack>>;
  /** May change what plays. */
  canControl: boolean;
  /** May remove other people's songs and reorder the queue (the host and moderators). */
  canManage: boolean;
  clockReady: boolean;
  serverNow: () => number;
  refetch: () => Promise<boolean>;
  /** The member's player, from the app shell. Null for a moment after the page opens. */
  video: RoomVideoView | null;
  /** Hands the shell the box the video is laid over. */
  registerSlot: (element: HTMLElement | null) => void;
}) {
  const state = video?.state ?? STARTING;
  const actions = video?.actions ?? NO_ACTIONS;
  const { following, playerReady, playerStatus, loadError, videoError, needsPress, notice, busy, volume, muted, playerLength } = state;
  const toast = useToast();

  const latestPlayback = useRef(playback);
  useEffect(() => {
    latestPlayback.current = playback;
  });

  const current = queue.find((item) => item.id === playback?.queueItemId) ?? null;
  const titleOf = (item: LiveQueueItem) => item.label ?? details[item.providerItemId]?.track?.title ?? null;
  const nameOf = (userId: string | null) => (userId === viewerId ? "you" : (members.find((member) => member.userId === userId)?.displayName ?? null));

  // Tell members when the room moves on to another song (not for a change they made themselves).
  useSongChange(playback?.queueItemId ?? null, (itemId) => {
    const pb = latestPlayback.current;
    if (!pb || pb.updatedBy === viewerId) return;
    const item = queue.find((candidate) => candidate.id === itemId);
    if (!item) return;
    const who = nameOf(pb.updatedBy);
    toast({ title: `Now playing: ${titleOf(item) ?? "a new song"}`, description: who ? `Started by ${who}` : undefined, tone: "info" });
  });

  const currentDetail = current ? (details[current.providerItemId]?.track ?? null) : null;
  const nowPlaying = current
    ? {
        providerItemId: current.providerItemId,
        title: titleOf(current),
        artist: currentDetail?.subtitle ?? null,
        artworkUrl: currentDetail?.artworkUrl ?? null,
        // YouTube's own length when the details have it; else what the player reports for the same video.
        durationMs: currentDetail?.durationMs ?? (playerLength?.videoId === current.providerItemId ? playerLength.ms : null),
        addedByName: nameOf(current.addedBy),
      }
    : null;

  const playerLabel = loadError
    ? "Unavailable"
    : !playerReady
      ? "Loading player…"
      : playerStatus === "playing"
        ? "Playing"
        : playerStatus === "buffering"
          ? "Buffering"
          : playerStatus === "ended"
            ? "Finished"
            : "Ready";

  function send(command: RoomCommand) {
    void actions.send(command);
  }

  return (
    <div className="space-y-6">
      <GlassCard as="section" strong aria-labelledby="youtube-heading" className="p-4 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="youtube-heading" className="font-display text-2xl text-ink">
            Watch together
          </h2>
          <Badge tone={playerReady ? "ready" : "pending"}>Player: {playerLabel}</Badge>
          <Badge tone={following ? "accent" : "neutral"}>{following ? "Following the host" : "Watching on your own"}</Badge>
          <Badge tone={clockReady ? "ready" : "pending"}>{clockReady ? "Clock synced" : "Syncing clock…"}</Badge>
        </div>

        {/* The video is laid exactly over this empty box by the app shell while the box is on screen,
            and floats in a window of its own when it is not. Nothing is ever drawn on top of it. */}
        <div
          ref={registerSlot}
          className="mt-4 aspect-video min-h-[200px] w-full min-w-[200px] overflow-hidden rounded-control bg-black ring-1 ring-white/10"
        />

        <div className="mt-4 space-y-3">
          {loadError ? (
            <FormAlert tone="danger">
              {loadError} A privacy or ad-blocking extension can cause this. You can still open each video on YouTube from the queue.
            </FormAlert>
          ) : null}
          {videoError ? (
            <FormAlert tone="danger">
              {videoError.message}
              {videoError.videoId ? (
                <>
                  {" "}
                  <a
                    className="underline"
                    href={externalItemUrl("youtube", videoError.videoId) ?? undefined}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Watch on YouTube
                  </a>
                  .
                </>
              ) : null}
              {canControl ? " You can skip to the next video." : null}
            </FormAlert>
          ) : null}
          {needsPress && following ? (
            <FormAlert tone="info">
              Your browser stopped the video from starting by itself. Press play inside the player above to join the room.
            </FormAlert>
          ) : null}
          {notice ? <FormAlert tone="danger">{notice}</FormAlert> : null}

          <Switch
            checked={following}
            onCheckedChange={(next) => actions.setFollowing(next)}
            label="Follow the host"
            description="When on, SONORA presses play, pause and seek on this YouTube player to match the room. You stay in control and can turn it off at any time. It never changes what is playing for anyone else."
          />
        </div>
      </GlassCard>

      <NowPlayingCard
        playback={playback}
        info={nowPlaying}
        serverNow={serverNow}
        clockReady={clockReady}
        canControl={canControl}
        busy={busy}
        queueCount={queue.length}
        buffering={playerStatus === "buffering"}
        playerReady={playerReady}
        volume={volume}
        muted={muted}
        onVolume={actions.setVolume}
        onMuted={actions.setMuted}
        onCommand={send}
      />

      <UpNextCard
        roomId={roomId}
        videoId={playback?.providerItemId ?? queue[queue.length - 1]?.providerItemId ?? null}
        queuedIds={new Set(queue.map((item) => item.providerItemId))}
        canControl={canControl}
        busy={busy}
        onPlayNow={(itemId) => send({ type: "load", itemId })}
        onChanged={() => void refetch()}
      />

      <QueuePanel
        roomId={roomId}
        source="youtube"
        items={queue}
        viewerId={viewerId}
        members={members}
        canManage={canManage}
        currentItemId={playback?.queueItemId ?? null}
        onChanged={() => void refetch()}
        renderItem={(item) => {
          const detail = details[item.providerItemId]?.track ?? null;
          const title = titleOf(item) ?? `YouTube video ${item.providerItemId}`;
          return (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-3">
              {detail?.artworkUrl ? (
                // YouTube's own thumbnail, shown as YouTube gives it (not cropped or recoloured).
                // eslint-disable-next-line @next/next/no-img-element
                <img src={detail.artworkUrl} alt="" className="aspect-video w-28 shrink-0 rounded-md bg-black/40 sm:w-20" width={112} height={63} loading="lazy" decoding="async" />
              ) : null}
              <div className="min-w-0 flex-1">
                <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold text-ink">
                  <span className="min-w-0 break-words sm:truncate">{title}</span>
                  {item.id === playback?.queueItemId ? (
                    <span className="shrink-0">
                      <Badge tone="accent">In the room</Badge>
                    </span>
                  ) : null}
                </p>
                {detail?.subtitle ? <p className="truncate text-xs text-ink-muted">{detail.subtitle}</p> : null}
                <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
                  <button
                    type="button"
                    onClick={() => actions.watchOnMyOwn(item.providerItemId)}
                    disabled={!playerReady}
                    className="inline-flex min-h-6 items-center text-xs font-semibold text-accent-text underline-offset-2 hover:underline disabled:opacity-50"
                  >
                    Watch on my own
                  </button>
                  {canControl ? (
                    <button
                      type="button"
                      onClick={() => send({ type: "load", itemId: item.id })}
                      disabled={busy}
                      className="inline-flex min-h-6 items-center text-xs font-semibold text-accent-text underline-offset-2 hover:underline disabled:opacity-50"
                    >
                      Play for everyone
                    </button>
                  ) : null}
                  <a
                    href={externalItemUrl("youtube", item.providerItemId) ?? undefined}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-6 items-center gap-1 text-xs font-semibold text-ink-muted underline-offset-2 hover:text-ink hover:underline"
                  >
                    Watch on YouTube <ExternalLink className="size-3" aria-hidden="true" />
                  </a>
                  <span className="-my-1 inline-flex items-center">
                    <LikeButton track={{ provider: "youtube", providerId: item.providerItemId }} title={title} className="size-8" />
                    <AddToPlaylistButton track={{ provider: "youtube", providerId: item.providerItemId }} title={title} className="size-8" />
                  </span>
                </div>
              </div>
            </div>
          );
        }}
      />
    </div>
  );
}
