"use client";

import { DoorOpen, Flag, KeyRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";

import Link from "next/link";

import { Button, buttonClasses } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form-alert";
import { GlassCard } from "@/components/ui/glass-card";
import { TextField } from "@/components/ui/text-field";
import { joinByCodeAction, joinRoomAction } from "@/features/live-rooms/actions";
import { getSourceCapabilities } from "@/lib/music/sources/capabilities";
import { ActivityIndicators, ModeratorStrip, TagChips } from "@/features/discovery/components/community-bits";
import { ReportRoomDialog } from "@/features/discovery/components/report-room-dialog";
import type { LinkPreview, LiveRoomSummary, RoomCommunity } from "@/lib/rooms/types";

import { RoomCover } from "./room-cover";
import { SourceBadge } from "./source-badge";
import { attempt } from "@/lib/actions/attempt";

/** A public room the viewer has not joined: say what it is, then let them choose to join. */
export function JoinPublicRoom({ room, community = null }: { room: LiveRoomSummary; community?: RoomCommunity | null }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const capabilities = getSourceCapabilities(room.source);

  function join() {
    setError(null);
    startTransition(async () => {
      const result = await attempt(() => joinRoomAction({ roomId: room.id }));
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      router.refresh();
    });
  }

  return (
    <GlassCard strong padded className="mx-auto max-w-xl">
      <p className="text-xs font-semibold tracking-[0.14em] text-accent-text uppercase">Public room</p>
      <h1 className="font-display mt-2 text-4xl text-ink">{room.name}</h1>
      <div className="mt-3">
        <SourceBadge source={room.source} showMode />
      </div>
      <p className="mt-4 text-sm leading-6 text-ink-muted">{capabilities.summary}</p>
      {community ? (
        <div className="mt-4 space-y-3">
          <TagChips tags={community.tags} hrefFor={(tag) => `/rooms?tag=${encodeURIComponent(tag)}`} />
          <ModeratorStrip moderators={community.moderators} />
          <ActivityIndicators community={community} />
        </div>
      ) : null}
      {error ? <FormAlert tone="danger" className="mt-4">{error}</FormAlert> : null}
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button disabled={pending} onClick={join}>
          <DoorOpen className="size-4" aria-hidden="true" /> {pending ? "Joining…" : "Join room"}
        </Button>
        {community ? (
          <Button variant="ghost" onClick={() => setReporting(true)}>
            <Flag className="size-4" aria-hidden="true" /> Report room
          </Button>
        ) : null}
      </div>
      {community ? <ReportRoomDialog open={reporting} onClose={() => setReporting(false)} roomId={room.id} roomName={room.name} /> : null}
    </GlassCard>
  );
}

const LINK_PROBLEMS: Record<Exclude<LinkPreview["state"], "valid">, { title: string; text: string }> = {
  closed: { title: "This room is closed", text: "The host closed the room, so no one new can join." },
  revoked: { title: "This link was switched off", text: "Whoever made it, or the host, turned it off. Ask them for a new one." },
  expired: { title: "This link has expired", text: "Invitation links only work for a while. Ask for a new one." },
  used_up: { title: "This link has been used up", text: "It was good for a limited number of people and they have all joined. Ask for a new one." },
};

/**
 * Opening an invite link never joins by itself: the person sees what the room is
 * (when the link is a current one) and confirms. A link that no longer works says
 * why in plain words, without revealing anything about the room.
 */
export function JoinWithInvite({ secret, preview }: { secret: string; preview: LinkPreview | null }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function join() {
    setError(null);
    startTransition(async () => {
      const result = await attempt(() => joinByCodeAction({ code: secret }));
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      router.replace(`/rooms/${result.data.roomId}`);
    });
  }

  // Old permanent codes have no preview; links that do not exist look like this too.
  const problem = preview && preview.state !== "valid" ? LINK_PROBLEMS[preview.state] : null;
  const full = preview ? preview.memberCount >= preview.maxMembers : false;

  return (
    <GlassCard strong padded className="mx-auto max-w-xl">
      <p className="text-xs font-semibold tracking-[0.14em] text-accent-text uppercase">Invitation</p>
      {problem ? (
        <>
          <h1 className="font-display mt-2 text-4xl text-ink">{problem.title}</h1>
          <p className="mt-3 text-sm leading-6 text-ink-muted">{problem.text}</p>
          <Link href="/rooms" className={buttonClasses({ size: "md", className: "mt-5" })}>
            Back to rooms
          </Link>
        </>
      ) : (
        <>
          {preview ? (
            <div className="mt-3 flex items-center gap-4">
              <RoomCover roomId={preview.roomId} coverUrl={preview.coverUrl} className="size-24 shrink-0 rounded-control" />
              <div className="min-w-0">
                <h1 className="font-display text-3xl leading-tight text-ink">{preview.roomName}</h1>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <SourceBadge source={preview.source} />
                  <span className="text-sm text-ink-muted">
                    {preview.memberCount} / {preview.maxMembers} people
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <h1 className="font-display mt-2 text-4xl text-ink">You have been invited to a room</h1>
          )}
          <p className="mt-4 text-sm leading-6 text-ink-muted">
            Joining shows you the room&apos;s queue and members, and lets other members see your name and picture. You can leave at any time.
          </p>
          {full ? <FormAlert tone="info" className="mt-4">This room is full right now. You can try again when someone leaves.</FormAlert> : null}
          {error ? <FormAlert tone="danger" className="mt-4">{error}</FormAlert> : null}
          <Button className="mt-5" disabled={pending || full} onClick={join}>
            <DoorOpen className="size-4" aria-hidden="true" /> {pending ? "Joining…" : "Join room"}
          </Button>
        </>
      )}
    </GlassCard>
  );
}

/** "Have an invite link or code?" on the Rooms page. */
export function JoinByCodeForm() {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await attempt(() => joinByCodeAction({ code: value }));
      if (!result.ok) {
        setError(result.error.fieldErrors?.code?.[0] ?? result.error.message);
        return;
      }
      setValue("");
      router.push(`/rooms/${result.data.roomId}`);
    });
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <TextField
        className="min-w-0 flex-1"
        label="Have an invite link or code?"
        name="invite"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder="Paste it here"
        autoComplete="off"
        spellCheck={false}
        icon={<KeyRound className="size-[18px]" />}
        error={error ?? undefined}
      />
      <Button type="submit" variant="secondary" disabled={pending || value.trim() === ""}>
        {pending ? "Joining…" : "Join"}
      </Button>
    </form>
  );
}
