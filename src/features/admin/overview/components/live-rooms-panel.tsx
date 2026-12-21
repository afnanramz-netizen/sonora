"use client";

import { ChevronLeft, ChevronRight, ExternalLink, Lock, Mic, MonitorUp, RefreshCw, Headphones, Radio } from "lucide-react";

import { AdminBadge, AdminButton, AdminCard, AdminEmptyState, AdminErrorState } from "../../components/primitives";
import { formatNumber, relativeTime } from "../format";
import type { Loaded, LiveRoomRow, LiveRoomsPage } from "../types";

const COLUMNS = "md:grid md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,1.1fr)_4.75rem_auto] md:items-center md:gap-3";

function nowPlayingText(room: LiveRoomRow): string {
  if (room.isPrivate) return "Hidden (private room)";
  if (room.nowPlaying) return `${room.source === "youtube" ? "YouTube" : "Song"} ${room.nowPlaying}`;
  if (room.source === "spotify") return "Not shared: each member plays their own";
  return "Nothing playing";
}

function Row({ room, now }: { room: LiveRoomRow; now: number }) {
  const label = (text: string) => <span className="cr-label mb-0.5 block md:hidden">{text}</span>;
  return (
    <li className={`${COLUMNS} flex flex-col gap-2.5 border-b border-[var(--cr-line)] py-3.5 last:border-0`}>
      <div className="min-w-0">
        <p className="flex min-w-0 items-center gap-2 text-sm font-semibold">
          <span className="cr-dot" data-tone="ok" data-pulse="true" aria-hidden="true" />
          <span className="truncate">{room.isPrivate ? "Private room" : (room.name ?? "Untitled room")}</span>
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-1.5">
          <AdminBadge tone="ok">Live</AdminBadge>
          <AdminBadge tone={room.isPrivate ? "warn" : "neutral"}>
            {room.isPrivate ? <Lock className="size-3" aria-hidden="true" /> : null}
            {room.isPrivate ? "Private" : "Public"}
          </AdminBadge>
          <span className="sr-only">Source: {room.source}</span>
        </p>
      </div>
      <div className="min-w-0 text-sm">
        {label("Owner")}
        {room.owner ? <span className="block truncate" title={room.owner}>{room.owner}</span> : <span className="text-[var(--cr-faint)]">{room.isPrivate ? "Hidden" : "Unknown"}</span>}
      </div>
      <div className="text-sm">
        {label("Participants")}
        <p className="cr-num font-medium">
          {formatNumber(room.members)} <span className="font-normal text-[var(--cr-faint)]">of {formatNumber(room.maxMembers)}</span>
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-[var(--cr-muted)]">
          {room.listening > 0 ? (
            <span className="flex items-center gap-1" title="Listening now">
              <Headphones className="size-3" aria-hidden="true" /> {room.listening}
              <span className="sr-only"> listening</span>
            </span>
          ) : null}
          {room.inVoice > 0 ? (
            <span className="flex items-center gap-1" title="In a voice call">
              <Mic className="size-3" aria-hidden="true" /> {room.inVoice}
              <span className="sr-only"> in a call</span>
            </span>
          ) : null}
          {room.sharing ? (
            <span className="flex items-center gap-1" title="Someone is sharing their screen">
              <MonitorUp className="size-3" aria-hidden="true" /> <span>Screen</span>
            </span>
          ) : null}
        </p>
      </div>
      <div className="min-w-0 text-sm">
        {label("Now playing")}
        <span className={`line-clamp-2 text-xs leading-5 ${room.nowPlaying ? "" : "text-[var(--cr-muted)]"}`} title={nowPlayingText(room)}>
          {nowPlayingText(room)}
        </span>
      </div>
      <div className="text-sm text-[var(--cr-muted)]">
        {label("Created")}
        <time dateTime={room.createdAt} title={new Date(room.createdAt).toUTCString()}>
          {relativeTime(room.createdAt, now)}
        </time>
      </div>
      <div className="md:text-right">
        {room.isPrivate ? (
          <AdminButton tone="ghost" data-size="sm" disabled className="whitespace-nowrap" title="A private room's contents stay private: it is not opened from the Control Room.">
            View room
          </AdminButton>
        ) : (
          <a href={`/rooms/${room.id}`} target="_blank" rel="noopener noreferrer" data-tone="secondary" data-size="sm" className="cr-btn whitespace-nowrap">
            View room <ExternalLink className="size-3.5" aria-hidden="true" />
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}
      </div>
    </li>
  );
}

/** The rooms that are live now: someone listening, in a call or sharing a screen. A private room shows its numbers only. */
export function LiveRoomsPanel({
  allowed,
  result,
  loading,
  now,
  onPage,
  onRefresh,
}: {
  allowed: boolean;
  result: Loaded<LiveRoomsPage> | null;
  loading: boolean;
  now: number;
  onPage: (offset: number) => void;
  onRefresh: () => void;
}) {
  const page = result?.ok ? result.data : null;
  const from = page ? page.offset + 1 : 0;
  const to = page ? page.offset + page.rows.length : 0;
  return (
    <AdminCard
      title="Live Listening Rooms"
      className="min-w-0"
      action={
        allowed ? (
          <AdminButton tone="ghost" data-size="sm" onClick={onRefresh} disabled={loading} aria-label="Refresh the live rooms">
            <RefreshCw className={`size-3.5 ${loading ? "cr-spin" : ""}`} aria-hidden="true" /> Refresh
          </AdminButton>
        ) : null
      }
    >
      {!allowed ? (
        <AdminEmptyState title="Not part of your role" icon={<Radio className="size-6" />}>
          Rooms are shown to administrators, moderators and support. The number of live rooms is still on the card above.
        </AdminEmptyState>
      ) : result === null ? (
        <div className="space-y-3" role="status" aria-label="Loading the live rooms">
          {[0, 1, 2].map((i) => (
            <div key={i} className="cr-skeleton h-14" />
          ))}
        </div>
      ) : !result.ok ? (
        <AdminErrorState title="The live rooms could not be loaded">
          {result.reason}
          <div className="mt-3">
            <AdminButton data-size="sm" onClick={onRefresh}>
              Try again
            </AdminButton>
          </div>
        </AdminErrorState>
      ) : page!.rows.length === 0 ? (
        <AdminEmptyState title={page!.offset > 0 ? "No more rooms" : "No room is live right now"} icon={<Radio className="size-6" />}>
          {page!.offset > 0 ? (
            <AdminButton data-size="sm" onClick={() => onPage(0)}>
              Back to the first page
            </AdminButton>
          ) : (
            "A room appears here while someone is listening, in a call or sharing a screen in it."
          )}
        </AdminEmptyState>
      ) : (
        <div aria-busy={loading} className={loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
          <div className={`${COLUMNS} cr-label hidden border-b border-[var(--cr-line)] pb-2`} aria-hidden="true">
            <span>Room</span>
            <span>Owner</span>
            <span>Participants</span>
            <span>Now playing</span>
            <span>Created</span>
            <span />
          </div>
          <ul aria-label="Rooms that are live now">
            {page!.rows.map((room) => (
              <Row key={room.id} room={room} now={now} />
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--cr-muted)]">
            <p className="cr-num">
              {from}–{to} of {formatNumber(page!.total)}
            </p>
            <div className="flex gap-1.5">
              <AdminButton data-size="sm" disabled={loading || page!.offset === 0} onClick={() => onPage(Math.max(0, page!.offset - page!.limit))} aria-label="Previous rooms">
                <ChevronLeft className="size-4" aria-hidden="true" />
              </AdminButton>
              <AdminButton data-size="sm" disabled={loading || to >= page!.total} onClick={() => onPage(page!.offset + page!.limit)} aria-label="Next rooms">
                <ChevronRight className="size-4" aria-hidden="true" />
              </AdminButton>
            </div>
          </div>
        </div>
      )}
    </AdminCard>
  );
}
