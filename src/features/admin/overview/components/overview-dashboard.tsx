"use client";

import { Disc3, Flag, ListMusic, Radio, UserCheck, UserPlus, Users } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { AdminButton, AdminCard } from "../../components/primitives";
import { adminBus, type AdminAlert } from "../admin-bus";
import { askWithin } from "../ask";
import { loadActivityAction, loadHealthAction, loadLiveRoomsAction, loadOverviewAction } from "../actions";
import { compare, formatMinutes, formatNumber, pointLabel, pointTitle, relativeTime } from "../format";
import { DEFAULT_RANGE, RANGE_PHRASE, type ActivityEvent, type ActivityPage, type HealthReport, type Loaded, type LiveRoomsPage, type Overview, type Range } from "../types";
import { useAdminPulse } from "../use-admin-pulse";
import { useNow } from "../use-clock";
import { ActivityFeed, eventKey } from "./activity-feed";
import { HorizontalBars, HourBars, SegmentedBar, TimeSeriesChart } from "./charts";
import { KpiCard } from "./kpi-card";
import { LiveRoomsPanel } from "./live-rooms-panel";
import { buildQuickActions, QuickActions } from "./quick-actions";
import { RangeTabs } from "./range-tabs";
import { SystemStatus, mergeServices } from "./system-status";

export interface OverviewAccess {
  readonly rooms: boolean;
  readonly users: boolean;
  readonly moderation: boolean;
  readonly integrations: boolean;
  readonly system: boolean;
}

export interface OverviewInitial {
  readonly overview: Loaded<Overview>;
  /** Null when this role does not see rooms. */
  readonly rooms: Loaded<LiveRoomsPage> | null;
  readonly activity: Loaded<ActivityPage>;
}

const PREVIOUS: Record<Range, string> = { "24h": "the 24 hours before", "7d": "the 7 days before", "30d": "the 30 days before", "90d": "the 90 days before" };
const MAX_EVENTS = 200;
/** How often the page asks again by itself: rarely when the live channel works, often when it does not. */
const LIVE_EVERY_MS = 90_000;
const POLL_EVERY_MS = 30_000;
const OVERVIEW_MIN_GAP_MS = 20_000;
const HEALTH_EVERY_MS = 5 * 60_000;
/** A page shown again after this long asks for fresh numbers at once. */
const STALE_AFTER_MS = 45_000;

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

/** Whether the platform already existed at the start of yesterday (UTC), so "today against yesterday" is fair. */
function hadYesterday(overview: Overview): boolean {
  if (!overview.platformStarted) return false;
  const generated = new Date(overview.generatedAt);
  const startOfYesterday = Date.UTC(generated.getUTCFullYear(), generated.getUTCMonth(), generated.getUTCDate() - 1);
  return Date.parse(overview.platformStarted) <= startOfYesterday;
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-[var(--cr-faint)]">{label}</dt>
      <dd className="cr-num mt-0.5 text-lg leading-snug font-semibold break-words sm:truncate" title={hint}>
        {value}
      </dd>
    </div>
  );
}

/** What a chart panel shows while its numbers are loading, or why they are not there (never an endless skeleton). */
function Waiting({ busy, reason, onRetry, className }: { busy: boolean; reason: string | null; onRetry: () => void; className: string }) {
  if (busy || reason === null) return <div className={`cr-skeleton ${className}`} role="status" aria-label="Loading" />;
  return (
    <div role="alert" className={`grid place-items-center rounded-lg border border-dashed border-[var(--cr-line)] px-4 text-center ${className}`}>
      <div>
        <p className="text-sm font-semibold">Unavailable</p>
        <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-[var(--cr-muted)]">{reason}</p>
        <AdminButton data-size="sm" className="mt-3" onClick={onRetry}>
          Try again
        </AdminButton>
      </div>
    </div>
  );
}

export function OverviewDashboard({ initialNow, access, initial }: { initialNow: number; access: OverviewAccess; initial: OverviewInitial }) {
  const now = useNow(initialNow);

  // ---- what is shown -------------------------------------------------------------------------------------------
  const [overview, setOverview] = useState<Loaded<Overview>>(initial.overview);
  const [range, setRange] = useState<Range>(initial.overview.ok ? initial.overview.data.range : DEFAULT_RANGE);
  const [overviewBusy, setOverviewBusy] = useState(false);
  const [stale, setStale] = useState<string | null>(null);

  const [rooms, setRooms] = useState<Loaded<LiveRoomsPage> | null>(initial.rooms);
  const [roomsBusy, setRoomsBusy] = useState(false);

  const [activityOk, setActivityOk] = useState<Loaded<unknown> | null>(initial.activity.ok ? { ok: true, data: null } : initial.activity);
  const [events, setEvents] = useState<readonly ActivityEvent[]>(initial.activity.ok ? initial.activity.data.events : []);
  const [more, setMore] = useState(initial.activity.ok ? initial.activity.data.more : false);
  const [activityBusy, setActivityBusy] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());

  const [health, setHealth] = useState<Loaded<HealthReport> | null>(null);
  const [healthBusy, setHealthBusy] = useState(false);

  // ---- bookkeeping: the latest values for callbacks that must not change identity ---------------------------------
  const rangeRef = useRef(range);
  const offsetRef = useRef(initial.rooms?.ok ? initial.rooms.data.offset : 0);
  const eventsRef = useRef(events);
  const overviewSeq = useRef(0);
  const roomsSeq = useRef(0);
  const lastOverviewAt = useRef(initialNow);
  const trailing = useRef<number | undefined>(undefined);
  const freshTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    rangeRef.current = range;
    eventsRef.current = events;
  });

  // ---- loading ----------------------------------------------------------------------------------------------------
  const loadOverview = useCallback(async (target: Range, quiet: boolean) => {
    const seq = ++overviewSeq.current;
    lastOverviewAt.current = Date.now();
    if (!quiet) setOverviewBusy(true);
    try {
      const result = await askWithin(() => loadOverviewAction(target));
      if (seq !== overviewSeq.current) return;
      if (result.ok) {
        setOverview(result);
        setStale(null);
        adminBus.set({ updatedAt: result.data.generatedAt });
      } else {
        // Keep showing the last numbers we had, and say plainly that they are not new.
        setStale(result.reason);
        setOverview((current) => (current.ok ? current : result));
      }
    } catch {
      if (seq === overviewSeq.current) {
        setStale("The Control Room could not be reached.");
        setOverview((current) => (current.ok ? current : { ok: false, reason: "The Control Room could not be reached." }));
      }
    } finally {
      if (seq === overviewSeq.current) setOverviewBusy(false);
    }
  }, []);

  const loadRooms = useCallback(
    async (offset: number, quiet: boolean) => {
      if (!access.rooms) return;
      const seq = ++roomsSeq.current;
      if (!quiet) setRoomsBusy(true);
      try {
        const result = await askWithin(() => loadLiveRoomsAction(offset));
        if (seq !== roomsSeq.current) return;
        if (result.ok) offsetRef.current = result.data.offset;
        // A refresh that fails keeps the rooms already on screen.
        setRooms((current) => (result.ok || !current?.ok ? result : current));
      } catch {
        if (seq === roomsSeq.current) setRooms((current) => (current?.ok ? current : { ok: false, reason: "The Control Room could not be reached." }));
      } finally {
        if (seq === roomsSeq.current) setRoomsBusy(false);
      }
    },
    [access.rooms],
  );

  /** The newest events, merged into what is shown: new ones go on top and are marked for a moment. */
  const loadActivityHead = useCallback(async (quiet: boolean, announce: boolean) => {
    if (!quiet) setActivityBusy(true);
    try {
      const result = await askWithin(() => loadActivityAction(null));
      if (!result.ok) {
        setActivityOk((current) => (current?.ok ? current : result));
        return;
      }
      const known = new Set(eventsRef.current.map(eventKey));
      const incoming = result.data.events.filter((event) => !known.has(eventKey(event)));
      // If nothing on the new page was known before, there may be a gap between them: start again from the newest.
      const gap = incoming.length === result.data.events.length && eventsRef.current.length > 0 && result.data.events.length > 0;
      const next = gap ? result.data.events : [...incoming, ...eventsRef.current].slice(0, MAX_EVENTS);
      setEvents(next);
      if (gap || eventsRef.current.length === 0) setMore(result.data.more);
      setActivityOk({ ok: true, data: null });
      if (announce && incoming.length > 0 && !gap) {
        setFresh(new Set(incoming.map(eventKey)));
        window.clearTimeout(freshTimer.current);
        freshTimer.current = window.setTimeout(() => setFresh(new Set()), 3500);
      }
    } catch {
      setActivityOk((current) => (current?.ok ? current : { ok: false, reason: "The Control Room could not be reached." }));
    } finally {
      setActivityBusy(false);
    }
  }, []);

  const loadOlder = useCallback(async () => {
    const oldest = eventsRef.current[eventsRef.current.length - 1];
    if (!oldest) return;
    setLoadingMore(true);
    try {
      const result = await askWithin(() => loadActivityAction(oldest.at));
      if (!result.ok) return;
      const known = new Set(eventsRef.current.map(eventKey));
      setEvents([...eventsRef.current, ...result.data.events.filter((event) => !known.has(eventKey(event)))].slice(0, MAX_EVENTS));
      setMore(result.data.more && eventsRef.current.length < MAX_EVENTS);
    } catch {
      // The button stays; pressing it again tries again.
    } finally {
      setLoadingMore(false);
    }
  }, []);

  const loadHealth = useCallback(async () => {
    setHealthBusy(true);
    try {
      const result = await askWithin(() => loadHealthAction());
      setHealth((current) => (result.ok || !current?.ok ? result : current));
    } catch {
      setHealth((current) => (current?.ok ? current : { ok: false, reason: "The Control Room could not be reached." }));
    } finally {
      setHealthBusy(false);
    }
  }, []);

  // ---- refreshing --------------------------------------------------------------------------------------------------
  const refreshAll = useCallback(
    async (manual: boolean) => {
      if (manual) adminBus.set({ refreshing: true });
      await Promise.allSettled([loadOverview(rangeRef.current, !manual), loadRooms(offsetRef.current, !manual), loadActivityHead(!manual, !manual), manual ? loadHealth() : Promise.resolve()]);
      if (manual) adminBus.set({ refreshing: false });
    },
    [loadOverview, loadRooms, loadActivityHead, loadHealth],
  );

  const pulse = useAdminPulse(
    useCallback(() => {
      // Something happened: read the feed and the rooms again at once. The big numbers at most every 20 seconds.
      void loadActivityHead(true, true);
      void loadRooms(offsetRef.current, true);
      const wait = OVERVIEW_MIN_GAP_MS - (Date.now() - lastOverviewAt.current);
      if (wait <= 0) void loadOverview(rangeRef.current, true);
      else if (trailing.current === undefined) {
        trailing.current = window.setTimeout(() => {
          trailing.current = undefined;
          void loadOverview(rangeRef.current, true);
        }, wait);
      }
    }, [loadActivityHead, loadRooms, loadOverview]),
  );

  // The header's Refresh button, and the first health check.
  useEffect(() => {
    const stop = adminBus.handleRefresh(() => void refreshAll(true));
    return () => {
      stop();
      adminBus.reset();
      window.clearTimeout(trailing.current);
      window.clearTimeout(freshTimer.current);
    };
  }, [refreshAll]);

  // The first service check starts when the page opens (the checks reach out to other services, so the server does not wait for them).
  useEffect(() => {
    let alive = true;
    askWithin(() => loadHealthAction()).then((result) => alive && setHealth(result));
    return () => {
      alive = false;
    };
  }, []);

  // Quietly asks again on a timer (not while the tab is hidden), and when the tab comes back after a while.
  const lastTick = useRef(0);
  useEffect(() => {
    lastTick.current = Date.now();
    const every = pulse === "live" ? LIVE_EVERY_MS : POLL_EVERY_MS;
    const run = () => {
      if (document.hidden) return;
      lastTick.current = Date.now();
      void refreshAll(false);
    };
    // Coming back to this page (Next.js keeps a page you left alive, and shows it again as it was): catch up if it has gone stale.
    if (Date.now() - lastOverviewAt.current > STALE_AFTER_MS) run();
    const interval = window.setInterval(run, every);
    const onVisible = () => {
      if (!document.hidden && Date.now() - lastTick.current > POLL_EVERY_MS) run();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [pulse, refreshAll]);
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (!document.hidden) void loadHealth();
    }, HEALTH_EVERY_MS);
    return () => window.clearInterval(interval);
  }, [loadHealth]);

  const retry = useCallback(() => void loadOverview(rangeRef.current, false), [loadOverview]);

  const changeRange = useCallback(
    (next: Range) => {
      if (next === rangeRef.current) return;
      rangeRef.current = next;
      setRange(next);
      void loadOverview(next, false);
    },
    [loadOverview],
  );

  // ---- what needs attention (the header's bell) -------------------------------------------------------------------
  useEffect(() => {
    const alerts: AdminAlert[] = [];
    if (overview.ok && overview.data.attention.pendingReports > 0) {
      const n = overview.data.attention.pendingReports;
      alerts.push({ id: "reports", tone: "warn", title: `${n} open ${n === 1 ? "report" : "reports"}`, detail: "Waiting for a decision in the moderation queue.", href: access.moderation ? "/admin/moderation" : undefined });
    }
    for (const service of mergeServices(health?.ok ? health.data : null, pulse)) {
      if (service.state === "degraded" || service.state === "disconnected") {
        alerts.push({ id: `service-${service.id}`, tone: service.state === "disconnected" ? "bad" : "warn", title: `${service.name} is ${service.state}`, detail: service.detail, href: access.system ? "/admin/system" : undefined });
      }
    }
    if (!overview.ok) alerts.push({ id: "overview", tone: "bad", title: "The Overview could not be loaded", detail: overview.reason });
    else if (stale) alerts.push({ id: "stale", tone: "warn", title: "The numbers could not be refreshed", detail: `${stale} The last numbers are still shown.` });
    adminBus.set({ alerts });
  }, [overview, health, pulse, stale, access.moderation, access.system]);

  // ---- drawing -----------------------------------------------------------------------------------------------------
  const data = overview.ok ? overview.data : null;
  const phrase = data ? RANGE_PHRASE[data.range] : RANGE_PHRASE[range];
  const before = data ? PREVIOUS[data.range] : PREVIOUS[range];
  const unit = data?.bucket === "hour" ? "hour" : "day";
  const points = useMemo(() => data?.series.map((p) => p.t) ?? [], [data]);

  const cards = useMemo(() => {
    if (!data) return null;
    const { period, totals, today } = data;
    const pick = (f: (p: Overview["series"][number]) => number | null) => {
      const v = data.series.map(f);
      return v.every((x): x is number => x !== null) ? v : null;
    };
    const songsDay = period.songs.perDay;
    return [
      { key: "users", label: "Total Registered Users", icon: <Users className="size-4" />, value: formatNumber(totals.users), lead: "Sign-ups", change: compare(period.newUsers, data.hasPrevious), changePhrase: before, trend: pick((p) => p.newUsers), trendLabel: `New sign-ups per ${unit}`, caption: `${formatNumber(period.newUsers.current)} joined in ${phrase}.` },
      { key: "active", label: "Active Users", icon: <UserCheck className="size-4" />, value: formatNumber(period.activeUsers.current), lead: undefined, change: compare(period.activeUsers, data.hasPrevious), changePhrase: before, trend: pick((p) => p.activeUsers), trendLabel: `Active people per ${unit}`, caption: `Did something SONORA records, in ${phrase}. ${formatNumber(data.now.online)} online now.` },
      { key: "rooms", label: "Live Listening Rooms", icon: <Radio className="size-4" />, value: formatNumber(data.now.liveRooms), lead: "Rooms opened", change: compare(period.rooms, data.hasPrevious), changePhrase: before, trend: pick((p) => p.rooms), trendLabel: `Rooms opened per ${unit}`, caption: `${formatNumber(period.rooms.current)} opened in ${phrase}. How many were live at once is not kept over time.` },
      { key: "songs", label: "Total Songs Played", icon: <Disc3 className="size-4" />, value: formatNumber(totals.songs), lead: "Songs", change: songsDay ? ({ kind: "none" } as const) : compare(period.songs, data.hasPrevious), changePhrase: before, noChange: songsDay ? "Today so far, not set against a whole day" : undefined, trend: pick((p) => p.songs), trendLabel: "Songs played per day", caption: songsDay ? `${formatNumber(period.songs.current)} today so far, ${formatNumber(period.songs.previous)} yesterday. Each song counts once per member per day.` : "Each song counts once per member per day." },
      { key: "playlists", label: "Playlists Created", icon: <ListMusic className="size-4" />, value: formatNumber(totals.playlists), lead: "Created", change: compare(period.playlists, data.hasPrevious), changePhrase: before, trend: pick((p) => p.playlists), trendLabel: `Playlists created per ${unit}`, caption: `${formatNumber(period.playlists.current)} made in ${phrase}.` },
      { key: "today", label: "New Users Today", icon: <UserPlus className="size-4" />, value: formatNumber(today.newUsers), lead: undefined, change: compare({ current: today.newUsers, previous: today.newUsersYesterday }, hadYesterday(data)), changePhrase: "yesterday so far", trend: pick((p) => p.newUsers), trendLabel: `New sign-ups per ${unit}`, caption: "Since midnight UTC." },
    ];
  }, [data, before, phrase, unit]);

  const userSeries = useMemo(
    () =>
      data
        ? [
            { key: "active", label: "Active users", color: "var(--cr-s1)", values: data.series.map((p) => p.activeUsers), area: true },
            { key: "new", label: "New registrations", color: "var(--cr-s2)", values: data.series.map((p) => p.newUsers) },
          ]
        : [],
    [data],
  );
  const listenSeries = useMemo(
    () =>
      data
        ? [
            { key: "sessions", label: "Listening sessions", color: "var(--cr-s1)", values: data.series.map((p) => p.sessions), area: true },
            { key: "songs", label: "Songs played", color: "var(--cr-s2)", values: data.series.map((p) => p.songs) },
          ]
        : [],
    [data],
  );

  const quick = buildQuickActions(access, data ? data.attention.pendingReports : null);
  const activeValues = data?.series.map((p) => p.activeUsers) ?? [];
  const busiest = data && activeValues.length > 0 && Math.max(...activeValues) > 0 ? data.series[activeValues.indexOf(Math.max(...activeValues))]! : null;

  return (
    <div className="space-y-6">
      <h1 className="sr-only">Overview</h1>

      {/* One row above everything it scopes. */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <RangeTabs value={range} onChange={changeRange} busy={overviewBusy} />
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-[var(--cr-faint)]" role="status">
          {overviewBusy ? "Loading…" : data ? <>
              Showing {phrase}, in UTC, including the {unit} so far. Updated {relativeTime(data.generatedAt, now)}.
            </> : null}
          {stale && data ? (
            <span className="text-[var(--cr-warn)]">
              Not refreshed: {stale}{" "}
              <button type="button" className="underline underline-offset-2" onClick={() => void loadOverview(rangeRef.current, false)}>
                Try again
              </button>
            </span>
          ) : null}
        </p>
      </div>

      {/* Six numbers. */}
      {!data && !overview.ok ? (
        <AdminCard>
          <div role="alert" className="flex flex-col items-center gap-3 px-4 py-6 text-center">
            <Flag className="size-6 text-[var(--cr-warn)]" aria-hidden="true" />
            <p className="text-sm font-semibold">The Overview could not be loaded</p>
            <p className="max-w-md text-sm leading-6 text-[var(--cr-muted)]">{overview.reason}</p>
            <AdminButton tone="secondary" onClick={() => void loadOverview(rangeRef.current, false)}>
              Try again
            </AdminButton>
          </div>
        </AdminCard>
      ) : (
        <section aria-label="Key numbers" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {cards?.map((card) => (
            <KpiCard key={card.key} label={card.label} icon={card.icon} value={card.value} change={card.change} changePhrase={card.changePhrase} changeLead={card.lead} noChange={card.noChange} trend={card.trend} trendLabel={card.trendLabel} caption={card.caption} loading={overviewBusy} />
          ))}
        </section>
      )}

      {/* Charts. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <AdminCard title="User Activity" className="min-w-0 lg:col-span-2">
          {data ? (
            <>
              <dl className="mb-4 grid grid-cols-3 gap-3">
                <Stat label={`Average active per ${unit}`} value={activeValues.length ? formatNumber(Math.round((sum(activeValues) / activeValues.length) * 10) / 10) : "—"} />
                <Stat label="New registrations" value={formatNumber(sum(data.series.map((p) => p.newUsers)))} hint={`Joined in ${phrase}`} />
                <Stat label={`Busiest ${unit}`} value={busiest ? `${pointLabel(busiest.t, data.bucket)} · ${busiest.activeUsers}` : "—"} hint={busiest ? `${pointTitle(busiest.t, data.bucket)}: ${busiest.activeUsers} active` : undefined} />
              </dl>
              <TimeSeriesChart label={`User activity over ${phrase}`} points={points} bucket={data.bucket} series={userSeries} busy={overviewBusy} emptyText={`No activity was recorded in ${phrase}.`} note="Active means the person did something SONORA records: listened, chatted, made a playlist or room, or liked a song. Just opening the app leaves no record, so quiet browsing is not counted." />
            </>
          ) : (
            <Waiting busy={overviewBusy} reason={overview.ok ? null : overview.reason} onRetry={retry} className="h-72" />
          )}
        </AdminCard>

        <AdminCard title="Platform Distribution" className="min-w-0">
          {data ? (
            <div className="space-y-6">
              <div>
                <p className="mb-2 flex items-baseline justify-between text-xs text-[var(--cr-muted)]">
                  <span>Listening rooms</span>
                  <span>
                    <span className="cr-num font-semibold text-[var(--cr-text)]">{formatNumber(data.distribution.rooms.live)}</span> live now
                  </span>
                </p>
                <SegmentedBar
                  label="Rooms by kind"
                  emptyText="No rooms have been made yet."
                  segments={[
                    { key: "public", label: "Public, open", value: data.distribution.rooms.public, color: "var(--cr-s1)" },
                    { key: "private", label: "Private, open", value: data.distribution.rooms.private, color: "var(--cr-s2)" },
                    { key: "closed", label: "Closed", value: data.distribution.rooms.closed, color: "var(--cr-s3)" },
                  ]}
                />
              </div>
              <div>
                <p className="mb-3 text-xs text-[var(--cr-muted)]">How involved people are (days active in the last 30)</p>
                <HorizontalBars
                  label="People by how often they were active"
                  emptyText="Nobody has registered yet."
                  rows={[
                    { key: "frequent", label: "Frequent · 10 or more days", value: data.distribution.engagement.frequent },
                    { key: "regular", label: "Regular · 4 to 9 days", value: data.distribution.engagement.regular },
                    { key: "occasional", label: "Occasional · 1 to 3 days", value: data.distribution.engagement.occasional },
                    { key: "inactive", label: "Not active", value: data.distribution.engagement.inactive },
                  ]}
                />
              </div>
            </div>
          ) : (
            <Waiting busy={overviewBusy} reason={overview.ok ? null : overview.reason} onRetry={retry} className="h-72" />
          )}
        </AdminCard>

        <AdminCard title="Listening Activity" className="min-w-0 lg:col-span-2">
          {data ? (
            <>
              <dl className="mb-4 grid grid-cols-3 gap-3">
                <Stat label="Listening sessions" value={formatNumber(data.period.sessions.current)} hint="A session counts once it has at least a second of listening." />
                <Stat label="Songs played" value={data.bucket === "hour" ? `${formatNumber(data.period.songs.current)} today` : formatNumber(data.period.songs.current)} hint="A song counts once per member per day." />
                <Stat label="Listening time" value={formatMinutes(data.period.minutes.current)} />
              </dl>
              <TimeSeriesChart
                label={`Listening activity over ${phrase}`}
                points={points}
                bucket={data.bucket}
                series={listenSeries}
                busy={overviewBusy}
                emptyText={`Nobody listened in ${phrase}.`}
                note={data.bucket === "hour" ? "Songs are recorded once per day, so they are not drawn hour by hour." : "Songs are recorded once per member per day, so a song played twice in a day counts once."}
              />
              <div className="mt-6 border-t border-[var(--cr-line)] pt-4">
                <h3 className="mb-2 text-sm font-semibold">Peak listening periods</h3>
                <HourBars hours={data.peakHours} busy={overviewBusy} emptyText={`No listening sessions in ${phrase} to find a peak.`} />
              </div>
            </>
          ) : (
            <Waiting busy={overviewBusy} reason={overview.ok ? null : overview.reason} onRetry={retry} className="h-96" />
          )}
        </AdminCard>

        <div className="flex min-w-0 flex-col lg:row-span-2">
          <ActivityFeed result={activityOk} events={events} more={more} loading={activityBusy} loadingMore={loadingMore} fresh={fresh} pulse={pulse} now={now} onMore={() => void loadOlder()} onRetry={() => void loadActivityHead(false, false)} />
        </div>

        <div className="min-w-0 lg:col-span-2">
          <LiveRoomsPanel allowed={access.rooms} result={rooms} loading={roomsBusy} now={now} onPage={(offset) => void loadRooms(offset, false)} onRefresh={() => void loadRooms(offsetRef.current, false)} />
        </div>

        <div className="min-w-0 lg:col-span-2">
          <SystemStatus result={health} checking={healthBusy} pulse={pulse} onRecheck={() => void loadHealth()} />
        </div>
        <div className="min-w-0">
          <QuickActions actions={quick} />
        </div>
      </div>
    </div>
  );
}
