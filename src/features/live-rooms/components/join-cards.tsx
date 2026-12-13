"use client";

import { DoorOpen, KeyRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form-alert";
import { GlassCard } from "@/components/ui/glass-card";
import { TextField } from "@/components/ui/text-field";
import { joinByCodeAction, joinRoomAction } from "@/features/live-rooms/actions";
import { getSourceCapabilities } from "@/lib/music/sources/capabilities";
import type { LiveRoomSummary } from "@/lib/rooms/types";

import { SourceBadge } from "./source-badge";

/** A public room the viewer has not joined: say what it is, then let them choose to join. */
export function JoinPublicRoom({ room }: { room: LiveRoomSummary }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const capabilities = getSourceCapabilities(room.source);

  function join() {
    setError(null);
    startTransition(async () => {
      const result = await joinRoomAction({ roomId: room.id });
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
      {error ? <FormAlert tone="danger" className="mt-4">{error}</FormAlert> : null}
      <Button className="mt-5" disabled={pending} onClick={join}>
        <DoorOpen className="size-4" aria-hidden="true" /> {pending ? "Joining…" : "Join room"}
      </Button>
    </GlassCard>
  );
}

/** Opening an invite link never joins by itself: the person confirms first. */
export function JoinWithInvite({ code }: { code: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function join() {
    setError(null);
    startTransition(async () => {
      const result = await joinByCodeAction({ code });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      router.replace(`/rooms/${result.data.roomId}`);
    });
  }

  return (
    <GlassCard strong padded className="mx-auto max-w-xl">
      <p className="text-xs font-semibold tracking-[0.14em] text-accent-text uppercase">Invitation</p>
      <h1 className="font-display mt-2 text-4xl text-ink">You have been invited to a room</h1>
      <p className="mt-3 text-sm leading-6 text-ink-muted">
        Joining shows you the room&apos;s queue and members, and lets other members see your name and picture. You can leave at
        any time.
      </p>
      {error ? <FormAlert tone="danger" className="mt-4">{error}</FormAlert> : null}
      <Button className="mt-5" disabled={pending} onClick={join}>
        <DoorOpen className="size-4" aria-hidden="true" /> {pending ? "Joining…" : "Join room"}
      </Button>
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
      const result = await joinByCodeAction({ code: value });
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
