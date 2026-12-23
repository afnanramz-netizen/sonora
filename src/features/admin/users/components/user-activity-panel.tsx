import { Disc3, DoorOpen, Heart, ListMusic, LogIn, MessageSquare, Music, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { AdminCard } from "../../components/primitives";
import { formatMinutes, formatNumber } from "../../overview/format";
import { utcDateTime } from "../format";
import type { UserDetail } from "../types";

function Tile({ icon: Icon, label, value, hint }: { icon: LucideIcon; label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-[var(--cr-line)] bg-[rgb(255_255_255/0.025)] p-3.5">
      <p className="flex items-center gap-2 text-xs text-[var(--cr-faint)]">
        <Icon className="size-3.5 text-[var(--cr-accent-text)]" aria-hidden="true" /> {label}
      </p>
      <p className="cr-num mt-1.5 text-xl font-semibold">{value}</p>
      {hint ? <p className="mt-0.5 text-xs text-[var(--cr-faint)]">{hint}</p> : null}
    </div>
  );
}

const RECENT_WORDS = { room_created: "Opened a listening room", room_joined: "Joined a room", playlist_created: "Made a playlist", listened: "Listened in a room" } as const;

/**
 * What the database holds about this person, from the tables that really exist. Nothing is estimated. "Recorded" matters:
 * a person who listens with their own Spotify, or just opens SONORA, leaves no record, so a low number is not proof that
 * they were not here.
 */
export function UserActivityPanel({ detail }: { detail: UserDetail }) {
  const a = detail.activity;
  return (
    <AdminCard title="Account activity">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Tile icon={Disc3} label="Listening sessions" value={formatNumber(a.listeningSessions)} hint={a.lastListenedAt ? `Last: ${utcDateTime(a.lastListenedAt)}` : "None recorded"} />
        <Tile icon={Music} label="Time listening" value={formatMinutes(a.listeningMinutes)} hint={`${formatNumber(a.songsListened)} different songs`} />
        <Tile icon={DoorOpen} label="Rooms created" value={formatNumber(a.roomsHosted)} />
        <Tile icon={LogIn} label="Rooms joined now" value={formatNumber(a.roomsJoined)} hint="Rooms they are a member of" />
        <Tile icon={ListMusic} label="Playlists created" value={formatNumber(a.playlists)} />
        <Tile icon={Heart} label="Songs liked" value={formatNumber(a.songsLiked)} />
        <Tile icon={Users} label="Friends" value={formatNumber(a.friends)} hint={`${formatNumber(a.followers)} followers · ${formatNumber(a.following)} following`} />
        <Tile icon={MessageSquare} label="Messages sent" value={formatNumber(a.messagesSent)} hint="A count only; messages are never shown here" />
      </div>

      <h3 className="mt-6 mb-2 text-sm font-semibold">Recent activity</h3>
      {detail.recent.length === 0 ? (
        <p className="text-sm text-[var(--cr-muted)]">Nothing recorded yet.</p>
      ) : (
        <ol className="divide-y divide-[var(--cr-line)]">
          {detail.recent.map((event, index) => (
            <li key={`${event.kind}-${event.at}-${index}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2 text-sm">
              <span>
                {RECENT_WORDS[event.kind]}
                {event.kind === "listened" && event.minutes ? ` for ${event.minutes} min` : ""}
                {event.label ? <span className="text-[var(--cr-muted)]">: {event.label}</span> : event.isPrivate ? <span className="text-[var(--cr-faint)]"> (private)</span> : null}
              </span>
              <time dateTime={event.at} className="text-xs text-[var(--cr-faint)]">
                {utcDateTime(event.at)}
              </time>
            </li>
          ))}
        </ol>
      )}
      <p className="mt-4 rounded-lg border border-[var(--cr-line)] px-3 py-2 text-xs leading-5 text-[var(--cr-muted)]">
        These are SONORA&apos;s records, not a measure of use. Opening the app, or listening with Spotify on their own, leaves no record, and a private room or playlist is never named here.
      </p>
    </AdminCard>
  );
}
