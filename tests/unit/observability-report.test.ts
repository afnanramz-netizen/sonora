import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FeatureErrorBoundary } from "@/components/shared/feature-error-boundary";
import { registerDiagnostics, sanitizeReading, snapshotDiagnostics } from "@/lib/observability/diagnostics";
import { parseClientErrorReport } from "@/lib/observability/client-report";
import { createReporter, MAX_REPORTS_PER_PAGE, recordToLogFields, type ErrorRecord } from "@/lib/observability/report";
import * as reportModule from "@/lib/observability/report";

const JWT = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk";

function setup(browser: boolean, extra: { maxPerPage?: number } = {}) {
  const sent: ErrorRecord[] = [];
  const logged: ErrorRecord[] = [];
  const reporter = createReporter({
    runsInBrowser: browser,
    send: (record) => sent.push(record),
    log: (record) => logged.push(record),
    path: () => "/rooms/72811d55-9721-42c6-94a8-1227ad552ab8",
    state: () => ({ online: true, visible: false }),
    ...extra,
  });
  return { reporter, sent, logged };
}

describe("diagnostics: counts and states, never content", () => {
  const cleanup: (() => void)[] = [];
  afterEach(() => {
    for (const stop of cleanup.splice(0)) stop();
  });

  it("keeps numbers, booleans and short lowercase words only", () => {
    expect(
      sanitizeReading({ connections: 1, ok: true, socket: "open", state: "not_set_up", name: "Sam Smith", said: "hello there", email: "sam@x.co", nested: { a: 1 }, list: [1], nan: Number.NaN, long: "a".repeat(40), "Bad Key": 1 }),
    ).toEqual({ connections: 1, ok: true, socket: "open", state: "not_set_up" });
  });

  it("joins every registered reader under its area name, and removes a reader when told", () => {
    cleanup.push(registerDiagnostics("alpha", () => ({ count: 2 })));
    const stopBeta = registerDiagnostics("beta", () => ({ phase: "idle", ready: true }));
    expect(snapshotDiagnostics()).toMatchObject({ "alpha.count": 2, "beta.phase": "idle", "beta.ready": true });
    stopBeta();
    expect(snapshotDiagnostics()).not.toHaveProperty("beta.phase");
  });

  it("a reader that throws is skipped, and an old reader cannot remove a newer one", () => {
    cleanup.push(registerDiagnostics("broken", () => { throw new Error("nope"); }));
    const first = registerDiagnostics("same", () => ({ n: 1 }));
    cleanup.push(registerDiagnostics("same", () => ({ n: 2 })));
    first(); // the replaced reader's remover must not remove the replacement
    const snapshot = snapshotDiagnostics();
    expect(snapshot["same.n"]).toBe(2);
    expect(snapshot).not.toHaveProperty("broken.x");
  });

  it("refuses an area name that is not a plain lowercase word", () => {
    cleanup.push(registerDiagnostics("Bad Name!", () => ({ n: 1 })));
    cleanup.push(registerDiagnostics("sam@example.com", () => ({ n: 1 })));
    expect(Object.keys(snapshotDiagnostics()).some((key) => key.startsWith("Bad") || key.includes("@"))).toBe(false);
  });

  it("caps what one reader can say (16 values) and what a whole report carries (40)", () => {
    const many = Object.fromEntries(Array.from({ length: 30 }, (_, index) => [`n${index}`, index]));
    expect(Object.keys(sanitizeReading(many))).toHaveLength(16);
    for (const name of ["one", "two", "three"]) cleanup.push(registerDiagnostics(name, () => many));
    expect(Object.keys(snapshotDiagnostics())).toHaveLength(40);
  });
});

describe("the reporter", () => {
  it("on the server writes one record to the log, with no page, no diagnostics and no browser state", () => {
    const { reporter, logged, sent } = setup(false);
    reporter.report(Object.assign(new Error("room full"), { code: "54000" }), "rooms.join", { op: "join_room" });
    expect(sent).toHaveLength(0);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ where: "rooms.join", name: "Error", code: "54000", message: "room full", context: { op: "join_room" }, diagnostics: {} });
    expect(logged[0]).not.toHaveProperty("path");
    expect(logged[0]).not.toHaveProperty("online");
  });

  it("in the browser sends the record with the page (ids removed), the browser state and the app's counts", () => {
    const stop = registerDiagnostics("live", () => ({ connections: 1, channels: 5, socket: "open" }));
    const { reporter, sent, logged } = setup(true);
    reporter.report(new Error("boom"), "boundary.room.voice", { phase: "joining" });
    stop();
    expect(logged).toHaveLength(0);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      where: "boundary.room.voice",
      path: "/rooms/<id>",
      online: true,
      visible: false,
      context: { phase: "joining" },
      diagnostics: { "live.connections": 1, "live.channels": 5, "live.socket": "open" },
    });
  });

  it("never lets a secret, an email or a typed sentence into the record", () => {
    const { reporter, sent } = setup(true);
    reporter.report(new Error(`failed for sam@example.com with ${JWT}`), "chat.send", { token: JWT, message: "hello how are you", note: "a typed sentence here", count: 2 });
    const text = JSON.stringify(sent[0]);
    expect(text).not.toContain("sam@example.com");
    expect(text).not.toContain("eyJ");
    expect(text).not.toContain("hello how are you");
    expect(text).not.toContain("a typed sentence");
    expect(sent[0]!.context).toEqual({ token: "[redacted]", message: "[redacted]", note: "[text]", count: 2 });
  });

  it("in the browser sends the same report only once, and at most 10 different ones per page", () => {
    const { reporter, sent } = setup(true);
    for (let index = 0; index < 5; index += 1) reporter.report(new Error("same"), "a.b");
    expect(sent).toHaveLength(1);
    for (let index = 0; index < 30; index += 1) reporter.report(new Error(`different ${index}`), "a.b");
    expect(sent).toHaveLength(MAX_REPORTS_PER_PAGE);
  });

  it("on the server does not dedupe or cap (each failure is its own log line)", () => {
    const { reporter, logged } = setup(false);
    for (let index = 0; index < 25; index += 1) reporter.report(new Error("same"), "a.b");
    expect(logged).toHaveLength(25);
  });

  it("replaces a badly named place with 'unknown'", () => {
    const { reporter, sent } = setup(true);
    reporter.report(new Error("x"), "Has Spaces And sam@example.com");
    expect(sent[0]!.where).toBe("unknown");
  });

  it("hands each record to a monitoring sink if one was attached, and a broken sink changes nothing", () => {
    const { reporter, sent } = setup(true);
    const seen: ErrorRecord[] = [];
    reporter.setSink((record) => seen.push(record));
    reporter.report(new Error("one"), "x.y");
    expect(seen).toHaveLength(1);
    expect(seen[0]).toBe(sent[0]);
    reporter.setSink(() => {
      throw new Error("sink down");
    });
    expect(() => reporter.report(new Error("two"), "x.y")).not.toThrow();
    expect(sent).toHaveLength(2);
    reporter.setSink(null);
    reporter.report(new Error("three"), "x.y");
    expect(seen).toHaveLength(1);
  });

  it("does not hand the sink a record that was deduped away", () => {
    const { reporter } = setup(true);
    const seen: ErrorRecord[] = [];
    reporter.setSink((record) => seen.push(record));
    reporter.report(new Error("same"), "x.y");
    reporter.report(new Error("same"), "x.y");
    expect(seen).toHaveLength(1);
  });

  it("never throws, whatever it is given", () => {
    const reporter = createReporter({
      runsInBrowser: true,
      send: () => {
        throw new Error("network down");
      },
      log: () => {},
      path: () => {
        throw new Error("no window");
      },
      state: () => ({}),
    });
    const hostile = { get message(): string { throw new Error("getter"); } };
    expect(() => reporter.report(hostile, "x.y")).not.toThrow();
    expect(() => reporter.report(undefined, "x.y")).not.toThrow();
    expect(() => reporter.report(new Error("x"), "x.y", { get bad(): string { throw new Error("getter"); } })).not.toThrow();
  });

  it("flattens a record into safe log fields", () => {
    const fields = recordToLogFields({
      where: "voice.connect",
      name: "Error",
      code: "PGRST202",
      status: 404,
      digest: "123",
      message: "Could not find the function",
      path: "/rooms/<id>",
      context: { phase: "joining" },
      diagnostics: { "live.channels": 5, "voice.phase": "joining" },
      online: true,
      visible: true,
    });
    expect(fields).toEqual({
      where: "voice.connect",
      error_name: "Error",
      error_code: "PGRST202",
      error_status: 404,
      error_digest: "123",
      error_message: "Could not find the function",
      path: "/rooms/<id>",
      online: true,
      visible: true,
      ctx_phase: "joining",
      "diag_live.channels": 5,
      "diag_voice.phase": "joining",
    });
  });
});

describe("parseClientErrorReport: the server does not trust the browser", () => {
  const good = { where: "boundary.chat.panel", name: "TypeError", code: "X1", status: 500, digest: "abc123", message: "bad", path: "/rooms/72811d55-9721-42c6-94a8-1227ad552ab8", context: { phase: "joining" }, diagnostics: { "live.connections": 1, "voice.phase": "idle" }, online: true, visible: true };

  it("accepts a well-formed report and rebuilds it", () => {
    expect(parseClientErrorReport(good)).toEqual({ ...good, path: "/rooms/<id>" });
  });

  it("rejects anything that is not an object with a proper place name", () => {
    for (const body of [null, undefined, 1, "x", [], [good], {}, { ...good, where: "Bad Place" }, { ...good, where: 5 }, { ...good, where: "x".repeat(80) }]) expect(parseClientErrorReport(body)).toBeNull();
  });

  it("scrubs the message and the context again, and drops fields it does not know", () => {
    const parsed = parseClientErrorReport({ ...good, message: `leak ${JWT} sam@example.com`, context: { token: JWT, said: "free text here", n: 1 }, extra: "ignored", cookie: "ignored" });
    expect(parsed!.message).toBe("leak [jwt] [email]");
    expect(parsed!.context).toEqual({ token: "[redacted]", said: "[text]", n: 1 });
    expect(parsed).not.toHaveProperty("extra");
    expect(parsed).not.toHaveProperty("cookie");
  });

  it("repairs or drops badly typed small fields", () => {
    const parsed = parseClientErrorReport({ where: "a.b", name: "Not A Token!", code: { x: 1 }, status: 99999, digest: "bad digest", path: 5, online: "yes", visible: 1, diagnostics: "no", context: [1] });
    expect(parsed).toEqual({ where: "a.b", name: "Error", context: {}, diagnostics: {} });
  });

  it("keeps only plausible diagnostics (an area, a dot, a name; a number, a flag or a short word)", () => {
    const parsed = parseClientErrorReport({
      where: "a.b",
      diagnostics: { "live.channels": 5, "voice.phase": "joining", "bad key": 1, "live.said": "hello there friend", "live.text": "x".repeat(60), "Live.Count": 3, nodot: 1, "live.nested": { a: 1 } },
    });
    expect(parsed!.diagnostics).toEqual({ "live.channels": 5, "voice.phase": "joining" });
  });

  it("caps the number of diagnostics it reads", () => {
    const many = Object.fromEntries(Array.from({ length: 200 }, (_, index) => [`live.n${index}`, index]));
    expect(Object.keys(parseClientErrorReport({ where: "a.b", diagnostics: many })!.diagnostics).length).toBeLessThanOrEqual(60);
  });
});

describe("FeatureErrorBoundary", () => {
  let report: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    report = vi.spyOn(reportModule, "reportError").mockImplementation(() => {});
  });
  afterEach(() => report.mockRestore());

  it("shows its children until something inside breaks", () => {
    const boundary = new FeatureErrorBoundary({ name: "x.y", children: "the feature" });
    expect(boundary.render()).toBe("the feature");
  });

  it("after an error it renders the fallback (or nothing) and reports once, naming the feature", () => {
    const boundary = new FeatureErrorBoundary({ name: "room.voice", children: "the feature", fallback: "sorry" });
    boundary.state = FeatureErrorBoundary.getDerivedStateFromError();
    boundary.componentDidCatch(new Error("boom"));
    expect(boundary.render()).toBe("sorry");
    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith(expect.any(Error), "boundary.room.voice");

    const quiet = new FeatureErrorBoundary({ name: "shell.achievement_reveal", children: "x" });
    quiet.state = { failed: true };
    expect(quiet.render()).toBeNull();
  });

  it("gives a function fallback a way to try again", () => {
    const boundary = new FeatureErrorBoundary({ name: "x.y", children: "feature", fallback: (retry: () => void) => `retry:${typeof retry}` });
    boundary.state = { failed: true };
    expect(boundary.render()).toBe("retry:function");
    const updates: unknown[] = [];
    boundary.setState = ((value: unknown) => updates.push(value)) as never;
    boundary.retry();
    expect(updates).toEqual([{ failed: false }]);
  });
});
