import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ActivityFeed } from "@/features/admin/overview/components/activity-feed";
import { HorizontalBars, HourBars, SegmentedBar, Sparkline, TimeSeriesChart } from "@/features/admin/overview/components/charts";
import { KpiCard } from "@/features/admin/overview/components/kpi-card";
import { LiveRoomsPanel } from "@/features/admin/overview/components/live-rooms-panel";
import { QuickActions, buildQuickActions } from "@/features/admin/overview/components/quick-actions";
import { SystemStatus } from "@/features/admin/overview/components/system-status";
import { compare } from "@/features/admin/overview/format";
import type { ActivityEvent, LiveRoomRow } from "@/features/admin/overview/types";

/**
 * What the Overview's parts draw, checked as the HTML they produce (the browser's own behaviour, such as hovering, was
 * tried in a real browser). The rules checked here: nothing is invented, a private room is never named, a missing number
 * says so, and a comparison is shown only when there is something to compare with.
 */
const html = (element: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(element);
const NOW = Date.parse("2026-12-21T12:00:00Z");

const room = (patch: Partial<LiveRoomRow> = {}): LiveRoomRow => ({ id: "11111111-1111-1111-1111-111111111111", name: "Chill beats", owner: "Sam Lee", isPrivate: false, source: "spotify", createdAt: "2026-12-21T09:00:00Z", members: 4, maxMembers: 50, listening: 3, inVoice: 1, sharing: false, nowPlaying: null, ...patch });
const panel = (props: Partial<Parameters<typeof LiveRoomsPanel>[0]>) =>
  html(createElement(LiveRoomsPanel, { allowed: true, result: { ok: true, data: { rows: [room()], total: 1, offset: 0, limit: 6 } }, loading: false, now: NOW, onPage: () => {}, onRefresh: () => {}, ...props }));

describe("the key numbers", () => {
  const card = (props: Partial<Parameters<typeof KpiCard>[0]>) => html(createElement(KpiCard, { label: "Total Registered Users", icon: null, value: "57", ...props }));

  it("says 'Unavailable' with the reason, never a zero, when a number could not be read", () => {
    const out = card({ value: undefined, unavailable: "The database could not be reached." });
    expect(out).toContain("Unavailable");
    expect(out).toContain("The database could not be reached.");
    expect(out).not.toMatch(/>0</);
  });

  it("compares with the earlier period only when there is one", () => {
    expect(card({ change: compare({ current: 15, previous: 10 }, true), changePhrase: "the 7 days before" })).toContain("50% more than the 7 days before");
    const none = card({ change: compare({ current: 15, previous: 10 }, false), changePhrase: "the 7 days before" });
    expect(none).not.toContain("more than");
    expect(none).toContain("No earlier period to compare with yet");
  });

  it("draws a trend only when there is a history to draw, and names what it shows", () => {
    expect(card({ trend: [1, 3, 2, 5], trendLabel: "New sign-ups per day" })).toContain("New sign-ups per day: from 1 to 5");
    expect(card({ trend: null })).not.toContain("<svg viewBox");
    expect(card({ trend: [4] })).not.toContain("<svg viewBox");
  });
});

describe("the live rooms panel", () => {
  it("lists a public room with its owner and a link to open it", () => {
    const out = panel({});
    expect(out).toContain("Chill beats");
    expect(out).toContain("Sam Lee");
    expect(out).toContain('href="/rooms/11111111-1111-1111-1111-111111111111"');
    expect(out).toContain('rel="noopener noreferrer"');
  });

  it("never names a private room, its owner or its music, and gives no link to it", () => {
    const out = panel({ result: { ok: true, data: { rows: [room({ isPrivate: true, name: null, owner: null, source: "youtube", nowPlaying: null })], total: 1, offset: 0, limit: 6 } } });
    expect(out).toContain("Private room");
    expect(out).toContain("Hidden (private room)");
    expect(out).not.toContain("Chill beats");
    expect(out).not.toContain("Sam Lee");
    expect(out).not.toContain("/rooms/");
    expect(out).toContain("disabled");
  });

  it("says plainly when no room is live, when it failed, when loading, and when the role does not include rooms", () => {
    expect(panel({ result: { ok: true, data: { rows: [], total: 0, offset: 0, limit: 6 } } })).toContain("No room is live right now");
    expect(panel({ result: { ok: false, reason: "The database did not answer this." } })).toContain("The live rooms could not be loaded");
    expect(panel({ result: null })).toContain("Loading the live rooms");
    const denied = panel({ allowed: false, result: null });
    expect(denied).toContain("Not part of your role");
    expect(denied).not.toContain("Refresh");
  });

  it("pages: the previous button starts disabled and the next one is disabled on the last page", () => {
    const out = panel({ result: { ok: true, data: { rows: [room()], total: 7, offset: 0, limit: 6 } } });
    expect(out).toMatch(/aria-label="Previous rooms"[^>]*disabled|disabled[^>]*aria-label="Previous rooms"/);
    expect(out).toContain("1–1 of 7");
    expect(panel({ result: { ok: true, data: { rows: [room()], total: 1, offset: 0, limit: 6 } } })).toMatch(/aria-label="Next rooms"[^>]*disabled|disabled[^>]*aria-label="Next rooms"/);
  });
});

describe("the activity feed", () => {
  const event = (patch: Partial<ActivityEvent>): ActivityEvent => ({ kind: "room_created", at: "2026-12-21T11:55:00Z", actorName: "Sam Lee", actorUsername: "sam", entityType: "room", entityId: "r1", entityLabel: "Chill beats", isPrivate: false, ...patch });
  const feed = (events: ActivityEvent[], extra: Partial<Parameters<typeof ActivityFeed>[0]> = {}) =>
    html(createElement(ActivityFeed, { result: { ok: true, data: null }, events, more: false, loading: false, loadingMore: false, fresh: new Set<string>(), pulse: "live", now: NOW, onMore: () => {}, onRetry: () => {}, ...extra }));

  it("shows each event with its sentence, what it refers to and how long ago", () => {
    const out = feed([event({}), event({ kind: "user_registered", entityType: "user", entityLabel: "@sam", at: "2026-12-21T11:00:00Z" })]);
    expect(out).toContain("opened a listening room");
    expect(out).toContain("joined SONORA");
    expect(out).toContain("@sam");
    expect(out).toContain("5 min ago");
    expect(out).toContain("1 h ago");
    expect(out).toContain("</span> Live<");
  });

  it("never names a private room or playlist or the person in it", () => {
    const out = feed([event({ kind: "room_joined", actorName: null, actorUsername: null, entityLabel: null, isPrivate: true }), event({ kind: "playlist_created", entityType: "playlist", actorName: null, entityLabel: null, isPrivate: true })]);
    expect(out).toContain("Someone joined a private room");
    expect(out).toContain("Private room");
    expect(out).toContain("Private playlist");
    expect(out).not.toContain("Sam Lee");
  });

  it("has an empty state, an error state with a retry, a loading state, and offers older activity", () => {
    expect(feed([])).toContain("Nothing has happened yet");
    expect(feed([], { result: { ok: false, reason: "Nope." } })).toContain("The activity could not be loaded");
    expect(feed([], { result: null })).toContain("Loading the activity");
    expect(feed([event({})], { more: true })).toContain("Show older activity");
    expect(feed([event({})], { more: false })).toContain("That is everything recorded");
  });

  it("says when it is not live", () => {
    expect(feed([event({})], { pulse: "offline" })).toContain("Checks every 30 s");
    expect(feed([event({})], { pulse: "connecting" })).toContain("Connecting");
  });
});

describe("the system status", () => {
  it("shows every service as 'Checking' until a real check has answered, and never 'Operational' before", () => {
    const out = html(createElement(SystemStatus, { result: null, checking: true, pulse: "connecting", onRecheck: () => {} }));
    expect(out).toContain("Checking");
    expect(out).not.toContain("Operational");
    for (const name of ["Supabase", "Database", "Authentication", "Storage", "Realtime", "YouTube", "Spotify"]) expect(out).toContain(name);
  });

  it("uses the four words the brief names, and counts what needs attention", () => {
    const services = (["supabase", "database", "auth", "storage", "youtube", "spotify"] as const).map((id, i) => ({ id, name: id, state: (["operational", "degraded", "disconnected", "not_configured", "operational", "operational"] as const)[i]!, detail: "d", latencyMs: null }));
    const out = html(createElement(SystemStatus, { result: { ok: true, data: { checkedAt: "2026-12-21T12:00:00Z", services } }, checking: false, pulse: "live", onRecheck: () => {} }));
    for (const word of ["Operational", "Degraded", "Disconnected", "Not configured"]) expect(out).toContain(word);
    expect(out).toContain("2 services need attention");
  });

  it("reports a failed check as such", () => {
    expect(html(createElement(SystemStatus, { result: { ok: false, reason: "No." }, checking: false, pulse: "offline", onRecheck: () => {} }))).toContain("The service checks could not be run.");
  });
});

describe("the quick actions", () => {
  it("lists only what the role may open, and only links (nothing here changes anything)", () => {
    const some = html(createElement(QuickActions, { actions: buildQuickActions({ users: false, rooms: true, moderation: true, integrations: false, system: false }, 3) }));
    expect(some).toContain("View active rooms");
    expect(some).toContain("Review moderation queue");
    expect(some).toContain("3 open");
    expect(some).not.toContain("View all users");
    expect(some).not.toContain("<button");
    const all = html(createElement(QuickActions, { actions: buildQuickActions({ users: true, rooms: true, moderation: true, integrations: true, system: true }, 0) }));
    for (const text of ["View all users", "View active rooms", "Review moderation queue", "Manage integrations", "Open system health"]) expect(all).toContain(text);
  });
});

describe("the charts", () => {
  const points = ["2026-12-19T00:00:00Z", "2026-12-20T00:00:00Z", "2026-12-21T00:00:00Z"];
  const series = (values: (number | null)[]) => [{ key: "a", label: "Active users", color: "var(--cr-s1)", values }];

  it("says so when nothing was recorded, instead of drawing a flat line", () => {
    expect(html(createElement(TimeSeriesChart, { label: "x", points, bucket: "day", series: series([0, 0, 0]), emptyText: "No activity was recorded in the last 7 days." }))).toContain("No activity was recorded in the last 7 days.");
  });

  it("draws a labelled, keyboard-reachable chart with a legend and a table switch when there is data", () => {
    const out = html(createElement(TimeSeriesChart, { label: "User activity", points, bucket: "day", series: series([1, 4, 2]), emptyText: "none" }));
    expect(out).toContain('tabindex="0"');
    expect(out).toContain("Use the left and right arrow keys");
    expect(out).toContain("Active users");
    expect(out).toContain("Table");
    expect(out).toContain("<svg");
  });

  it("dims while new numbers load and keeps its shape", () => {
    expect(html(createElement(TimeSeriesChart, { label: "x", points, bucket: "day", series: series([1, 4, 2]), emptyText: "none", busy: true }))).toContain('data-busy="true"');
  });

  it("names the busiest hour, and says when there are no sessions", () => {
    const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, sessions: hour === 20 ? 9 : 1 }));
    expect(html(createElement(HourBars, { hours, emptyText: "none" }))).toContain("20:00–21:00 UTC");
    expect(html(createElement(HourBars, { hours: hours.map((h) => ({ ...h, sessions: 0 })), emptyText: "No listening sessions." }))).toContain("No listening sessions.");
  });

  it("names every part of a distribution and says when it is empty", () => {
    const out = html(createElement(SegmentedBar, { label: "Rooms", emptyText: "none", segments: [{ key: "a", label: "Public", value: 3, color: "red" }, { key: "b", label: "Private", value: 1, color: "blue" }] }));
    expect(out).toContain("Public");
    expect(out).toContain("Private");
    expect(html(createElement(SegmentedBar, { label: "Rooms", emptyText: "No rooms yet.", segments: [{ key: "a", label: "Public", value: 0, color: "red" }] }))).toContain("No rooms yet.");
    expect(html(createElement(HorizontalBars, { label: "People", emptyText: "Nobody yet.", rows: [{ key: "a", label: "Frequent", value: 0 }] }))).toContain("Nobody yet.");
    expect(html(createElement(HorizontalBars, { label: "People", emptyText: "x", rows: [{ key: "a", label: "Frequent", value: 3 }, { key: "b", label: "Rare", value: 1 }] }))).toContain("75%");
  });

  it("describes a sparkline in words", () => {
    expect(html(createElement(Sparkline, { values: [2, 5, 9], label: "Playlists per day" }))).toContain("Playlists per day: from 2 to 9");
  });
});
