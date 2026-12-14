import { describe, expect, it } from "vitest";

import { canAcceptViewer, encodingFor, viewerBitrate, worstCaseUpload } from "@/lib/screen/bitrate";
import { captureSupport, classifyCaptureError, describeCaptureProblem, type CaptureProblem } from "@/lib/screen/capture-errors";
import {
  CAPTURE_MAX_FRAME_RATE,
  MAX_VIEWER_BITRATE_BPS,
  MIN_VIEWER_BITRATE_BPS,
  SCREEN_HEARTBEAT_MS,
  SCREEN_MAX_VIEWERS,
  SCREEN_STALE_AFTER_MS,
  UPLINK_BUDGET_BPS,
} from "@/lib/screen/constants";
import { describeScreenError } from "@/lib/screen/errors";
import { isShareSurface, ownSurfaceLabel, surfaceFromSettings, surfaceLabel } from "@/lib/screen/surface";

describe("the picture quality for each viewer", () => {
  it("gives one viewer the most, but not an unlimited amount", () => {
    expect(viewerBitrate(1)).toBe(MAX_VIEWER_BITRATE_BPS);
    expect(viewerBitrate(2)).toBe(MAX_VIEWER_BITRATE_BPS);
  });

  it("shares the upload budget between viewers", () => {
    expect(viewerBitrate(3)).toBe(2_000_000);
    expect(viewerBitrate(4)).toBe(1_500_000);
    expect(viewerBitrate(6)).toBe(1_000_000);
  });

  it("never goes below the floor, however many are counted", () => {
    expect(viewerBitrate(50)).toBe(MIN_VIEWER_BITRATE_BPS);
    expect(viewerBitrate(1_000)).toBe(MIN_VIEWER_BITRATE_BPS);
  });

  it("treats nonsense counts as one viewer", () => {
    for (const count of [0, -3, Number.NaN]) expect(viewerBitrate(count)).toBe(MAX_VIEWER_BITRATE_BPS);
    expect(viewerBitrate(2.9)).toBe(MAX_VIEWER_BITRATE_BPS); // counted as 2
  });

  it("never gives a later viewer more than an earlier one", () => {
    let previous = Infinity;
    for (let count = 1; count <= SCREEN_MAX_VIEWERS; count++) {
      const value = viewerBitrate(count);
      expect(value).toBeLessThanOrEqual(previous);
      previous = value;
    }
  });

  it("keeps the presenter's total upload inside the budget for every allowed number of viewers", () => {
    for (let count = 1; count <= SCREEN_MAX_VIEWERS; count++) {
      expect(viewerBitrate(count) * count).toBeLessThanOrEqual(UPLINK_BUDGET_BPS);
    }
    expect(worstCaseUpload()).toBeLessThanOrEqual(UPLINK_BUDGET_BPS);
  });

  it("asks for the frame rate and the bitrate together", () => {
    expect(encodingFor(3)).toEqual({ maxBitrate: 2_000_000, maxFramerate: CAPTURE_MAX_FRAME_RATE });
  });

  it("accepts viewers up to the limit and no more", () => {
    expect(canAcceptViewer(0)).toBe(true);
    expect(canAcceptViewer(SCREEN_MAX_VIEWERS - 1)).toBe(true);
    expect(canAcceptViewer(SCREEN_MAX_VIEWERS)).toBe(false);
    expect(canAcceptViewer(SCREEN_MAX_VIEWERS + 5)).toBe(false);
  });
});

describe("the timings", () => {
  it("lets four heartbeats be missed before a share counts as dead", () => {
    expect(SCREEN_STALE_AFTER_MS / SCREEN_HEARTBEAT_MS).toBeGreaterThanOrEqual(4);
  });
});

describe("telling why the screen picker gave nothing", () => {
  const named = (name: string, message = "") => Object.assign(new Error(message), { name });

  it("treats closing the picker as the person's own choice, with nothing to say", () => {
    expect(classifyCaptureError(named("NotAllowedError", "Permission denied"))).toBe("cancelled");
    expect(describeCaptureProblem("cancelled")).toBeNull();
  });

  it("tells an operating-system block apart from a cancel", () => {
    expect(classifyCaptureError(named("NotAllowedError", "Permission denied by system"))).toBe("system_blocked");
    const message = describeCaptureProblem("system_blocked");
    expect(message?.hint).toMatch(/Screen Recording/);
  });

  it("recognises each other cause", () => {
    expect(classifyCaptureError(named("InvalidStateError"))).toBe("needs_click");
    expect(classifyCaptureError(named("NotSupportedError"))).toBe("unsupported");
    expect(classifyCaptureError(named("TypeError"))).toBe("unsupported");
    expect(classifyCaptureError(named("SecurityError"))).toBe("insecure");
    expect(classifyCaptureError(named("NotFoundError"))).toBe("no_source");
    expect(classifyCaptureError(named("NotReadableError"))).toBe("unreadable");
    expect(classifyCaptureError(named("AbortError"))).toBe("unreadable");
    expect(classifyCaptureError(named("SomethingNew"))).toBe("other");
    expect(classifyCaptureError("just text")).toBe("other");
    expect(classifyCaptureError(null)).toBe("other");
  });

  it("calls any failure on an insecure page an insecure-page problem", () => {
    expect(classifyCaptureError(named("NotAllowedError"), false)).toBe("insecure");
  });

  it("has plain words for every problem except the cancel", () => {
    const problems: CaptureProblem[] = ["system_blocked", "needs_click", "unsupported", "insecure", "unreadable", "no_source", "other"];
    for (const problem of problems) {
      const message = describeCaptureProblem(problem);
      expect(message?.title.length, problem).toBeGreaterThan(5);
      expect(message?.hint.length, problem).toBeGreaterThan(5);
    }
  });

  it("says that phones can watch", () => {
    expect(describeCaptureProblem("unsupported")?.hint).toMatch(/watch/i);
  });
});

describe("whether this browser can share a screen", () => {
  it("can when the browser offers getDisplayMedia on a secure page", () => {
    expect(captureSupport({ mediaDevices: { getDisplayMedia: () => {} }, isSecureContext: true })).toEqual({ supported: true });
  });

  it("cannot without the API, which is how phones and tablets look", () => {
    const result = captureSupport({ mediaDevices: {}, isSecureContext: true });
    expect(result.supported).toBe(false);
    if (!result.supported) expect(result.reason).toBe("no_api");
    expect(captureSupport({ mediaDevices: null }).supported).toBe(false);
    expect(captureSupport({}).supported).toBe(false);
  });

  it("cannot on an insecure page, and says so before anything else", () => {
    const result = captureSupport({ mediaDevices: { getDisplayMedia: () => {} }, isSecureContext: false });
    expect(result.supported).toBe(false);
    if (!result.supported) expect(result.reason).toBe("insecure");
  });

  it("does not count a non-function as the API", () => {
    expect(captureSupport({ mediaDevices: { getDisplayMedia: "yes" } }).supported).toBe(false);
  });
});

describe("what is being shared", () => {
  it("reads the label from the browser's own report", () => {
    expect(surfaceFromSettings({ displaySurface: "monitor" })).toBe("monitor");
    expect(surfaceFromSettings({ displaySurface: "window" })).toBe("window");
    expect(surfaceFromSettings({ displaySurface: "browser" })).toBe("browser");
  });

  it("falls back to unknown for anything else", () => {
    expect(surfaceFromSettings({ displaySurface: "application" })).toBe("unknown");
    expect(surfaceFromSettings({})).toBe("unknown");
    expect(surfaceFromSettings(null)).toBe("unknown");
    expect(surfaceFromSettings(undefined)).toBe("unknown");
    expect(surfaceFromSettings({ displaySurface: 7 })).toBe("unknown");
  });

  it("describes it for viewers and for the presenter", () => {
    expect(surfaceLabel("monitor")).toBe("their entire screen");
    expect(surfaceLabel("window")).toBe("a window");
    expect(surfaceLabel("browser")).toBe("a browser tab");
    expect(surfaceLabel("unknown")).toBe("their screen");
    expect(ownSurfaceLabel("monitor")).toBe("your entire screen");
    expect(ownSurfaceLabel("unknown")).toBe("your screen");
  });

  it("knows its own labels", () => {
    for (const value of ["monitor", "window", "browser", "unknown"]) expect(isShareSurface(value)).toBe(true);
    expect(isShareSurface("tab")).toBe(false);
    expect(isShareSurface(undefined)).toBe(false);
  });
});

describe("what the database says, in words", () => {
  it("tells a missing migration apart from everything else", () => {
    for (const error of [{ code: "PGRST202", message: "x" }, { code: "42883", message: "x" }, { message: "Could not find the function public.get_screen_share(p_room_id) in the schema cache" }]) {
      expect(describeScreenError(error).kind).toBe("not_set_up");
    }
  });

  it("explains that someone else is sharing", () => {
    const failure = describeScreenError({ message: "someone_is_presenting", code: "55006" });
    expect(failure.kind).toBe("someone_presenting");
    expect(failure.message).toMatch(/Someone else is sharing/);
    expect(failure.benign).toBe(false);
  });

  it("explains the other refusals", () => {
    expect(describeScreenError({ message: "room_closed" }).kind).toBe("closed");
    expect(describeScreenError({ message: "not_allowed" }).kind).toBe("not_member");
    expect(describeScreenError({ message: "not_signed_in" }).kind).toBe("not_signed_in");
    expect(describeScreenError({ code: "PGRST301", message: "" }).kind).toBe("not_signed_in");
    expect(describeScreenError({ message: "JWT expired" }).kind).toBe("not_signed_in");
    expect(describeScreenError({ message: "too_many_signals" }).kind).toBe("rate_limited");
    expect(describeScreenError(new TypeError("Failed to fetch")).kind).toBe("network");
    expect(describeScreenError("who knows").kind).toBe("other");
    expect(describeScreenError(undefined).kind).toBe("other");
  });

  it("treats a share that ended a moment ago as a normal race, not an error", () => {
    const failure = describeScreenError({ message: "nobody_presenting" });
    expect(failure.kind).toBe("nobody_presenting");
    expect(failure.benign).toBe(true);
  });

  it("never lets a technical word reach the person", () => {
    for (const error of [{ message: "someone_is_presenting" }, { message: "room_closed" }, { message: "too_many_signals" }, { message: "weird" }, { code: "PGRST202", message: "x" }]) {
      expect(describeScreenError(error).message).not.toMatch(/_|PGRST|rpc|function/i);
    }
  });
});
