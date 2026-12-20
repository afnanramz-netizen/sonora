import { Disc3, Flag, ListMusic, Radio, UserCheck, Users } from "lucide-react";
import type { Metadata } from "next";

import { ActivityChart } from "@/features/admin/components/activity-chart";
import { AdminAvatar, AdminBadge, AdminCard, AdminEmptyState, AdminErrorState, AdminPageHeader, AdminStatCard, AdminTable } from "@/features/admin/components/primitives";
import { loadActivity, loadLiveRooms, loadMetrics, loadModeration, loadPopularTracks, loadRegistrations, systemChecks, type Loaded } from "@/features/admin/data";
import { requireAdmin } from "@/features/admin/guard";
import { can } from "@/features/admin/roles";

export const metadata: Metadata = { title: "Dashboard" };

const when = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const NOT_YOURS: Loaded<never> = { ok: false, reason: "Your role does not include this." };

/** A section whose data did not arrive says why; it never pretends to be empty. */
function Section<T>({ title, result, children }: { title: string; result: Loaded<T>; children: (data: T) => React.ReactNode }) {
  return <AdminCard title={title}>{result.ok ? children(result.data) : <AdminErrorState title="Unavailable">{result.reason}</AdminErrorState>}</AdminCard>;
}

export default async function AdminDashboardPage() {
  const { role } = await requireAdmin("dashboard.view", "/admin/dashboard");
  const [metrics, activity, live, registrations, tracks, moderation] = await Promise.all([
    loadMetrics(),
    loadActivity(),
    can(role, "rooms.view") ? loadLiveRooms() : NOT_YOURS,
    can(role, "users.view") ? loadRegistrations() : NOT_YOURS,
    can(role, "music.view") ? loadPopularTracks() : NOT_YOURS,
    can(role, "moderation.view") ? loadModeration() : NOT_YOURS,
  ]);

  const m = metrics.ok ? metrics.data : null;
  const why = metrics.ok ? undefined : metrics.reason;
  const cards = [
    { label: "Total Users", value: m?.totalUsers, note: "Accounts with a profile.", icon: <Users className="size-4" /> },
    { label: "Active Users", value: m?.activeUsers30d, note: m ? `Opened SONORA in the last 30 days. ${m.onlineNow} online now.` : undefined, icon: <UserCheck className="size-4" /> },
    { label: "Live Listening Rooms", value: m?.liveRooms, note: "Someone listening, talking or sharing now.", icon: <Radio className="size-4" /> },
    { label: "Total Music Plays", value: m?.musicPlays, note: "Listens of 2 minutes or more in rooms.", icon: <Disc3 className="size-4" /> },
    { label: "Total Playlists", value: m?.playlists, note: "Playlists members have made.", icon: <ListMusic className="size-4" /> },
    { label: "Pending Reports", value: m?.pendingReports, note: m ? `Open reports about ${m.reportSources.join(", ")}.` : undefined, icon: <Flag className="size-4" /> },
  ];

  return (
    <>
      <AdminPageHeader title="Good evening, Administrator." subtitle="Welcome to SONORA Control Room. Monitor and manage your music ecosystem." />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map((card) => (
          <AdminStatCard key={card.label} label={card.label} value={card.value} note={card.note} unavailable={why} icon={card.icon} />
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Section title="Platform Activity" result={activity}>
          {(days) =>
            days.some((d) => d.listens > 0 || d.newUsers > 0) ? <ActivityChart days={days} /> : <AdminEmptyState title="No activity in the last 14 days">No listens and no new members were recorded.</AdminEmptyState>
          }
        </Section>

        <Section title="Live Listening Rooms" result={live}>
          {(rooms) =>
            rooms.length === 0 ? (
              <AdminEmptyState title="No room is live right now">A room appears here while someone is listening, talking or sharing a screen in it.</AdminEmptyState>
            ) : (
              <AdminTable
                caption="Rooms that are live now"
                rowKey={(room) => room.id}
                rows={rooms}
                columns={[
                  { header: "Room", cell: (room) => room.name ?? <span className="text-[var(--cr-faint)]">Private room</span> },
                  { header: "Source", wide: true, cell: (room) => <AdminBadge>{room.source === "spotify" ? "Spotify" : "YouTube"}</AdminBadge> },
                  { header: "Listening", align: "right", cell: (room) => room.listening },
                  { header: "In call", align: "right", cell: (room) => room.inVoice },
                  { header: "Screen", align: "right", wide: true, cell: (room) => (room.sharing ? <AdminBadge tone="accent">Sharing</AdminBadge> : "—") },
                ]}
              />
            )
          }
        </Section>

        <Section title="Recent Registrations" result={registrations}>
          {(people) =>
            people.length === 0 ? (
              <AdminEmptyState title="No members yet" />
            ) : (
              <AdminTable
                caption="The newest members"
                rowKey={(person) => person.id}
                rows={people}
                columns={[
                  {
                    header: "Member",
                    cell: (person) => (
                      <span className="flex items-center gap-2.5">
                        <AdminAvatar name={person.name} src={person.avatarUrl} size="sm" />
                        <span className="min-w-0">
                          <span className="block max-w-48 truncate font-medium">{person.name}</span>
                          <span className="block max-w-48 truncate text-xs text-[var(--cr-faint)]">@{person.username}</span>
                        </span>
                      </span>
                    ),
                  },
                  { header: "Joined", align: "right", cell: (person) => <span className="text-[var(--cr-muted)]">{when(person.joinedAt)}</span> },
                ]}
              />
            )
          }
        </Section>

        <Section title="Popular Tracks" result={tracks}>
          {(list) =>
            list.length === 0 ? (
              <AdminEmptyState title="No listening recorded in the last 30 days">Tracks appear once members listen together in rooms.</AdminEmptyState>
            ) : (
              <AdminTable
                caption="Most listened to in the last 30 days"
                rowKey={(track) => `${track.provider}:${track.id}`}
                rows={list}
                columns={[
                  {
                    header: "Track",
                    cell: (track) => (
                      <a href={track.provider === "youtube" ? `https://www.youtube.com/watch?v=${track.id}` : `https://open.spotify.com/track/${track.id}`} target="_blank" rel="noopener noreferrer" className="block max-w-64 truncate underline-offset-2 hover:underline">
                        {track.title ?? `${track.provider === "youtube" ? "YouTube" : "Spotify"} track ${track.id}`}
                        {track.artist ? <span className="block truncate text-xs text-[var(--cr-faint)]">{track.artist}</span> : null}
                      </a>
                    ),
                  },
                  { header: "Minutes", align: "right", cell: (track) => track.minutes },
                  { header: "People", align: "right", cell: (track) => track.listeners },
                ]}
              />
            )
          }
        </Section>

        <Section title="Moderation Overview" result={moderation}>
          {(data) => (
            <>
              <dl className="mb-4 grid grid-cols-3 gap-3">
                {[
                  ["Room reports", data.openRooms],
                  ["People", data.openPeople],
                  ["Messages", data.openMessages],
                ].map(([label, value]) => (
                  <div key={label as string} className="rounded-lg border border-[var(--cr-line)] p-3">
                    <dt className="text-xs text-[var(--cr-faint)]">{label}</dt>
                    <dd className="mt-1 text-xl font-semibold tabular-nums">{value === null ? <span className="text-sm text-[var(--cr-faint)]">Not set up</span> : value}</dd>
                  </div>
                ))}
              </dl>
              {data.latest.length === 0 ? (
                <AdminEmptyState title="No room has been reported" />
              ) : (
                <ul className="space-y-2">
                  {data.latest.map((report) => (
                    <li key={`${report.createdAt}-${report.reason}`} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="min-w-0 truncate">{report.roomName ?? "Private room"}: {report.reason}</span>
                      <span className="flex items-center gap-2 text-xs text-[var(--cr-faint)]">
                        <AdminBadge tone={report.status === "open" ? "warn" : "neutral"}>{report.status}</AdminBadge>
                        {when(report.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </Section>

        <AdminCard title="System Status">
          <ul className="space-y-3">
            {systemChecks(metrics.ok).map((check) => (
              <li key={check.name} className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{check.name}</span>
                  <span className="block text-xs text-[var(--cr-faint)]">{check.detail}</span>
                </span>
                <AdminBadge tone={check.state === "ok" ? "ok" : check.state === "problem" ? "bad" : check.state === "off" ? "warn" : "neutral"}>
                  {check.state === "ok" ? "OK" : check.state === "problem" ? "Problem" : check.state === "off" ? "Not set" : "Unknown"}
                </AdminBadge>
              </li>
            ))}
          </ul>
        </AdminCard>
      </div>
    </>
  );
}
