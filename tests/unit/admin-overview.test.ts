import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

import { describeEvent } from "@/features/admin/overview/components/activity-feed";
import { niceScale } from "@/features/admin/overview/components/charts";
import { mergeServices, realtimeService } from "@/features/admin/overview/components/system-status";
import { askWithin } from "@/features/admin/overview/ask";
import { compare, describeChange, formatCompact, formatMinutes, greeting, hourRange, pointLabel, pointTitle, relativeTime } from "@/features/admin/overview/format";
import { refuse } from "@/features/admin/overview/gate";
import { parseActivityEvent, parseLiveRoom, parseOverview } from "@/features/admin/overview/shape";
import { ADMIN_ROLES, can } from "@/features/admin/roles";

const point = (i: number) => ({ t: `2026-12-${String(15 + i).padStart(2, "0")}T00:00:00Z`, new_users: i, active_users: i + 1, sessions: 2, minutes: 10, songs: i, playlists: 0, rooms: 1 });
const pair = (current: number, previous: number) => ({ current, previous });
const sample = () => ({
  range: "7d",
  bucket: "day",
  generated_at: "2026-12-21T17:00:00Z",
  platform_started: "2026-12-01T10:00:00Z",
  has_previous: true,
  totals: { users: 9, songs: 30, playlists: 4, listening_minutes: 120 },
  period: { new_users: pair(3, 1), active_users: pair(5, 4), playlists: pair(2, 2), rooms: pair(1, 0), sessions: pair(6, 3), minutes: pair(60, 30), songs: { ...pair(12, 6), per_day: false } },
  today: { new_users: 1, new_users_yesterday: 0 },
  now: { live_rooms: 2, online: 3 },
  series: [0, 1, 2].map(point),
  peak_hours: Array.from({ length: 24 }, (_, hour) => ({ hour, sessions: hour === 18 ? 5 : 0 })),
  distribution: { rooms: { public: 2, private: 1, closed: 0, live: 2 }, engagement: { frequent: 1, regular: 2, occasional: 3, inactive: 3 } },
  attention: { pending_reports: 2, report_sources: ["rooms"] },
});

describe("reading the database's answer", () => {
  it("accepts a complete answer and renames its fields", () => {
    const o = parseOverview(sample())!;
    expect(o.totals).toEqual({ users: 9, songs: 30, playlists: 4, listeningMinutes: 120 });
    expect(o.series).toHaveLength(3);
    expect(o.series[1]).toMatchObject({ newUsers: 1, activeUsers: 2, rooms: 1 });
    expect(o.period.songs).toMatchObject({ current: 12, previous: 6, perDay: false });
    expect(o.hasPrevious).toBe(true);
    expect(o.attention).toEqual({ pendingReports: 2, sources: ["rooms"] });
  });

  it("accepts numbers sent as text, and a null song count (songs are not recorded per hour)", () => {
    const raw = sample();
    raw.totals.users = "9" as unknown as number;
    raw.series[0]!.songs = null as unknown as number;
    const o = parseOverview(raw)!;
    expect(o.totals.users).toBe(9);
    expect(o.series[0]!.songs).toBeNull();
  });

  it("refuses an answer with anything missing or wrong, instead of guessing zero", () => {
    expect(parseOverview(null)).toBeNull();
    expect(parseOverview([])).toBeNull();
    expect(parseOverview({ ...sample(), range: "1y" })).toBeNull();
    expect(parseOverview({ ...sample(), totals: { users: 9 } })).toBeNull();
    expect(parseOverview({ ...sample(), now: { live_rooms: "many", online: 1 } })).toBeNull();
    expect(parseOverview({ ...sample(), series: [{ ...point(0), sessions: "x" }] })).toBeNull();
    expect(parseOverview({ ...sample(), generated_at: "yesterday-ish" })).toBeNull();
    const noPeriod = sample() as Record<string, unknown>;
    delete noPeriod.period;
    expect(parseOverview(noPeriod)).toBeNull();
  });

  it("reads a live room and keeps a private room's name empty", () => {
    const row = { room_id: "r1", name: null, owner_name: null, is_private: true, source: "youtube", status: "open", created_at: "2026-12-21T10:00:00Z", members: 3, max_members: 50, listening: 2, in_voice: 1, sharing: false, now_playing: null, total_count: 7 };
    expect(parseLiveRoom(row)).toEqual({ total: 7, row: expect.objectContaining({ id: "r1", name: null, owner: null, isPrivate: true, members: 3, maxMembers: 50, inVoice: 1 }) });
    expect(parseLiveRoom({ ...row, members: "x" })).toBeNull();
    expect(parseLiveRoom({ ...row, source: "napster" })).toBeNull();
    expect(parseLiveRoom({ ...row, is_private: "yes" })).toBeNull();
  });

  it("reads an activity event and refuses a kind it does not know", () => {
    const event = { kind: "room_created", at: "2026-12-21T10:00:00.123456+00:00", actor_name: "Sam", actor_username: "sam", entity_type: "room", entity_id: "r1", entity_label: "Chill", is_private: false };
    expect(parseActivityEvent(event)).toMatchObject({ kind: "room_created", actorName: "Sam", entityLabel: "Chill", isPrivate: false });
    expect(parseActivityEvent({ ...event, kind: "message_sent" })).toBeNull();
    expect(parseActivityEvent({ ...event, entity_type: "message" })).toBeNull();
    expect(parseActivityEvent({ ...event, at: "never" })).toBeNull();
  });
});

describe("comparing with the period before", () => {
  it("says nothing unless the platform existed through the whole earlier period", () => {
    expect(compare(pair(5, 1), false)).toEqual({ kind: "none" });
    expect(describeChange({ kind: "none" }, "x")).toBeNull();
  });
  it("describes growth, decline, no change, and a start from nothing", () => {
    expect(compare(pair(15, 10), true)).toEqual({ kind: "up", percent: 50, difference: 5 });
    expect(compare(pair(3, 4), true)).toEqual({ kind: "down", percent: 25, difference: -1 });
    expect(compare(pair(4, 4), true)).toEqual({ kind: "flat" });
    expect(compare(pair(4, 0), true)).toEqual({ kind: "from_zero", current: 4 });
    expect(compare(pair(0, 0), true)).toEqual({ kind: "flat" });
    expect(describeChange(compare(pair(15, 10), true), "the 7 days before")).toBe("50% more than the 7 days before");
    expect(describeChange(compare(pair(3, 4), true), "yesterday")).toBe("25% fewer than yesterday");
    expect(describeChange(compare(pair(4, 0), true), "yesterday")).toBe("Up from none in yesterday");
    expect(describeChange(compare(pair(5000, 1), true), "x")).toBe(">999% more than x");
  });
});

describe("numbers and times", () => {
  it("shortens a chart's axis numbers", () => {
    expect([0, 7, 999, 1000, 1250, 12_400, 2_500_000].map(formatCompact)).toEqual(["0", "7", "999", "1k", "1.3k", "12k", "2.5M"]);
  });
  it("writes minutes as hours and minutes", () => {
    expect([5, 60, 95, 1500].map(formatMinutes)).toEqual(["5 min", "1 h", "1 h 35 min", "25 h"]);
  });
  it("labels points in UTC", () => {
    expect(pointLabel("2026-12-21T17:00:00Z", "day")).toBe("21 Dec");
    expect(pointLabel("2026-12-21T07:00:00Z", "hour")).toBe("07:00");
    expect(pointTitle("2026-12-21T17:00:00Z", "day")).toBe("Mon 21 Dec");
    expect(pointTitle("2026-12-21T17:00:00Z", "hour")).toBe("Mon 21 Dec, 17:00 UTC");
    expect(hourRange(23)).toBe("23:00–00:00 UTC");
  });
  it("says how long ago, from a clock that is passed in", () => {
    const now = Date.parse("2026-12-21T12:00:00Z");
    const ago = (ms: number) => relativeTime(new Date(now - ms).toISOString(), now);
    expect([ago(10_000), ago(5 * 60_000), ago(3 * 3_600_000), ago(2 * 86_400_000), ago(30 * 86_400_000)]).toEqual(["just now", "5 min ago", "3 h ago", "2 d ago", "21 Nov 2026"]);
  });
  it("greets by the hour", () => {
    expect([2, 5, 11, 12, 17, 18, 23].map(greeting)).toEqual(["Good night", "Good morning", "Good morning", "Good afternoon", "Good afternoon", "Good evening", "Good evening"]);
  });
  it("chooses round axis values: whole numbers for small counts, 1-2-5 steps for larger", () => {
    expect(niceScale(0)).toEqual({ top: 4, ticks: [0, 1, 2, 3, 4] });
    expect(niceScale(3)).toEqual({ top: 3, ticks: [0, 1, 2, 3] });
    expect(niceScale(7)).toEqual({ top: 8, ticks: [0, 2, 4, 6, 8] });
    expect(niceScale(130).ticks).toEqual([0, 50, 100, 150]);
    expect(niceScale(130).top).toBeGreaterThanOrEqual(130);
  });
});

describe("who may ask", () => {
  it("refuses anyone who is not an administrator whose role includes the thing", () => {
    expect(refuse({ kind: "signed_out" }, "dashboard.view")).toEqual({ ok: false, reason: expect.stringMatching(/signed out/i) });
    expect(refuse({ kind: "not_admin" }, "dashboard.view")).toEqual({ ok: false, reason: expect.stringMatching(/not an administrator/i) });
    expect(refuse({ kind: "not_set_up" }, "dashboard.view")).not.toBeNull();
    for (const role of ADMIN_ROLES) {
      expect(refuse({ kind: "admin", role }, "dashboard.view")).toBeNull();
      expect(refuse({ kind: "admin", role }, "rooms.view") === null, role).toBe(can(role, "rooms.view"));
    }
  });
});

describe("the system status", () => {
  it("reports Realtime from the page's own connection", () => {
    expect(realtimeService("live")).toMatchObject({ state: "operational" });
    expect(realtimeService("connecting")).toMatchObject({ state: "checking" });
    expect(realtimeService("offline")).toMatchObject({ state: "disconnected" });
  });
  it("shows every service as 'checking' until it has been checked, never as operational", () => {
    const services = mergeServices(null, "connecting");
    expect(services.map((s) => s.id)).toEqual(["supabase", "database", "auth", "storage", "realtime", "youtube", "spotify"]);
    expect(services.every((s) => s.state === "checking")).toBe(true);
  });
  it("keeps what the server verified, and replaces Realtime with what the page saw", () => {
    const report = { checkedAt: "2026-12-21T17:00:00Z", services: [{ id: "database" as const, name: "Database", state: "operational" as const, detail: "ok", latencyMs: 80 }] };
    const services = mergeServices(report, "offline");
    expect(services.find((s) => s.id === "database")).toMatchObject({ state: "operational", latencyMs: 80 });
    expect(services.find((s) => s.id === "realtime")).toMatchObject({ state: "disconnected" });
    expect(services.find((s) => s.id === "auth")).toMatchObject({ state: "checking" });
  });
});

describe("the activity sentences", () => {
  const base = { at: "2026-12-21T10:00:00Z", actorName: "Sam", actorUsername: "sam", entityType: "room" as const, entityId: "r1", entityLabel: "Chill", isPrivate: false };
  it("names a public room and its member, and never a private one", () => {
    expect(describeEvent({ ...base, kind: "room_joined" }).reference).toBe("Chill");
    const hidden = describeEvent({ ...base, kind: "room_joined", actorName: null, actorUsername: null, entityLabel: null, isPrivate: true });
    expect(hidden.reference).toBe("Private room");
    expect(JSON.stringify(hidden.text)).toContain("Someone joined a private room");
    expect(describeEvent({ ...base, kind: "playlist_created", entityType: "playlist", entityLabel: null, actorName: null, isPrivate: true }).reference).toBe("Private playlist");
    expect(describeEvent({ ...base, kind: "user_registered", entityType: "user", entityLabel: "@sam" }).reference).toBe("@sam");
  });
});

describe("asking the server from the browser", () => {
  afterEach(() => vi.useRealTimers());
  it("passes an answer straight through", async () => {
    await expect(askWithin(async () => ({ ok: true as const, data: 5 }))).resolves.toEqual({ ok: true, data: 5 });
    await expect(askWithin(async () => ({ ok: false as const, reason: "no" }))).resolves.toEqual({ ok: false, reason: "no" });
  });
  it("turns a dropped connection into a reason", async () => {
    const answer = await askWithin<number>(async () => {
      throw new TypeError("Load failed");
    });
    expect(answer).toEqual({ ok: false, reason: expect.stringMatching(/could not reach/i) });
  });
  it("gives up on a request that never comes back, so nothing stays 'loading'", async () => {
    vi.useFakeTimers();
    const pending = askWithin<number>(() => new Promise(() => {}), 1000);
    await vi.advanceTimersByTimeAsync(1001);
    await expect(pending).resolves.toEqual({ ok: false, reason: expect.stringMatching(/did not answer in time/i) });
  });
});

describe("the Overview's code", () => {
  const read = (path: string) => readFileSync(path, "utf8");
  const files = ["actions.ts", "server.ts", "health.ts", "shape.ts", "ask.ts", "gate.ts"].map((name) => `src/features/admin/overview/${name}`);

  it("never touches the Supabase secret key", () => {
    for (const file of files) expect(read(file), file).not.toMatch(/SUPABASE_SECRET_KEY|getSupabaseAdminConfig|service_role|secretKey/);
  });
  it("never draws anything as HTML", () => {
    for (const file of ["charts", "activity-feed", "live-rooms-panel", "system-status", "overview-dashboard", "kpi-card"].map((n) => `src/features/admin/overview/components/${n}.tsx`)) {
      expect(read(file), file).not.toMatch(/dangerouslySetInnerHTML|\.innerHTML|insertAdjacentHTML|document\.write/);
    }
  });
  it("listens on the channel the database's triggers send to", () => {
    expect(read("src/features/admin/overview/use-admin-pulse.ts")).toContain('"admin:activity"');
    expect(read("supabase/migrations/20261222100000_admin_overview.sql")).toContain("'admin:activity'");
  });
  it("asks the database only through migration 25's functions", () => {
    expect(read("src/features/admin/overview/server.ts")).toMatch(/"admin_overview"[\s\S]*"admin_live_rooms_detail"[\s\S]*"admin_recent_activity"/);
    expect(read("src/features/admin/overview/server.ts")).not.toMatch(/\.from\(/);
  });
  it("checks every action's caller before doing anything", () => {
    const chunks = read("src/features/admin/overview/actions.ts").split("export async function ").slice(1);
    expect(chunks).toHaveLength(4);
    for (const chunk of chunks) expect(chunk.split("\n").slice(0, 5).join("\n")).toMatch(/getAdminVisitor\(/);
  });
  it("never puts a key or an address into a service check's answer", () => {
    const text = read("src/features/admin/overview/health.ts");
    expect(text).not.toMatch(/detail:\s*`[^`]*\$\{(url|key|config\.apiKey)/);
  });
});
