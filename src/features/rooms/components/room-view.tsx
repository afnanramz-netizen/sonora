"use client";

import {
  ArrowLeft,
  Copy,
  Heart,
  Headphones,
  LogOut,
  Mic,
  MicOff,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { AudioWaveform } from "@/components/music/audio-waveform";
import { CoverArt } from "@/components/music/cover-art";
import { usePlayer } from "@/components/providers/player-provider";
import { useToast } from "@/components/providers/toast-provider";
import { ChatPanel } from "@/components/rooms/chat-panel";
import { ParticipantList, type RoomMember } from "@/components/rooms/participant-list";
import { ScreenSharePanel } from "@/components/rooms/screen-share-panel";
import { AvatarGroup } from "@/components/ui/avatar-group";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";
import { IconButton } from "@/components/ui/icon-button";
import { Slider } from "@/components/ui/slider";
import { Tabs, panelId, tabId } from "@/components/ui/tabs";
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard";
import { useLocalStorageState } from "@/hooks/use-local-storage";
import { formatCount, formatDuration } from "@/lib/format";
import { useViewer } from "@/components/providers/auth-provider";
import { getRoom, getTrackView, getUser } from "@/lib/mock-data/lookup";
import { openingMessages, reactionEmojis } from "@/lib/mock-data/messages";
import { participantsForRoom } from "@/lib/mock-data/participants";
import { YOUR_ROOM_ID } from "@/lib/mock-data/rooms";
import { ME_ID } from "@/lib/mock-data/users";
import {
  YOUR_ROOM_STORAGE_KEY,
  defaultYourRoom,
  isYourRoomDraft,
} from "@/lib/mock-data/your-room";
import { hueFromId } from "@/lib/profiles/profile";
import { cn } from "@/lib/utils/cn";
import type { ChatMessage, RoomSummary, UserSummary } from "@/types/content";

/** The sample room that the Create Room dialog opens, built from your saved choices. */
function useYourRoom(): RoomSummary {
  const [draft] = useLocalStorageState(YOUR_ROOM_STORAGE_KEY, defaultYourRoom, isYourRoomDraft);
  return useMemo(
    () => ({
      id: YOUR_ROOM_ID,
      name: draft.name,
      description: "A demo room made from your choices. Only you can see it.",
      hostId: ME_ID,
      category: draft.category,
      listeners: 1,
      live: true,
      isPrivate: draft.isPrivate,
      trackId: "t-glass-skyline",
      cover: { seed: 777, scene: "aurora", hue: 205, hue2: 268 },
      participantIds: [ME_ID],
    }),
    [draft],
  );
}

interface Floater {
  id: number;
  emoji: string;
  x: number;
}

/**
 * A listening room. Everything here is a demonstration: the track is silent,
 * the voice and screen controls change drawings (no microphone, camera or
 * screen is ever accessed), and chat stays in this page's memory.
 */
export function RoomView({ roomId }: { roomId: string }) {
  const yourRoom = useYourRoom();
  const room = roomId === YOUR_ROOM_ID ? yourRoom : getRoom(roomId);
  // The route only renders ids the page accepted, so a missing room cannot happen here.
  if (!room) return null;
  return <RoomContent key={room.id} room={room} />;
}

function RoomContent({ room }: { room: RoomSummary }) {
  const router = useRouter();
  const toast = useToast();
  const reduceMotion = useReducedMotion();
  const { state, trackId, durationSec, dispatch } = usePlayer();
  const { copied, copy } = useCopyToClipboard();

  // In this demo room "you" is the person who is really signed in; everyone else is sample content.
  const { viewer } = useViewer();
  const me = useMemo<UserSummary>(
    () => ({
      id: ME_ID,
      name: viewer.profile.displayName,
      username: viewer.profile.username,
      hue: hueFromId(viewer.profile.id),
    }),
    [viewer.profile.displayName, viewer.profile.username, viewer.profile.id],
  );
  const resolveUser = useCallback((id: string) => (id === ME_ID ? me : getUser(id)), [me]);

  const host = resolveUser(room.hostId);
  const isHost = room.hostId === ME_ID;

  // Put the room's track on when you walk in.
  const joined = useRef<string | null>(null);
  useEffect(() => {
    if (joined.current === room.id) return;
    joined.current = room.id;
    dispatch({ type: "load", trackId: room.trackId });
    if (reduceMotion) dispatch({ type: "pause" });
  }, [room.id, room.trackId, reduceMotion, dispatch]);

  const track = getTrackView(trackId ?? room.trackId) ?? getTrackView(room.trackId);
  const liked = track ? state.liked.includes(track.id) : false;

  /* ---- People and voice (demo) ---- */
  const [micOn, setMicOn] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [sideTab, setSideTab] = useState<"chat" | "people">("chat");
  const [turn, setTurn] = useState(0);

  const base = useMemo(() => participantsForRoom(room), [room]);
  const unmutedIds = useMemo(
    () => base.filter((p) => (p.userId === ME_ID ? micOn : !p.muted)).map((p) => p.userId),
    [base, micOn],
  );

  useEffect(() => {
    if (reduceMotion || unmutedIds.length < 2) return;
    const timer = window.setInterval(() => setTurn((value) => value + 1), 2600);
    return () => window.clearInterval(timer);
  }, [reduceMotion, unmutedIds.length]);

  const speakingId = unmutedIds.length > 0 ? unmutedIds[turn % unmutedIds.length] : undefined;

  const members = useMemo<RoomMember[]>(
    () =>
      base.flatMap((participant) => {
        const user = resolveUser(participant.userId);
        if (!user) return [];
        const muted = participant.userId === ME_ID ? !micOn : participant.muted;
        return [
          {
            user,
            role: participant.role,
            muted,
            speaking: !muted && participant.userId === speakingId,
          },
        ];
      }),
    [base, micOn, speakingId, resolveUser],
  );

  /* ---- Chat and reactions (demo) ---- */
  const [messages, setMessages] = useState<readonly ChatMessage[]>(
    room.id === YOUR_ROOM_ID
      ? [{ id: "m-welcome", authorId: ME_ID, text: `Welcome to ${room.name}!`, minutesAgo: 1 }]
      : openingMessages,
  );
  const nextMessage = useRef(0);
  const sendMessage = useCallback((text: string) => {
    nextMessage.current += 1;
    setMessages((current) => [
      ...current,
      { id: `local-${nextMessage.current}`, authorId: ME_ID, text, minutesAgo: 0 },
    ]);
  }, []);

  const [floaters, setFloaters] = useState<readonly Floater[]>([]);
  const [counts, setCounts] = useState<Readonly<Record<string, number>>>({});
  const nextFloater = useRef(0);
  const react = useCallback(
    (emoji: string) => {
      setCounts((current) => ({ ...current, [emoji]: (current[emoji] ?? 0) + 1 }));
      if (reduceMotion) return;
      nextFloater.current += 1;
      const id = nextFloater.current;
      const floater = { id, emoji, x: 12 + ((id * 37) % 70) };
      setFloaters((current) => [...current, floater].slice(-8));
      window.setTimeout(() => setFloaters((current) => current.filter((item) => item.id !== id)), 2400);
    },
    [reduceMotion],
  );

  /* ---- Actions ---- */
  async function invite() {
    const link = `${window.location.origin}/rooms/${room.id}`;
    const ok = await copy(link);
    toast(
      ok
        ? { title: "Invitation link copied", description: link, tone: "success" }
        : { title: "Could not copy the link", description: "Copy it from the address bar instead.", tone: "warning" },
    );
  }

  function leave() {
    toast({ title: `You left ${room.name}`, description: "Demo room. Nothing was saved.", tone: "info" });
    router.push("/rooms");
  }

  const listenerCount = room.id === YOUR_ROOM_ID ? 1 : room.listeners;
  const VolumeIcon = state.muted || state.volume === 0 ? VolumeX : Volume2;

  return (
    <div>
      {/* Header */}
      <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <Link
            href="/rooms"
            className="inline-flex h-10 items-center gap-2 rounded-full pr-3 text-sm font-semibold text-ink-muted transition-colors hover:text-ink"
          >
            <ArrowLeft className="size-4" aria-hidden="true" /> All rooms
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h1 className="font-display text-[clamp(2.25rem,4.5vw,3.5rem)] leading-[1.05] text-ink">
              {room.name}
            </h1>
            <Badge tone="live">Live</Badge>
            <Badge tone="neutral">{room.category}</Badge>
            {room.isPrivate ? <Badge tone="neutral">Private</Badge> : null}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-muted">
            <span>
              {isHost ? "You are hosting" : "Hosted by"}{" "}
              {!isHost ? <span className="font-semibold text-ink">{host?.name ?? "Someone"}</span> : null}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Headphones className="size-4" aria-hidden="true" />
              {formatCount(listenerCount)} listening (demo)
            </span>
            <AvatarGroup
              users={members.map((member) => member.user)}
              max={5}
              extra={Math.max(0, listenerCount - members.length)}
            />
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <Button variant="secondary" onClick={invite}>
            <Copy className="size-4" aria-hidden="true" /> {copied ? "Link copied" : "Invite"}
          </Button>
          <Button variant="danger" onClick={leave}>
            <LogOut className="size-4" aria-hidden="true" /> Leave
          </Button>
        </div>
      </div>

      <div className="mt-8 grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0 space-y-6">
          {/* Now playing */}
          <GlassCard as="section" strong aria-labelledby="now-playing-heading" className="p-4 sm:p-6">
            <h2 id="now-playing-heading" className="sr-only">
              Now playing in {room.name}
            </h2>
            <div className="grid items-center gap-6 md:grid-cols-[minmax(0,17rem)_minmax(0,1fr)] lg:gap-8">
              <div className="relative mx-auto aspect-square w-full max-w-[17rem] md:max-w-none">
                <div className="size-full overflow-hidden rounded-[1.4rem] shadow-[0_24px_60px_-20px_rgb(0_0_0/0.6)] ring-1 ring-white/15">
                  {track ? <CoverArt spec={track.cover} label={`Cover art of ${track.title}`} /> : null}
                </div>
                <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[1.4rem]" aria-hidden="true">
                  <AnimatePresence>
                    {floaters.map((floater) => (
                      <motion.span
                        key={floater.id}
                        initial={{ opacity: 0, y: 0, scale: 0.6 }}
                        animate={{ opacity: [0, 1, 1, 0], y: -190, scale: [0.6, 1.25, 1, 1] }}
                        transition={{ duration: 2.3, ease: "easeOut" }}
                        className="absolute bottom-4 text-3xl"
                        style={{ left: `${floater.x}%` }}
                      >
                        {floater.emoji}
                      </motion.span>
                    ))}
                  </AnimatePresence>
                </div>
              </div>

              <div className="min-w-0">
                <p className="text-xs font-semibold tracking-[0.14em] text-accent-text uppercase">Now playing</p>
                <h3 className="font-display mt-2 text-4xl leading-tight text-ink sm:text-5xl">{track?.title}</h3>
                <p className="mt-1 text-base text-ink-muted">{track?.artistName}</p>

                <AudioWaveform playing={state.playing} bars={64} seed={track?.cover.seed ?? 1} className="mt-5 h-16 w-full" />

                <div className="mt-2 flex items-center gap-3">
                  <span className="w-10 text-right text-xs text-ink-faint tabular-nums">
                    {formatDuration(state.positionSec)}
                  </span>
                  <Slider
                    label="Track progress"
                    value={Math.floor(state.positionSec)}
                    max={durationSec}
                    onChange={(value) => dispatch({ type: "seek", positionSec: value })}
                    valueText={`${formatDuration(state.positionSec)} of ${formatDuration(durationSec)}`}
                  />
                  <span className="w-10 text-xs text-ink-faint tabular-nums">{formatDuration(durationSec)}</span>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3">
                  <div className="flex items-center gap-2">
                    <IconButton label="Previous track" onClick={() => dispatch({ type: "previous" })}>
                      <SkipBack className="size-5 fill-current" aria-hidden="true" />
                    </IconButton>
                    <IconButton
                      label={state.playing ? "Pause" : "Play"}
                      tone="primary"
                      size="lg"
                      onClick={() => dispatch({ type: "toggle" })}
                    >
                      {state.playing ? <Pause className="size-6 fill-current" aria-hidden="true" /> : <Play className="size-6 translate-x-0.5 fill-current" aria-hidden="true" />}
                    </IconButton>
                    <IconButton label="Next track" onClick={() => dispatch({ type: "next" })}>
                      <SkipForward className="size-5 fill-current" aria-hidden="true" />
                    </IconButton>
                    {track ? (
                      <IconButton
                        label={liked ? "Remove from liked songs" : "Add to liked songs"}
                        aria-pressed={liked}
                        onClick={() => dispatch({ type: "toggleLike", trackId: track.id })}
                        className={cn(liked && "text-danger")}
                      >
                        <Heart className={cn("size-5", liked && "fill-current")} aria-hidden="true" />
                      </IconButton>
                    ) : null}
                  </div>
                  <div className="flex min-w-40 flex-1 items-center gap-2 sm:max-w-56">
                    <IconButton label={state.muted ? "Unmute room audio" : "Mute room audio"} size="sm" onClick={() => dispatch({ type: "toggleMute" })}>
                      <VolumeIcon className="size-[18px]" aria-hidden="true" />
                    </IconButton>
                    <Slider
                      label="Volume"
                      value={Math.round((state.muted ? 0 : state.volume) * 100)}
                      onChange={(value) => dispatch({ type: "setVolume", volume: value / 100 })}
                      valueText={`${Math.round((state.muted ? 0 : state.volume) * 100)} percent`}
                    />
                  </div>
                </div>
                <p className="mt-4 text-xs text-ink-faint">Demo player: no sound plays in this preview.</p>
              </div>
            </div>
          </GlassCard>

          {/* Voice and audio demo controls */}
          <GlassCard as="section" aria-labelledby="voice-heading" padded>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 id="voice-heading" className="text-lg font-bold text-ink">
                  Voice and audio
                </h2>
                <p className="mt-0.5 text-sm text-ink-muted">
                  Demo controls. Your microphone is never used and nothing is heard by anyone.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setMicOn((value) => !value)}
                  aria-pressed={micOn}
                  className={cn(
                    "inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-semibold transition-colors",
                    micOn
                      ? "border-success/45 bg-success/15 text-success"
                      : "glass text-ink hover:border-accent/60",
                  )}
                >
                  {micOn ? <Mic className="size-4" aria-hidden="true" /> : <MicOff className="size-4" aria-hidden="true" />}
                  {micOn ? "Mic on (demo)" : "Mic off (demo)"}
                </button>
                <button
                  type="button"
                  onClick={() => dispatch({ type: "toggleMute" })}
                  aria-pressed={!state.muted}
                  className={cn(
                    "inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-semibold transition-colors",
                    !state.muted
                      ? "border-accent/45 bg-accent/10 text-accent-text"
                      : "glass text-ink hover:border-accent/60",
                  )}
                >
                  <VolumeIcon className="size-4" aria-hidden="true" />
                  {state.muted ? "Room audio off" : "Room audio on"}
                </button>
              </div>
            </div>
          </GlassCard>

          <ScreenSharePanel
            sharing={sharing}
            onStart={() => {
              setSharing(true);
              toast({ title: "Demo screen share started", description: "A sample window is shown. Nothing is captured.", tone: "info" });
            }}
            onStop={() => setSharing(false)}
          />
        </div>

        {/* Chat and people */}
        <GlassCard as="aside" aria-label="Chat and people" className="flex h-[36rem] min-h-0 flex-col p-4 xl:sticky xl:top-6 xl:h-[calc(100dvh-9rem)] xl:max-h-[46rem]">
          <Tabs
            variant="underline"
            prefix="room-side"
            label="Chat or people"
            value={sideTab}
            onChange={(id) => setSideTab(id as "chat" | "people")}
            tabs={[
              { id: "chat", label: "Chat" },
              { id: "people", label: `People (${members.length})` },
            ]}
          />
          <div
            role="tabpanel"
            id={panelId("room-side", sideTab)}
            aria-labelledby={tabId("room-side", sideTab)}
            className="mt-4 flex min-h-0 flex-1 flex-col"
          >
            {sideTab === "chat" ? (
              <>
                <ChatPanel messages={messages} selfId={ME_ID} resolveUser={resolveUser} onSend={sendMessage} className="flex-1" />
              </>
            ) : (
              <div className="min-h-0 flex-1 overflow-y-auto">
                <ParticipantList members={members} selfId={ME_ID} />
                {members.length === 1 ? (
                  <p className="mt-4 rounded-control border border-dashed border-border-strong p-4 text-sm text-ink-muted">
                    It is just you for now. Use <span className="font-semibold text-ink">Invite</span> to copy this room&apos;s link.
                  </p>
                ) : null}
                <p className="mt-4 px-2.5 text-xs text-ink-faint">People and voice activity are sample content.</p>
              </div>
            )}
          </div>

          {/* Reactions */}
          <div className="mt-3 border-t border-border pt-3">
            <p id="reactions-label" className="mb-2 px-1 text-xs font-semibold text-ink-muted">
              Reactions
            </p>
            <div role="group" aria-labelledby="reactions-label" className="flex flex-wrap gap-1.5">
              {reactionEmojis.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => react(emoji)}
                  aria-label={`React with ${emoji}${counts[emoji] ? `, ${counts[emoji]} so far` : ""}`}
                  className="glass flex h-10 min-w-10 items-center justify-center gap-1 rounded-full px-2.5 text-lg transition-transform hover:-translate-y-0.5 hover:border-accent/60 active:scale-90"
                >
                  <span aria-hidden="true">{emoji}</span>
                  {counts[emoji] ? <span className="text-xs font-bold text-ink-muted tabular-nums">{counts[emoji]}</span> : null}
                </button>
              ))}
            </div>
          </div>
        </GlassCard>
      </div>
    </div>
  );
}
