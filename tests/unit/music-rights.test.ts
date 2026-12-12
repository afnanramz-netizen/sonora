import { describe, expect, it } from "vitest";

import { evaluatePlaybackRights, type RightsContext } from "@/lib/music/rights";
import type {
  LicensingTerms,
  PlaybackDenialReason,
  TrackAvailability,
} from "@/lib/music/types";

const NOW = 1_800_000_000_000;

const grantedTerms: LicensingTerms = {
  interactiveStreaming: "granted",
  groupListening: "granted",
  commercialUse: "granted",
  territories: { mode: "worldwide" },
};

function availability(
  terms: Partial<LicensingTerms> = {},
  requiresListenerAccount = false,
): TrackAvailability {
  return {
    ref: { providerId: "test-provider", providerTrackId: "t1" },
    terms: { ...grantedTerms, ...terms },
    requiresListenerAccount,
  };
}

function context(overrides: Partial<RightsContext> = {}): RightsContext {
  return {
    listener: { listenerId: "u1", territory: "GB", hasProviderAccess: true },
    isGroupSession: true,
    isCommercialService: true,
    nowMs: NOW,
    ...overrides,
  };
}

function reasonsFor(a: TrackAvailability, c: RightsContext): PlaybackDenialReason[] {
  const decision = evaluatePlaybackRights(a, c);
  return decision.allowed ? [] : [...decision.reasons];
}

describe("evaluatePlaybackRights", () => {
  it("allows playback only when every applicable right is granted", () => {
    expect(evaluatePlaybackRights(availability(), context())).toEqual({ allowed: true });
  });

  it("says no when nothing is known (default deny)", () => {
    const unknown = availability({
      interactiveStreaming: "unknown",
      groupListening: "unknown",
      commercialUse: "unknown",
      territories: { mode: "unknown" },
    });
    const decision = evaluatePlaybackRights(unknown, context());
    expect(decision.allowed).toBe(false);
    expect(reasonsFor(unknown, context())).toEqual(["rights_unknown"]);
  });

  // Each right alone, so one unknown value cannot hide behind another.
  it.each([
    ["interactive streaming", { interactiveStreaming: "unknown" }],
    ["group listening", { groupListening: "unknown" }],
    ["commercial use", { commercialUse: "unknown" }],
    ["territories", { territories: { mode: "unknown" } }],
  ] as const)("says no when only %s is unknown", (_name, terms) => {
    expect(reasonsFor(availability(terms), context())).toEqual(["rights_unknown"]);
  });

  it("ignores an unknown group right when there is no group, and an unknown commercial right when not commercial", () => {
    const unknownGroup = availability({ groupListening: "unknown" });
    expect(evaluatePlaybackRights(unknownGroup, context({ isGroupSession: false }))).toEqual({
      allowed: true,
    });
    const unknownCommercial = availability({ commercialUse: "unknown" });
    expect(
      evaluatePlaybackRights(unknownCommercial, context({ isCommercialService: false })),
    ).toEqual({ allowed: true });
  });

  it("blocks when interactive streaming is denied", () => {
    expect(
      reasonsFor(availability({ interactiveStreaming: "denied" }), context()),
    ).toEqual(["interactive_streaming_not_granted"]);
  });

  it("requires group-listening rights only for group sessions", () => {
    const noGroup = availability({ groupListening: "denied" });
    expect(reasonsFor(noGroup, context({ isGroupSession: true }))).toEqual([
      "group_listening_not_granted",
    ]);
    expect(evaluatePlaybackRights(noGroup, context({ isGroupSession: false }))).toEqual({
      allowed: true,
    });
  });

  it("requires commercial rights only for a commercial service", () => {
    const noCommercial = availability({ commercialUse: "denied" });
    expect(reasonsFor(noCommercial, context({ isCommercialService: true }))).toEqual([
      "commercial_use_not_granted",
    ]);
    expect(
      evaluatePlaybackRights(noCommercial, context({ isCommercialService: false })),
    ).toEqual({ allowed: true });
  });

  it("collects every reason, not just the first", () => {
    const reasons = reasonsFor(
      availability({ interactiveStreaming: "denied", groupListening: "denied" }),
      context(),
    );
    expect(reasons).toEqual([
      "interactive_streaming_not_granted",
      "group_listening_not_granted",
    ]);
  });

  describe("territories", () => {
    it("allow-list: permits listed countries, case-insensitively", () => {
      const a = availability({ territories: { mode: "allow", territories: ["gb", "FR"] } });
      expect(evaluatePlaybackRights(a, context())).toEqual({ allowed: true });
      expect(reasonsFor(a, context({ listener: { listenerId: "u", territory: "US", hasProviderAccess: true } }))).toEqual([
        "territory_not_allowed",
      ]);
    });

    it("deny-list: blocks listed countries", () => {
      const a = availability({ territories: { mode: "deny", territories: ["GB"] } });
      expect(reasonsFor(a, context())).toEqual(["territory_not_allowed"]);
      expect(
        evaluatePlaybackRights(a, context({ listener: { listenerId: "u", territory: "FR", hasProviderAccess: true } })),
      ).toEqual({ allowed: true });
    });

    it("blocks when the listener's country cannot be determined", () => {
      const noCountry = context({ listener: { listenerId: "u", territory: null, hasProviderAccess: true } });
      for (const mode of ["allow", "deny"] as const) {
        const a = availability({ territories: { mode, territories: ["FR"] } });
        expect(reasonsFor(a, noCountry)).toEqual(["territory_unknown"]);
      }
    });

    it("worldwide does not need a country", () => {
      const noCountry = context({ listener: { listenerId: "u", territory: null, hasProviderAccess: true } });
      expect(evaluatePlaybackRights(availability(), noCountry)).toEqual({ allowed: true });
    });
  });

  describe("licence window", () => {
    it("blocks before the licence starts", () => {
      expect(reasonsFor(availability({ validFrom: NOW + 1 }), context())).toEqual([
        "license_not_yet_valid",
      ]);
    });

    it("blocks after the licence ends", () => {
      expect(reasonsFor(availability({ validUntil: NOW - 1 }), context())).toEqual([
        "license_expired",
      ]);
    });

    it("allows inside the window, including its edges", () => {
      expect(
        evaluatePlaybackRights(availability({ validFrom: NOW, validUntil: NOW }), context()),
      ).toEqual({ allowed: true });
    });
  });

  describe("listener entitlement", () => {
    it("blocks a listener without the provider account the provider requires", () => {
      const needsAccount = availability({}, true);
      const noAccess = context({ listener: { listenerId: "u", territory: "GB", hasProviderAccess: false } });
      expect(reasonsFor(needsAccount, noAccess)).toEqual(["listener_not_entitled"]);
    });

    it("does not treat the listener's account as a substitute for SONORA's group rights", () => {
      // A listener having their own subscription does not give SONORA the right
      // to play the track to a group.
      const a = availability({ groupListening: "denied" }, true);
      expect(reasonsFor(a, context())).toEqual(["group_listening_not_granted"]);
    });
  });
});
