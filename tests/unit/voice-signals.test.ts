import { describe, expect, it } from "vitest";

import { newLinkId, parseIncomingSignal } from "@/lib/voice/signals";

const FROM = "11111111-1111-4111-8111-111111111111";
const MINE = "22222222-2222-4222-8222-222222222222";
const THEIRS = "33333333-3333-4333-8333-333333333333";
const LINK = "abcdef0123456789";

const envelope = { from: FROM, fromSession: THEIRS, toSession: MINE };

describe("parseIncomingSignal", () => {
  it("accepts an offer and an answer", () => {
    const offer = parseIncomingSignal({ ...envelope, kind: "offer", data: { link: LINK, type: "offer", sdp: "v=0\r\n" } });
    expect(offer).toMatchObject({ kind: "offer", from: FROM });
    const answer = parseIncomingSignal({ ...envelope, kind: "answer", data: { link: LINK, type: "answer", sdp: "v=0\r\n" } });
    expect(answer).toMatchObject({ kind: "answer" });
  });

  it("accepts a batch of candidates and a hangup", () => {
    const candidates = parseIncomingSignal({
      ...envelope,
      kind: "candidates",
      data: [
        { link: LINK, candidate: "candidate:1 1 udp 2113937151 192.0.2.1 5000 typ host", sdpMid: "0", sdpMLineIndex: 0 },
        { link: LINK, candidate: "", sdpMid: null, sdpMLineIndex: null }, // end-of-candidates marker
      ],
    });
    expect(candidates?.kind).toBe("candidates");
    expect(parseIncomingSignal({ ...envelope, kind: "hangup", data: { link: LINK, reason: "leaving" } })?.kind).toBe("hangup");
    expect(parseIncomingSignal({ ...envelope, kind: "hangup", data: { link: LINK } })?.kind).toBe("hangup");
  });

  it("refuses anything that is not one of the four kinds", () => {
    expect(parseIncomingSignal({ ...envelope, kind: "explode", data: {} })).toBeNull();
    expect(parseIncomingSignal({ ...envelope, data: {} })).toBeNull();
  });

  it("refuses a message without a proper sender or sessions", () => {
    const data = { link: LINK, type: "offer", sdp: "x" };
    expect(parseIncomingSignal({ kind: "offer", data })).toBeNull();
    expect(parseIncomingSignal({ ...envelope, from: "someone", kind: "offer", data })).toBeNull();
    expect(parseIncomingSignal({ ...envelope, fromSession: undefined, kind: "offer", data })).toBeNull();
    expect(parseIncomingSignal({ ...envelope, toSession: "x", kind: "offer", data })).toBeNull();
  });

  it("refuses the wrong shape for each kind", () => {
    expect(parseIncomingSignal({ ...envelope, kind: "offer", data: { link: LINK, type: "answer", sdp: "x" } })).toBeNull(); // an offer that says it is an answer
    expect(parseIncomingSignal({ ...envelope, kind: "answer", data: { link: LINK, type: "offer", sdp: "x" } })).toBeNull();
    expect(parseIncomingSignal({ ...envelope, kind: "offer", data: [] })).toBeNull();
    expect(parseIncomingSignal({ ...envelope, kind: "candidates", data: { link: LINK, candidate: "x" } })).toBeNull();
    expect(parseIncomingSignal({ ...envelope, kind: "candidates", data: [] })).toBeNull();
    expect(parseIncomingSignal({ ...envelope, kind: "hangup", data: "bye" })).toBeNull();
    expect(parseIncomingSignal(null)).toBeNull();
    expect(parseIncomingSignal("text")).toBeNull();
  });

  it("refuses oversized parts", () => {
    expect(parseIncomingSignal({ ...envelope, kind: "offer", data: { link: LINK, type: "offer", sdp: "x".repeat(12_001) } })).toBeNull();
    expect(parseIncomingSignal({ ...envelope, kind: "offer", data: { link: LINK, type: "offer", sdp: "" } })).toBeNull();
    const many = Array.from({ length: 26 }, () => ({ link: LINK, candidate: "c" }));
    expect(parseIncomingSignal({ ...envelope, kind: "candidates", data: many })).toBeNull();
    expect(parseIncomingSignal({ ...envelope, kind: "candidates", data: [{ link: LINK, candidate: "c".repeat(1_001) }] })).toBeNull();
    expect(parseIncomingSignal({ ...envelope, kind: "hangup", data: { link: LINK, reason: "r".repeat(41) } })).toBeNull();
  });

  it("refuses connection names that are too short, too long or contain odd characters", () => {
    for (const link of ["short", "x".repeat(65), "has spaces here!", "semi;colon-12345", ""]) {
      expect(parseIncomingSignal({ ...envelope, kind: "hangup", data: { link } }), link).toBeNull();
    }
  });

  it("drops fields it does not know instead of passing them on", () => {
    const parsed = parseIncomingSignal({ ...envelope, kind: "hangup", data: { link: LINK, evil: "<script>" }, extra: 1 });
    expect(parsed).not.toBeNull();
    expect(JSON.stringify(parsed)).not.toContain("evil");
    expect(JSON.stringify(parsed)).not.toContain("extra");
  });
});

describe("newLinkId", () => {
  it("makes a 16-character name that the validator accepts", () => {
    const id = newLinkId();
    expect(id).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(parseIncomingSignal({ ...envelope, kind: "hangup", data: { link: id } })).not.toBeNull();
  });

  it("is different every time", () => {
    expect(new Set(Array.from({ length: 50 }, () => newLinkId())).size).toBe(50);
  });
});
