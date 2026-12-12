import { describe, expect, it } from "vitest";

import { formatCount, formatDuration, formatRelativeMinutes, greetingForHour, initials } from "@/lib/format";

describe("formatDuration", () => {
  it("formats minutes and seconds", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(74)).toBe("1:14");
    expect(formatDuration(225)).toBe("3:45");
    expect(formatDuration(3605)).toBe("60:05");
  });

  it("is safe with bad input", () => {
    expect(formatDuration(-5)).toBe("0:00");
    expect(formatDuration(Number.NaN)).toBe("0:00");
    expect(formatDuration(59.9)).toBe("0:59");
  });
});

describe("formatCount", () => {
  it("shortens big numbers", () => {
    expect(formatCount(18)).toBe("18");
    expect(formatCount(999)).toBe("999");
    expect(formatCount(1000)).toBe("1K");
    expect(formatCount(2400)).toBe("2.4K");
    expect(formatCount(18700)).toBe("18.7K");
    expect(formatCount(482000)).toBe("482K");
    expect(formatCount(2_400_000)).toBe("2.4M");
    expect(formatCount(3_300_000_000)).toBe("3.3B");
  });

  it("is safe with bad input", () => {
    expect(formatCount(-1)).toBe("0");
    expect(formatCount(Number.NaN)).toBe("0");
  });
});

describe("formatRelativeMinutes", () => {
  it("reads naturally", () => {
    expect(formatRelativeMinutes(0)).toBe("just now");
    expect(formatRelativeMinutes(5)).toBe("5m ago");
    expect(formatRelativeMinutes(190)).toBe("3h ago");
    expect(formatRelativeMinutes(2900)).toBe("2d ago");
    expect(formatRelativeMinutes(Number.NaN)).toBe("just now");
  });
});

describe("initials and greetingForHour", () => {
  it("takes the first and last initial", () => {
    expect(initials("Alex Rivera")).toBe("AR");
    expect(initials("alex")).toBe("A");
    expect(initials("  Mary Jane Watson ")).toBe("MW");
    expect(initials("   ")).toBe("?");
  });

  it("greets by time of day", () => {
    expect(greetingForHour(4)).toBe("Good evening");
    expect(greetingForHour(5)).toBe("Good morning");
    expect(greetingForHour(11)).toBe("Good morning");
    expect(greetingForHour(12)).toBe("Good afternoon");
    expect(greetingForHour(17)).toBe("Good afternoon");
    expect(greetingForHour(18)).toBe("Good evening");
  });
});
