"use client";

import { useCallback, useMemo, useState } from "react";

import { AdminButton, AdminCard } from "../../components/primitives";
import { askWithin } from "../../overview/ask";
import { HorizontalBars, SegmentedBar, TimeSeriesChart } from "../../overview/components/charts";
import { RangeTabs } from "../../overview/components/range-tabs";
import { formatNumber, relativeTime } from "../../overview/format";
import { useNow } from "../../overview/use-clock";
import { RANGE_PHRASE, type Loaded, type Range } from "../../overview/types";
import { loadUsersInsightsAction } from "../actions";
import type { UsersInsights } from "../types";
import { UserAvatar } from "./user-avatar";

/**
 * How the membership is growing and how involved it is, for a time range. Two kinds of "activity" are kept apart on
 * purpose: what people RECORDED (listened, chatted, made a playlist...) and whether they were SEEN (online or signed in).
 * A person with no record is not shown as "inactive": opening SONORA, or listening on their own Spotify, leaves none.
 */
export function UserInsights({ initial, initialNow, avatarUrls }: { initial: Loaded<UsersInsights>; initialNow: number; avatarUrls: Readonly<Record<string, string | null>> }) {
  const now = useNow(initialNow);
  const [result, setResult] = useState<Loaded<UsersInsights>>(initial);
  const [range, setRange] = useState<Range>(initial.ok ? initial.data.range : "30d");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (next: Range) => {
    setBusy(true);
    const answer = await askWithin(() => loadUsersInsightsAction(next));
    // Keep what is on screen if the new answer failed.
    setResult((current) => (answer.ok || !current.ok ? answer : current));
    setBusy(false);
  }, []);

  const data = result.ok ? result.data : null;
  const points = useMemo(() => data?.series.map((p) => p.t) ?? [], [data]);
  const newSeries = useMemo(() => (data ? [{ key: "new", label: "New registrations", color: "var(--cr-s1)", values: data.series.map((p) => p.newUsers), area: true }] : []), [data]);
  const totalSeries = useMemo(() => (data ? [{ key: "total", label: "All members", color: "var(--cr-s3)", values: data.series.map((p) => p.total) }] : []), [data]);
  const phrase = RANGE_PHRASE[range];

  return (
    <section aria-labelledby="insights-title" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="insights-title" className="text-lg font-semibold tracking-tight">
          User activity insights
        </h2>
        <RangeTabs
          value={range}
          busy={busy}
          onChange={(next) => {
            setRange(next);
            void load(next);
          }}
        />
      </div>

      {!data ? (
        <AdminCard>
          <div role="alert" className="py-6 text-center">
            <p className="text-sm font-semibold">The insights could not be loaded</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-[var(--cr-muted)]">{result.ok ? "" : result.reason}</p>
            <AdminButton className="mt-3" data-size="sm" onClick={() => void load(range)}>
              Try again
            </AdminButton>
          </div>
        </AdminCard>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <AdminCard title="Registration trend" className="min-w-0 lg:col-span-2">
            <TimeSeriesChart label={`New registrations over ${phrase}`} points={points} bucket={data.bucket} series={newSeries} busy={busy} height={200} emptyText={`Nobody registered in ${phrase}.`} />
            <div className="mt-5 border-t border-[var(--cr-line)] pt-4">
              <h3 className="mb-2 text-sm font-semibold">Members over time</h3>
              <TimeSeriesChart label={`All members over ${phrase}`} points={points} bucket={data.bucket} series={totalSeries} busy={busy} height={180} emptyText="There are no members yet." note="Times are UTC. The line is the total number of accounts at the end of each day or hour." />
            </div>
          </AdminCard>

          <div className="min-w-0 space-y-4">
            <AdminCard title="Account status">
              <SegmentedBar
                label="Accounts by status"
                emptyText="There are no accounts yet."
                segments={[
                  { key: "active", label: "Active", value: data.status.active, color: "var(--cr-s1)" },
                  { key: "suspended", label: "Suspended", value: data.status.suspended, color: "var(--cr-s2)" },
                  { key: "deactivated", label: "Deactivated", value: data.status.deactivated, color: "var(--cr-s3)" },
                ]}
              />
              <div className="mt-5">
                <p className="mb-2 text-xs text-[var(--cr-muted)]">E-mail verification</p>
                <SegmentedBar
                  label="Accounts by verification"
                  emptyText="There are no accounts yet."
                  segments={[
                    { key: "verified", label: "Verified", value: data.verification.verified, color: "var(--cr-s1)" },
                    { key: "unverified", label: "Unverified", value: data.verification.unverified, color: "var(--cr-s2)" },
                    { key: "na", label: "Not applicable", value: data.verification.notApplicable, color: "var(--cr-s3)" },
                  ]}
                />
              </div>
            </AdminCard>
            <AdminCard title="Roles">
              <HorizontalBars
                label="People by role"
                emptyText="No accounts."
                rows={[
                  { key: "member", label: "Regular members", value: data.roles.member },
                  { key: "super_admin", label: "Super admins", value: data.roles.super_admin },
                  { key: "admin", label: "Admins", value: data.roles.admin },
                  { key: "moderator", label: "Moderators", value: data.roles.moderator },
                  { key: "content_manager", label: "Content managers", value: data.roles.content_manager },
                  { key: "support", label: "Support", value: data.roles.support },
                ]}
              />
            </AdminCard>
          </div>

          <AdminCard title="Engagement (last 30 days)" className="min-w-0 lg:col-span-2">
            <div className="grid gap-6 md:grid-cols-2">
              <div>
                <p className="mb-3 text-xs font-medium text-[var(--cr-muted)]">What people recorded: days with listening, chat, playlists, rooms or likes</p>
                <HorizontalBars
                  label="People by days with recorded activity"
                  emptyText="Nobody has registered yet."
                  rows={[
                    { key: "frequent", label: "10 or more days", value: data.engagement.recorded.frequent },
                    { key: "regular", label: "4 to 9 days", value: data.engagement.recorded.regular },
                    { key: "occasional", label: "1 to 3 days", value: data.engagement.recorded.occasional },
                    { key: "none", label: "No record", value: data.engagement.recorded.noRecord },
                  ]}
                />
              </div>
              <div>
                <p className="mb-3 text-xs font-medium text-[var(--cr-muted)]">Whether they were seen (a different question)</p>
                <dl className="space-y-3 text-sm">
                  {[
                    ["Listened to music in a room", data.engagement.listened30d, "Recorded listening sessions"],
                    ["Seen online in SONORA", data.engagement.seenOnline30d, "The chat layer reported them online"],
                    ["Signed in", data.engagement.signedIn30d, "A password sign-in, not just an open tab"],
                  ].map(([label, value, hint]) => (
                    <div key={label as string} className="flex items-baseline justify-between gap-3 border-b border-[var(--cr-line)] pb-2 last:border-0">
                      <dt>
                        {label}
                        <span className="block text-xs text-[var(--cr-faint)]">{hint}</span>
                      </dt>
                      <dd className="cr-num text-lg font-semibold">{formatNumber(value as number)}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
            <p className="mt-4 rounded-lg border border-[var(--cr-line)] px-3 py-2 text-xs leading-5 text-[var(--cr-muted)]">
              “No record” does not mean inactive: opening SONORA, or listening with Spotify on a member&apos;s own, leaves no record. These numbers are floors, not totals.
            </p>
          </AdminCard>

          <AdminCard title="Most recently active" className="min-w-0">
            {data.recentActive.length === 0 ? (
              <p className="text-sm text-[var(--cr-muted)]">Nobody has been seen or signed in yet.</p>
            ) : (
              <ul className="space-y-2.5">
                {data.recentActive.map((person) => (
                  <li key={person.id}>
                    <a href={`/admin/users/${person.id}`} className="flex items-center gap-3 rounded-lg px-1 py-1 hover:bg-[rgb(255_255_255/0.05)]">
                      <UserAvatar name={person.name} src={avatarUrls[person.id]} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{person.name}</span>
                        <span className="block truncate text-xs text-[var(--cr-faint)]">@{person.username}</span>
                      </span>
                      <time dateTime={person.at} className="shrink-0 text-xs text-[var(--cr-muted)]">
                        {relativeTime(person.at, now)}
                      </time>
                    </a>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs leading-5 text-[var(--cr-faint)]">By the latest time they were seen online or signed in.</p>
          </AdminCard>
        </div>
      )}
    </section>
  );
}
