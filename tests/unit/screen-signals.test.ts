import { describe, expect, it } from "vitest";

import { SCREEN_SIGNAL_KINDS, newLinkId, parseIncomingScreenSignal } from "@/lib/screen/signals";

const FROM = "00000000-0000-4000-8000-00000000000b";
const SESSION = "11111111-1111-4111-8111-111111111111";
const LINK = "abcdef0123456789";
const envelope = { from: FROM, presenterSession: SESSION };

const description = (type: "offer" | "answer") => ({ link: LINK, type, sdp: "v=0\r\n" });
const candidate = (index = 0) => ({ link: LINK, candidate: `candidate:${index} 1 udp 1 10.0.0.1 5000 typ host`, sdpMid: "0", sdpMLineIndex: 0, usernameFragment: "frag" });

describe("accepting well-formed screen signals", () => {
  it("accepts each kind", () => {
    const cases = [
      { kind: "watch", data: { link: LINK } },
      { kind: "unwatch", data: { link: LINK } },
      { kind: "offer", data: description("offer") },
      { kind: "answer", data: description("answer") },
      { kind: "candidates", data: [candidate(0), candidate(1)] },
      { kind: "hangup", data: { link: LINK, reason: "ended" } },
      { kind: "hangup", data: { link: LINK } },
    ];
    for (const item of cases) expect(parseIncomingScreenSignal({ ...envelope, ...item }), item.kind).not.toBeNull();
  });

  it("knows exactly the six kinds the database allows", () => {
    expect([...SCREEN_SIGNAL_KINDS]).toEqual(["watch", "unwatch", "offer", "answer", "candidates", "hangup"]);
  });

  it("keeps what it needs and drops anything it does not know about", () => {
    const parsed = parseIncomingScreenSignal({ ...envelope, kind: "watch", data: { link: LINK, extra: "x" }, other: 1 });
    expect(parsed).toEqual({ ...envelope, kind: "watch", data: { link: LINK } });
  });
});

describe("rejecting everything else", () => {
  const ok = { ...envelope, kind: "watch", data: { link: LINK } };

  it("rejects things that are not signals", () => {
    for (const value of [null, undefined, 7, "text", [], {}]) expect(parseIncomingScreenSignal(value)).toBeNull();
  });

  it("rejects an unknown kind, including the voice-only ones", () => {
    expect(parseIncomingScreenSignal({ ...ok, kind: "join" })).toBeNull();
    expect(parseIncomingScreenSignal({ ...ok, kind: "mute" })).toBeNull();
  });

  it("rejects a missing or malformed sender or session", () => {
    expect(parseIncomingScreenSignal({ kind: "watch", data: { link: LINK }, presenterSession: SESSION })).toBeNull();
    expect(parseIncomingScreenSignal({ ...ok, from: "someone" })).toBeNull();
    expect(parseIncomingScreenSignal({ ...ok, presenterSession: "x" })).toBeNull();
    expect(parseIncomingScreenSignal({ ...ok, presenterSession: undefined })).toBeNull();
  });

  it("rejects a bad link id", () => {
    for (const link of ["", "short", "has spaces here!!", "x".repeat(65), 5, null]) {
      expect(parseIncomingScreenSignal({ ...ok, data: { link } }), String(link)).toBeNull();
    }
  });

  it("rejects the wrong shape for the kind", () => {
    expect(parseIncomingScreenSignal({ ...envelope, kind: "offer", data: { link: LINK } })).toBeNull();
    expect(parseIncomingScreenSignal({ ...envelope, kind: "offer", data: description("answer") })).toBeNull(); // an answer pretending to be an offer
    expect(parseIncomingScreenSignal({ ...envelope, kind: "answer", data: description("offer") })).toBeNull();
    expect(parseIncomingScreenSignal({ ...envelope, kind: "candidates", data: { link: LINK } })).toBeNull();
    expect(parseIncomingScreenSignal({ ...envelope, kind: "watch", data: [LINK] })).toBeNull();
  });

  it("rejects an empty candidate list and one that is too long", () => {
    expect(parseIncomingScreenSignal({ ...envelope, kind: "candidates", data: [] })).toBeNull();
    const many = Array.from({ length: 26 }, (_, index) => candidate(index));
    expect(parseIncomingScreenSignal({ ...envelope, kind: "candidates", data: many })).toBeNull();
    expect(parseIncomingScreenSignal({ ...envelope, kind: "candidates", data: many.slice(0, 25) })).not.toBeNull();
  });

  it("rejects oversized text", () => {
    expect(parseIncomingScreenSignal({ ...envelope, kind: "offer", data: { ...description("offer"), sdp: "x".repeat(12_001) } })).toBeNull();
    expect(parseIncomingScreenSignal({ ...envelope, kind: "offer", data: { ...description("offer"), sdp: "" } })).toBeNull();
    expect(parseIncomingScreenSignal({ ...envelope, kind: "candidates", data: [{ ...candidate(), candidate: "c".repeat(1_001) }] })).toBeNull();
    expect(parseIncomingScreenSignal({ ...envelope, kind: "hangup", data: { link: LINK, reason: "r".repeat(41) } })).toBeNull();
  });
});

describe("link ids", () => {
  it("makes ids that pass the validator and differ each time", () => {
    const ids = new Set(Array.from({ length: 50 }, () => newLinkId()));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(parseIncomingScreenSignal({ ...envelope, kind: "watch", data: { link: id } })).not.toBeNull();
  });
});
