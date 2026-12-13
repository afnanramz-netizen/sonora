import { Crown, DoorClosed, DoorOpen, LogOut, Settings2, ShieldCheck, UserMinus, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { GlassCard } from "@/components/ui/glass-card";
import { RelativeTime } from "@/components/ui/relative-time";
import type { RoomEvent, RoomEventKind } from "@/lib/rooms/types";

const ICONS: Record<RoomEventKind, LucideIcon> = {
  joined: DoorOpen,
  left: LogOut,
  removed: UserMinus,
  role_changed: ShieldCheck,
  host_transferred: Crown,
  settings_updated: Settings2,
  closed: DoorClosed,
};

/** One event as a sentence. A deleted account has no name, so it reads "Someone". */
function describe(event: RoomEvent, viewerId: string): ReactNode {
  const name = (id: string | null, text: string | null) => (id === viewerId ? "You" : (text ?? "Someone"));
  const actor = name(event.actorId, event.actorName);
  const subject = event.subjectId === viewerId ? "you" : (event.subjectName ?? "someone");
  switch (event.kind) {
    case "joined":
      return <><b>{actor}</b> joined</>;
    case "left":
      return <><b>{actor}</b> left</>;
    case "removed":
      return <><b>{actor}</b> removed <b>{subject}</b></>;
    case "role_changed":
      return event.detail === "co_host" ? <><b>{actor}</b> made <b>{subject}</b> a moderator</> : <><b>{actor}</b> made <b>{subject}</b> a member</>;
    case "host_transferred":
      return <><b>{actor}</b> made <b>{subject}</b> the host</>;
    case "settings_updated":
      return <><b>{actor}</b> changed the room&apos;s settings</>;
    case "closed":
      return <><b>{actor}</b> closed the room</>;
  }
}

/** What happened in the room, newest first. Written by the database, so it cannot be edited or faked from the browser. */
export function ActivityPanel({ events, viewerId }: { events: readonly RoomEvent[]; viewerId: string }) {
  return (
    <GlassCard as="section" aria-labelledby="activity-heading" padded>
      <h2 id="activity-heading" className="font-display text-2xl text-ink">
        Room activity
      </h2>
      {events.length === 0 ? (
        <p className="mt-3 text-sm text-ink-muted">Nothing has happened yet. Joins, leaves and changes show up here.</p>
      ) : (
        <ul className="mt-4 max-h-80 space-y-3 overflow-y-auto pr-1">
          {events.map((event) => {
            const Icon = ICONS[event.kind];
            return (
              <li key={event.id} className="flex items-start gap-3">
                <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-border-strong bg-ink/5 text-accent-text" aria-hidden="true">
                  <Icon className="size-3.5" />
                </span>
                <p className="min-w-0 text-sm leading-5 text-ink-muted [&_b]:font-semibold [&_b]:text-ink">
                  {describe(event, viewerId)}
                  <RelativeTime iso={event.createdAt} className="block text-xs text-ink-faint" />
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </GlassCard>
  );
}
