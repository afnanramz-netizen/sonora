import { describe, expect, it } from "vitest";

import { RECONNECT_DELAYS_MS } from "@/lib/voice/constants";
import { isOfferer, planMesh, reconnectDelay, summarizeConnections, type VoicePeer } from "@/lib/voice/mesh-plan";

const peer = (userId: string, sessionId = `s-${userId}`): VoicePeer => ({ userId, sessionId });
const me = peer("m");

describe("isOfferer", () => {
  it("is true for exactly one of any two people", () => {
    for (const [a, b] of [["a", "b"], ["b", "a"], ["m", "n"], ["10", "9"], ["x", "xx"]]) {
      expect(isOfferer(a!, b!)).not.toBe(isOfferer(b!, a!));
    }
  });

  it("never makes anyone the offerer to themselves", () => {
    expect(isOfferer("a", "a")).toBe(false);
  });

  it("gives one person in any group the job of offering to everyone after them (no cycles)", () => {
    const ids = ["d", "b", "e", "a", "c"];
    const offersTo = (id: string) => ids.filter((other) => other !== id && isOfferer(id, other));
    expect(offersTo("a")).toHaveLength(4);
    expect(offersTo("e")).toHaveLength(0);
    // Every pair has exactly one direction.
    let pairs = 0;
    for (const id of ids) pairs += offersTo(id).length;
    expect(pairs).toBe((ids.length * (ids.length - 1)) / 2);
  });
});

describe("planMesh", () => {
  it("opens a connection to everyone who is there when I arrive", () => {
    const plan = planMesh({ me, participants: [peer("a"), me, peer("z")], links: new Map() });
    expect(plan.displaced).toBe(false);
    expect(plan.open.map((p) => p.userId)).toEqual(["a", "z"]);
    expect(plan.close).toEqual([]);
  });

  it("does nothing when every connection already exists", () => {
    const links = new Map([["a", { sessionId: "s-a" }], ["z", { sessionId: "s-z" }]]);
    const plan = planMesh({ me, participants: [peer("a"), me, peer("z")], links });
    expect(plan).toEqual({ displaced: false, open: [], close: [] });
  });

  it("opens a connection to someone who joins later", () => {
    const links = new Map([["a", { sessionId: "s-a" }]]);
    const plan = planMesh({ me, participants: [peer("a"), me, peer("q")], links });
    expect(plan.open.map((p) => p.userId)).toEqual(["q"]);
  });

  it("closes the connection to someone who left", () => {
    const links = new Map([["a", { sessionId: "s-a" }], ["z", { sessionId: "s-z" }]]);
    const plan = planMesh({ me, participants: [me, peer("a")], links });
    expect(plan.close).toEqual([{ userId: "z", reason: "left" }]);
    expect(plan.open).toEqual([]);
  });

  it("replaces the connection to someone who rejoined with a new session", () => {
    const links = new Map([["a", { sessionId: "old" }]]);
    const plan = planMesh({ me, participants: [me, peer("a", "new")], links });
    expect(plan.close).toEqual([{ userId: "a", reason: "rejoined" }]);
    expect(plan.open).toEqual([peer("a", "new")]);
  });

  it("says I must leave when another tab took my place", () => {
    const links = new Map([["a", { sessionId: "s-a" }]]);
    const plan = planMesh({ me, participants: [peer("m", "other-tab"), peer("a")], links });
    expect(plan.displaced).toBe(true);
    expect(plan.open).toEqual([]);
    expect(plan.close).toEqual([{ userId: "a", reason: "left" }]);
  });

  it("says I must leave when I am no longer listed at all (my session went stale)", () => {
    const plan = planMesh({ me, participants: [peer("a")], links: new Map() });
    expect(plan.displaced).toBe(true);
  });

  it("never lists me as someone to connect to", () => {
    const plan = planMesh({ me, participants: [me], links: new Map() });
    expect(plan).toEqual({ displaced: false, open: [], close: [] });
  });
});

describe("reconnectDelay", () => {
  it("backs off 1, 2, 4, 8, 15 seconds, then gives up", () => {
    expect(RECONNECT_DELAYS_MS).toEqual([1000, 2000, 4000, 8000, 15000]);
    expect([0, 1, 2, 3, 4].map(reconnectDelay)).toEqual([1000, 2000, 4000, 8000, 15000]);
    expect(reconnectDelay(5)).toBeNull();
  });

  it("refuses nonsense attempts", () => {
    expect(reconnectDelay(-1)).toBeNull();
    expect(reconnectDelay(1.5)).toBeNull();
    expect(reconnectDelay(Number.NaN)).toBeNull();
  });
});

describe("summarizeConnections", () => {
  it("is alone with nobody else", () => {
    expect(summarizeConnections([])).toBe("alone");
  });
  it("is connected only when every connection is", () => {
    expect(summarizeConnections(["connected"])).toBe("connected");
    expect(summarizeConnections(["connected", "connected"])).toBe("connected");
  });
  it("is connecting while any is still setting up or recovering and none has failed", () => {
    expect(summarizeConnections(["connected", "connecting"])).toBe("connecting");
    expect(summarizeConnections(["reconnecting"])).toBe("connecting");
  });
  it("is partial when some failed for good and others did not", () => {
    expect(summarizeConnections(["connected", "failed"])).toBe("partial");
    expect(summarizeConnections(["connecting", "failed"])).toBe("partial");
  });
  it("is failed only when every connection failed (never pretends it works)", () => {
    expect(summarizeConnections(["failed"])).toBe("failed");
    expect(summarizeConnections(["failed", "failed"])).toBe("failed");
  });
});
