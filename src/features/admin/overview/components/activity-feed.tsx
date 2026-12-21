"use client";

import { DoorClosed, DoorOpen, ListPlus, LogIn, Music, UserPlus, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { AdminBadge, AdminButton, AdminCard, AdminEmptyState, AdminErrorState } from "../../components/primitives";
import { relativeTime } from "../format";
import type { ActivityEvent, ActivityKind, Loaded } from "../types";
import type { PulseStatus } from "../use-admin-pulse";

const ICON: Record<ActivityKind, LucideIcon> = {
  user_registered: UserPlus,
  room_created: DoorOpen,
  room_joined: LogIn,
  playlist_created: ListPlus,
  song_played: Music,
  room_closed: DoorClosed,
};

function Bold({ children }: { children: ReactNode }) {
  return <span className="font-semibold text-[var(--cr-text)]">{children}</span>;
}

/** The sentence for an event, and what it refers to. A private room or playlist is never named. */
export function describeEvent(event: ActivityEvent): { text: ReactNode; reference: string } {
  const who = event.actorName ? <Bold>{event.actorName}</Bold> : "A member";
  const room = event.entityLabel ?? "Private room";
  switch (event.kind) {
    case "user_registered":
      return { text: <>{who} joined SONORA</>, reference: event.entityLabel ?? "New member" };
    case "room_created":
      return { text: <>{who} opened a listening room</>, reference: room };
    case "room_joined":
      return { text: event.isPrivate ? <>Someone joined a private room</> : <>{who} joined a room</>, reference: room };
    case "playlist_created":
      return { text: <>{who} created a playlist</>, reference: event.entityLabel ?? "Private playlist" };
    case "song_played":
      return { text: <>A song started in a room</>, reference: room };
    case "room_closed":
      return { text: event.isPrivate ? <>A private room was closed</> : <>A room was closed</>, reference: room };
  }
}

export const eventKey = (event: ActivityEvent) => `${event.kind}|${event.entityId}|${event.at}|${event.actorUsername ?? ""}`;

/** What has just happened on SONORA, newest first. New events slide in by themselves when the live channel is joined. */
export function ActivityFeed({
  result,
  events,
  more,
  loading,
  loadingMore,
  fresh,
  pulse,
  now,
  onMore,
  onRetry,
}: {
  result: Loaded<unknown> | null;
  events: readonly ActivityEvent[];
  more: boolean;
  loading: boolean;
  loadingMore: boolean;
  fresh: ReadonlySet<string>;
  pulse: PulseStatus;
  now: number;
  onMore: () => void;
  onRetry: () => void;
}) {
  return (
    <AdminCard
      title="Recent Platform Activity"
      className="flex h-full min-w-0 flex-col"
      action={
        pulse === "live" ? (
          <AdminBadge tone="ok">
            <span className="cr-dot" data-tone="ok" data-pulse="true" aria-hidden="true" /> Live
          </AdminBadge>
        ) : pulse === "connecting" ? (
          <AdminBadge>Connecting…</AdminBadge>
        ) : (
          <AdminBadge tone="warn">Checks every 30 s</AdminBadge>
        )
      }
    >
      {result === null ? (
        <div className="space-y-3" role="status" aria-label="Loading the activity">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="cr-skeleton h-11" />
          ))}
        </div>
      ) : !result.ok ? (
        <AdminErrorState title="The activity could not be loaded">
          {result.reason}
          <div className="mt-3">
            <AdminButton data-size="sm" onClick={onRetry}>
              Try again
            </AdminButton>
          </div>
        </AdminErrorState>
      ) : events.length === 0 ? (
        <AdminEmptyState title="Nothing has happened yet">New members, rooms, playlists and songs will appear here as they happen.</AdminEmptyState>
      ) : (
        <div aria-busy={loading} className={loading ? "opacity-70 transition-opacity" : "transition-opacity"}>
          <ol className="max-h-[44rem] overflow-y-auto pr-1" aria-label="Events, newest first">
            {events.map((event) => {
              const Icon = ICON[event.kind];
              const { text, reference } = describeEvent(event);
              return (
                <li key={eventKey(event)} className={`flex gap-3 rounded-lg border-b border-[var(--cr-line)] px-1 py-3 last:border-0 ${fresh.has(eventKey(event)) ? "cr-fresh" : ""}`}>
                  <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg border border-[var(--cr-line)] bg-[rgb(255_255_255/0.04)] text-[var(--cr-accent-text)]" aria-hidden="true">
                    <Icon className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm leading-5 text-[var(--cr-muted)]">{text}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                      <span className="max-w-full truncate rounded-md border border-[var(--cr-line)] bg-[rgb(255_255_255/0.03)] px-1.5 py-0.5 text-[var(--cr-muted)]" title={reference}>
                        {reference}
                      </span>
                      <time dateTime={event.at} title={new Date(event.at).toUTCString()} className="text-[var(--cr-faint)]">
                        {relativeTime(event.at, now)}
                      </time>
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
          {more ? (
            <div className="mt-3 text-center">
              <AdminButton data-size="sm" onClick={onMore} disabled={loadingMore}>
                {loadingMore ? "Loading…" : "Show older activity"}
              </AdminButton>
            </div>
          ) : (
            <p className="mt-3 text-center text-xs text-[var(--cr-faint)]">That is everything recorded.</p>
          )}
        </div>
      )}
    </AdminCard>
  );
}
