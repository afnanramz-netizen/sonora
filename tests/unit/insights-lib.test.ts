import { describe, expect, it } from "vitest";

import { computeGenreReport, genreMessage } from "@/lib/insights/genres";
import { parseSummary, spotifyTrackIdFromUri } from "@/lib/insights/parse";
import {
  addDays,
  bucketDays,
  daysBetween,
  durationParts,
  formatDay,
  formatDuration,
  formatRangeLabel,
  isIsoDay,
  MAX_RANGE_DAYS,
  parseRange,
  percentChange,
  presetRange,
  rangeSearch,
  todayIn,
} from "@/lib/insights/ranges";
import { rangeQuerySchema, timeZoneSchema } from "@/lib/insights/schemas";

const params = (query: Record<string, string>) => ({ get: (name: string) => query[name] ?? null });
const URL_ = "https://project.supabase.co";
const ID = "11111111-1111-4111-8111-111111111111";

describe("dates", () => {
  it("knows a real date from a made-up one", () => {
    for (const good of ["2026-12-14", "2024-02-29", "2026-01-01"]) expect(isIsoDay(good), good).toBe(true);
    for (const bad of ["2026-02-30", "2025-02-29", "2026-13-01", "2026-1-1", "20261214", "2026-12-14T00:00:00Z", "", "today", 20261214, null, undefined]) expect(isIsoDay(bad), String(bad)).toBe(false);
  });

  it("adds and counts days across months, years and leap days", () => {
    expect(addDays("2026-12-14", 1)).toBe("2026-12-15");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2024-03-01", -1)).toBe("2024-02-29");
    expect(addDays("2026-12-14", -6)).toBe("2026-12-08");
    expect(daysBetween("2026-12-08", "2026-12-14")).toBe(7);
    expect(daysBetween("2026-12-14", "2026-12-14")).toBe(1);
    expect(daysBetween("2025-12-14", "2026-12-14")).toBe(366);
  });

  it("finds today in the person's own zone, not the computer's", () => {
    const now = new Date("2026-12-14T23:30:00Z");
    expect(todayIn("UTC", now)).toBe("2026-12-14");
    expect(todayIn(null, now)).toBe("2026-12-14");
    expect(todayIn("Pacific/Kiritimati", now)).toBe("2026-12-15"); // UTC+14
    expect(todayIn("Pacific/Pago_Pago", now)).toBe("2026-12-14"); // UTC-11
    expect(todayIn("Pacific/Pago_Pago", new Date("2026-12-14T05:00:00Z"))).toBe("2026-12-13");
    expect(todayIn("Not/AZone", now)).toBe("2026-12-14");
    expect(todayIn("", now)).toBe("2026-12-14");
  });
});

describe("the ranges on offer", () => {
  const today = "2026-12-14";
  it("gives each preset exactly the days it names", () => {
    expect(presetRange("7d", today)).toEqual({ preset: "7d", from: "2026-12-08", to: today });
    expect(presetRange("30d", today)).toEqual({ preset: "30d", from: "2026-11-15", to: today });
    expect(presetRange("month", today)).toEqual({ preset: "month", from: "2026-12-01", to: today });
    expect(presetRange("lastmonth", today)).toEqual({ preset: "lastmonth", from: "2026-11-01", to: "2026-11-30" });
    const year = presetRange("year", today);
    expect(daysBetween(year.from, year.to)).toBe(MAX_RANGE_DAYS);
  });

  it("handles the edges of months and years", () => {
    expect(presetRange("lastmonth", "2026-01-15")).toEqual({ preset: "lastmonth", from: "2025-12-01", to: "2025-12-31" });
    expect(presetRange("lastmonth", "2026-03-01")).toEqual({ preset: "lastmonth", from: "2026-02-01", to: "2026-02-28" });
    expect(presetRange("lastmonth", "2024-03-10")).toEqual({ preset: "lastmonth", from: "2024-02-01", to: "2024-02-29" });
    expect(presetRange("month", "2026-12-01")).toEqual({ preset: "month", from: "2026-12-01", to: "2026-12-01" });
  });

  it("reads a named range, or two dates, from an address", () => {
    expect(parseRange(params({ range: "30d" }), today)).toEqual({ preset: "30d", from: "2026-11-15", to: today });
    expect(parseRange(params({ from: "2026-11-01", to: "2026-11-20" }), today)).toEqual({ preset: "custom", from: "2026-11-01", to: "2026-11-20" });
    expect(parseRange(params({ from: today, to: today }), today)).toEqual({ preset: "custom", from: today, to: today });
    // a named range wins over dates
    expect(parseRange(params({ range: "7d", from: "2026-01-01", to: "2026-02-01" }), today).preset).toBe("7d");
  });

  it("falls back to the last 7 days for anything odd, and never lets anything odd through", () => {
    const fallback = presetRange("7d", today);
    const odd: Record<string, string>[] = [
      {},
      { range: "forever" },
      { range: "" },
      { from: "2026-11-01" },
      { to: "2026-11-01" },
      { from: "2026-11-20", to: "2026-11-01" },
      { from: "2026-11-01", to: "2026-12-15" }, // the future
      { from: "2025-01-01", to: "2026-12-14" }, // more than 366 days
      { from: "2026-02-30", to: "2026-03-01" },
      { from: "abc", to: "def" },
      { from: "2026-11-01'; drop table x;--", to: "2026-11-02" },
      { from: "2026-11-01", to: "2026-11-02T00:00:00Z" },
    ];
    for (const query of odd) expect(parseRange(params(query), today), JSON.stringify(query)).toEqual(fallback);
  });

  it("accepts exactly 366 days and no more", () => {
    expect(parseRange(params({ from: "2025-12-14", to: "2026-12-14" }), today).preset).toBe("custom");
    expect(parseRange(params({ from: "2025-12-13", to: "2026-12-14" }), today).preset).toBe("7d");
  });

  it("writes a range back into an address that reads back the same", () => {
    for (const range of [presetRange("30d", today), { preset: "custom" as const, from: "2026-11-01", to: "2026-11-20" }]) {
      const search = new URLSearchParams(rangeSearch(range).slice(1));
      expect(parseRange(search, today)).toEqual(range);
    }
  });

  it("checks the dates a route is asked about", () => {
    expect(rangeQuerySchema.safeParse({ from: "2026-12-01", to: "2026-12-14" }).success).toBe(true);
    for (const bad of [{ from: "2026-12-01" }, { from: "x", to: "2026-12-14" }, { from: null, to: null }, { from: "2026-02-30", to: "2026-03-01" }]) expect(rangeQuerySchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    expect(timeZoneSchema.safeParse({ zone: "Europe/Berlin" }).success).toBe(true);
    expect(timeZoneSchema.safeParse({ zone: "Etc/GMT+5" }).success).toBe(true);
    for (const bad of [{ zone: "" }, { zone: "a b" }, { zone: "x;y" }, { zone: "a".repeat(65) }, {}, { zone: 5 }]) expect(timeZoneSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });
});

describe("words and numbers", () => {
  it("says how long in plain units, never rounding up into a bigger one", () => {
    expect(formatDuration(0)).toBe("0 min");
    expect(formatDuration(-5)).toBe("0 min");
    expect(formatDuration(1)).toBe("Under a minute");
    expect(formatDuration(59)).toBe("Under a minute");
    expect(formatDuration(60)).toBe("1 min");
    expect(formatDuration(3599)).toBe("59 min");
    expect(formatDuration(3600)).toBe("1 h 00 min");
    expect(formatDuration(3600 + 5 * 60)).toBe("1 h 05 min");
    expect(formatDuration(24 * 3600 - 1)).toBe("23 h 59 min");
    expect(formatDuration(24 * 3600)).toBe("1 d 0 h");
    expect(formatDuration(2 * 86400 + 3 * 3600 + 1799)).toBe("2 d 3 h");
    expect(formatDuration(90.9)).toBe("1 min");
  });

  it("splits an amount into big numbers and small units that read the same as the sentence", () => {
    const read = (seconds: number) => durationParts(seconds).map((part) => `${part.value} ${part.unit}`).join(" ");
    expect(durationParts(0)).toEqual([{ value: "0", unit: "min" }]);
    expect(durationParts(30)).toEqual([{ value: "<1", unit: "min" }]);
    expect(durationParts(34 * 60)).toEqual([{ value: "34", unit: "min" }]);
    expect(durationParts(3600 + 5 * 60)).toEqual([{ value: "1", unit: "h" }, { value: "05", unit: "min" }]);
    expect(durationParts(2 * 86400 + 3 * 3600 + 1799)).toEqual([{ value: "2", unit: "d" }, { value: "3", unit: "h" }]);
    for (const seconds of [0, 59, 60, 3599, 3600, 86399, 86400, 300000]) {
      if (seconds >= 60) expect(read(seconds), String(seconds)).toBe(formatDuration(seconds));
    }
  });

  it("compares with the period before, or says there is nothing to compare with", () => {
    expect(percentChange(150, 100)).toBe(50);
    expect(percentChange(50, 100)).toBe(-50);
    expect(percentChange(100, 100)).toBe(0);
    expect(percentChange(0, 100)).toBe(-100);
    expect(percentChange(100, 0)).toBeNull();
    expect(percentChange(0, 0)).toBeNull();
    expect(percentChange(1, 3)).toBe(-67);
  });

  it("names days and ranges in English without using the computer's zone", () => {
    expect(formatDay("2026-12-14")).toBe("Mon 14 Dec");
    expect(formatDay("2026-01-01")).toBe("Thu 1 Jan");
    expect(formatRangeLabel({ preset: "7d", from: "2026-12-08", to: "2026-12-14" })).toBe("8 Dec 2026 to 14 Dec 2026");
    expect(formatRangeLabel({ preset: "custom", from: "2026-12-14", to: "2026-12-14" })).toBe("14 Dec 2026");
  });
});

describe("grouping many days into a readable chart", () => {
  const make = (count: number) => Array.from({ length: count }, (_, i) => ({ day: addDays("2026-01-01", i), seconds: i + 1 }));

  it("leaves a short range alone", () => {
    const days = make(7);
    expect(bucketDays(days).map((bar) => bar.seconds)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(bucketDays([])).toEqual([]);
    expect(bucketDays(make(40))).toHaveLength(40);
  });

  it("groups a long range into at most 40 bars, adding nothing and losing nothing", () => {
    for (const count of [41, 80, 100, 365, 366]) {
      const days = make(count);
      const bars = bucketDays(days);
      expect(bars.length, String(count)).toBeLessThanOrEqual(40);
      expect(bars.reduce((sum, bar) => sum + bar.seconds, 0)).toBe(days.reduce((sum, day) => sum + day.seconds, 0));
      expect(bars[0]!.from).toBe(days[0]!.day);
      expect(bars[bars.length - 1]!.to).toBe(days[days.length - 1]!.day);
      for (let i = 1; i < bars.length; i += 1) expect(addDays(bars[i - 1]!.to, 1)).toBe(bars[i]!.from);
    }
  });
});

describe("reading the database's answer", () => {
  const summary = (over: Record<string, unknown> = {}) => ({
    from: "2026-12-08",
    to: "2026-12-14",
    time_zone: "Europe/Berlin",
    today: "2026-12-14",
    first_day: "2026-12-01",
    totals: { seconds: 5400, verified_seconds: 3600, reported_seconds: 1800, shared_seconds: 600, night_seconds: 120, sessions: 3, active_days: 2 },
    previous: { from: "2026-12-01", to: "2026-12-07", seconds: 1000 },
    days: [{ day: "2026-12-14", seconds: 5400 }],
    streak: { current: 2, longest: 5 },
    top_tracks: [{ provider: "youtube", id: "dQw4w9WgXcQ", seconds: 300 }],
    companions: [{ id: ID, username: "bob", display_name: "Bob", avatar_path: null, seconds: 600 }],
    ...over,
  });

  it("turns it into what the screens use", () => {
    const parsed = parseSummary(summary(), URL_);
    expect(parsed).toMatchObject({
      timeZone: "Europe/Berlin",
      firstDay: "2026-12-01",
      totals: { seconds: 5400, verifiedSeconds: 3600, reportedSeconds: 1800, sharedSeconds: 600, nightSeconds: 120, sessions: 3, activeDays: 2 },
      streak: { current: 2, longest: 5 },
      topTracks: [{ provider: "youtube", id: "dQw4w9WgXcQ", seconds: 300 }],
      companions: [{ id: ID, username: "bob", displayName: "Bob", avatarUrl: null, seconds: 600 }],
    });
  });

  it("reads big numbers sent as text, and an empty record", () => {
    expect(parseSummary(summary({ totals: { seconds: "5400", verified_seconds: "3600", reported_seconds: "1800", shared_seconds: "0", night_seconds: "0", sessions: "3", active_days: "2" } }), URL_)?.totals.seconds).toBe(5400);
    expect(parseSummary(summary({ first_day: null, days: [], top_tracks: [], companions: [] }), URL_)).toMatchObject({ firstDay: null, days: [], topTracks: [], companions: [] });
  });

  it("builds a companion's picture address from the stored path", () => {
    const parsed = parseSummary(summary({ companions: [{ id: ID, username: "bob", display_name: "Bob", avatar_path: `${ID}/0b7e3c1a-5d2f-4c8e-9a61-3f4d5e6a7b8c.webp`, seconds: 60 }] }), URL_);
    expect(parsed?.companions[0]?.avatarUrl).toBe(`${URL_}/storage/v1/object/public/avatars/${ID}/0b7e3c1a-5d2f-4c8e-9a61-3f4d5e6a7b8c.webp`);
  });

  it("refuses anything that does not have the exact shape", () => {
    for (const bad of [
      null,
      "x",
      [],
      {},
      summary({ from: "2026-02-30" }),
      summary({ today: "now" }),
      summary({ time_zone: "" }),
      summary({ totals: { seconds: -1, verified_seconds: 0, reported_seconds: 0, shared_seconds: 0, night_seconds: 0, sessions: 0, active_days: 0 } }),
      summary({ totals: null }),
      summary({ days: Array.from({ length: 367 }, () => ({ day: "2026-12-14", seconds: 1 })) }),
      summary({ days: [{ day: "never", seconds: 1 }] }),
      summary({ top_tracks: [{ provider: "tidal", id: "x", seconds: 1 }] }),
      summary({ companions: [{ id: "bad", username: "bob", display_name: "Bob", avatar_path: null, seconds: 1 }] }),
      summary({ streak: { current: "x", longest: 1 } }),
    ]) {
      expect(parseSummary(bad, URL_), JSON.stringify(bad).slice(0, 90)).toBeNull();
    }
  });
});

describe("a Spotify song link", () => {
  it("gives the song id, and nothing for anything else", () => {
    expect(spotifyTrackIdFromUri("spotify:track:4uLU6hMCjMI75M1A2tKUQC")).toBe("4uLU6hMCjMI75M1A2tKUQC");
    for (const bad of ["spotify:album:4uLU6hMCjMI75M1A2tKUQC", "spotify:track:short", "spotify:track:4uLU6hMCjMI75M1A2tKUQC!", "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", "spotify:track:4uLU6hMCjMI75M1A2tKUQC:extra", "", null, undefined, 5, {}]) {
      expect(spotifyTrackIdFromUri(bad), String(bad)).toBeNull();
    }
  });
});

describe("genres", () => {
  const genres = new Map<string, string[]>([
    ["A", ["Indie Rock", " pop "]],
    ["B", ["pop"]],
    ["C", []],
    ["D", ["jazz"]],
  ]);

  it("adds each song's time to every genre of its artists, case and spaces ignored, biggest first", () => {
    const report = computeGenreReport(
      [
        { seconds: 600, artistIds: ["A"] },
        { seconds: 300, artistIds: ["B"] },
        { seconds: 100, artistIds: ["D"] },
      ],
      genres,
    );
    expect(report.genres).toEqual([
      { genre: "pop", seconds: 900 },
      { genre: "indie rock", seconds: 600 },
      { genre: "jazz", seconds: 100 },
    ]);
    expect(report).toMatchObject({ songs: 3, coveredSongs: 3, coveredSeconds: 1000, totalSeconds: 1000 });
  });

  it("counts a genre once per song even if two artists share it", () => {
    const report = computeGenreReport([{ seconds: 200, artistIds: ["A", "B"] }], genres);
    expect(report.genres.find((entry) => entry.genre === "pop")?.seconds).toBe(200);
  });

  it("says how much has no genre instead of guessing", () => {
    const report = computeGenreReport(
      [
        { seconds: 600, artistIds: ["C"] },
        { seconds: 400, artistIds: ["unknown"] },
        { seconds: 100, artistIds: [] },
        { seconds: 50, artistIds: ["D"] },
      ],
      genres,
    );
    expect(report.genres).toEqual([{ genre: "jazz", seconds: 50 }]);
    expect(report).toMatchObject({ songs: 4, coveredSongs: 1, coveredSeconds: 50, totalSeconds: 1150 });
  });

  it("is empty for no songs, and keeps ties in a steady order and at most eight genres", () => {
    expect(computeGenreReport([], genres)).toEqual({ genres: [], coveredSongs: 0, songs: 0, coveredSeconds: 0, totalSeconds: 0 });
    const many = new Map<string, string[]>([["X", ["g9", "g1", "g8", "g2", "g7", "g3", "g6", "g4", "g5", "g0"]]]);
    const report = computeGenreReport([{ seconds: 60, artistIds: ["X"] }], many);
    expect(report.genres).toHaveLength(8);
    expect(report.genres.map((entry) => entry.genre)).toEqual(["g0", "g1", "g2", "g3", "g4", "g5", "g6", "g7"]);
  });

  it("explains every reason it could not be drawn, and says nothing for 'no songs'", () => {
    expect(genreMessage("empty")).toBeNull();
    expect(genreMessage("not_connected")).toMatch(/Connect your Spotify/);
    expect(genreMessage("reconnect")).toMatch(/connection has ended/);
    expect(genreMessage("not_allowed")).toMatch(/tester list/);
    expect(genreMessage("rate_limited")).toMatch(/slow down/);
    expect(genreMessage("unavailable")).toMatch(/did not answer/);
  });
});
