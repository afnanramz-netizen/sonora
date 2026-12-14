import { describe, expect, it } from "vitest";

import { parseServerEnv } from "@/config/env.schema";
import { describeVoiceError } from "@/lib/voice/errors";
import {
  DEFAULT_STUN_URLS,
  buildIceServers,
  parseIceUrlList,
  readVoiceIceConfig,
  turnRestCredentials,
} from "@/lib/voice/ice-config";
import { classifyMicError, describeMicProblem, type MicProblem } from "@/lib/voice/mic-errors";

describe("classifyMicError", () => {
  it.each([
    ["NotAllowedError", "denied"],
    ["PermissionDeniedError", "denied"],
    ["SecurityError", "denied"],
    ["NotFoundError", "unavailable"],
    ["DevicesNotFoundError", "unavailable"],
    ["OverconstrainedError", "unavailable"],
    ["NotReadableError", "busy"],
    ["TrackStartError", "busy"],
    ["AbortError", "busy"],
    ["TypeError", "unsupported"],
    ["SomethingNew", "error"],
  ])("treats %s as %s", (name, expected) => {
    expect(classifyMicError({ name })).toBe(expected);
  });

  it("copes with things that are not errors", () => {
    expect(classifyMicError(null)).toBe("error");
    expect(classifyMicError("boom")).toBe("error");
    expect(classifyMicError(undefined)).toBe("error");
  });

  it("has a plain title and a next step for every problem, never a raw error name", () => {
    const problems: MicProblem[] = ["denied", "unavailable", "busy", "insecure", "unsupported", "error"];
    for (const problem of problems) {
      const message = describeMicProblem(problem);
      expect(message.title.length).toBeGreaterThan(8);
      expect(message.hint.length).toBeGreaterThan(15);
      expect(message.title + message.hint).not.toMatch(/Error\b/);
    }
    // the ones where a microphone is the problem still offer to join and listen
    expect(describeMicProblem("denied").hint).toContain("join to listen");
    expect(describeMicProblem("unavailable").hint).toContain("join to listen");
    expect(describeMicProblem("busy").hint).toContain("join to listen");
  });
});

describe("describeVoiceError", () => {
  it.each([
    ["voice_full", "full", false],
    ["room_closed", "closed", false],
    ["not_allowed", "not_member", false],
    ["not_signed_in", "not_signed_in", false],
    ["too_many_signals", "rate_limited", false],
    ["peer_not_in_voice", "peer_gone", true],
    ["not_in_voice", "peer_gone", true],
    ["Failed to fetch", "network", false],
    ["something unexpected", "other", false],
  ])("reads %s as %s", (message, kind, benign) => {
    const failure = describeVoiceError({ message });
    expect(failure.kind).toBe(kind);
    expect(failure.benign).toBe(benign);
    expect(failure.message.length).toBeGreaterThan(10);
  });

  it("tells a server without migration 9 apart, so only the voice panel says so", () => {
    expect(describeVoiceError({ code: "PGRST202", message: "Could not find the function public.join_voice(...) in the schema cache" }).kind).toBe("not_set_up");
    expect(describeVoiceError({ message: "Could not find the function public.join_voice" }).kind).toBe("not_set_up");
  });

  it("copes with things that are not errors, and never leaks the raw message for unknown ones", () => {
    expect(describeVoiceError(null).kind).toBe("other");
    expect(describeVoiceError("text").kind).toBe("other");
    expect(describeVoiceError({ message: "secret detail 12345" }).message).not.toContain("12345");
  });
});

describe("ICE servers", () => {
  const USER = "11111111-1111-4111-8111-111111111111";

  it("keeps only well-formed STUN and TURN addresses", () => {
    expect(parseIceUrlList("stun:a.example.com:3478, stun:b.example.com ,https://evil.example,stun:", "stun")).toEqual(["stun:a.example.com:3478", "stun:b.example.com"]);
    expect(parseIceUrlList("turn:t.example.com:3478?transport=udp,turns:t.example.com:5349?transport=tcp,turn:x?transport=ws,stun:nope", "turn")).toEqual([
      "turn:t.example.com:3478?transport=udp",
      "turns:t.example.com:5349?transport=tcp",
    ]);
    expect(parseIceUrlList(undefined, "stun")).toEqual([]);
    expect(parseIceUrlList("javascript:alert(1)", "stun")).toEqual([]);
  });

  it("uses public STUN and no relay when nothing is configured", () => {
    const config = readVoiceIceConfig({});
    expect(config.stunUrls).toEqual(DEFAULT_STUN_URLS);
    const result = buildIceServers(config, USER, 1_700_000_000_000);
    expect(result.relayAvailable).toBe(false);
    expect(result.expiresAt).toBeNull();
    expect(result.iceServers).toEqual([{ urls: [...DEFAULT_STUN_URLS] }]);
  });

  it("uses configured STUN servers instead of the defaults", () => {
    const config = readVoiceIceConfig({ VOICE_STUN_URLS: "stun:stun.example.com:3478" });
    expect(config.stunUrls).toEqual(["stun:stun.example.com:3478"]);
  });

  it("falls back to the defaults when the configured STUN list is all invalid", () => {
    expect(readVoiceIceConfig({ VOICE_STUN_URLS: "nonsense" }).stunUrls).toEqual(DEFAULT_STUN_URLS);
  });

  it("makes coturn's time-limited credentials (checked against OpenSSL)", () => {
    // 1700000000 s + 3600 s ttl = 1700003600. Expected value computed with:
    //   printf '%s' '1700003600:<user>' | openssl dgst -sha1 -hmac 'example-shared-secret' -binary | base64
    const issued = turnRestCredentials("example-shared-secret", USER, 1_700_000_000_000, 3600);
    expect(issued.username).toBe(`1700003600:${USER}`);
    expect(issued.credential).toBe("cYxF82jPiNbrY/vtgrpmhd3vD+g=");
    expect(issued.expiresAt).toBe(1_700_003_600_000);
  });

  it("adds a relay with a shared secret, with an expiry, and prefers it over fixed credentials", () => {
    const config = readVoiceIceConfig({
      VOICE_TURN_URLS: "turn:t.example.com:3478?transport=udp",
      VOICE_TURN_SECRET: "example-shared-secret",
      VOICE_TURN_USERNAME: "fixed",
      VOICE_TURN_CREDENTIAL: "fixed-pass",
    });
    const result = buildIceServers(config, USER, 1_700_000_000_000);
    expect(result.relayAvailable).toBe(true);
    expect(result.expiresAt).toBe(1_700_003_600_000);
    expect(result.iceServers[1]).toEqual({
      urls: ["turn:t.example.com:3478?transport=udp"],
      username: `1700003600:${USER}`,
      credential: "cYxF82jPiNbrY/vtgrpmhd3vD+g=",
    });
  });

  it("adds a relay with fixed credentials (no expiry)", () => {
    const config = readVoiceIceConfig({ VOICE_TURN_URLS: "turns:t.example.com:5349?transport=tcp", VOICE_TURN_USERNAME: "u", VOICE_TURN_CREDENTIAL: "p" });
    const result = buildIceServers(config, USER, 0);
    expect(result.relayAvailable).toBe(true);
    expect(result.expiresAt).toBeNull();
    expect(result.iceServers[1]).toEqual({ urls: ["turns:t.example.com:5349?transport=tcp"], username: "u", credential: "p" });
  });

  it("does not pretend to have a relay when TURN addresses have no credentials, or credentials have no addresses", () => {
    expect(buildIceServers(readVoiceIceConfig({ VOICE_TURN_URLS: "turn:t.example.com:3478" }), USER, 0).relayAvailable).toBe(false);
    expect(buildIceServers(readVoiceIceConfig({ VOICE_TURN_USERNAME: "u", VOICE_TURN_CREDENTIAL: "p" }), USER, 0).relayAvailable).toBe(false);
    expect(buildIceServers(readVoiceIceConfig({ VOICE_TURN_URLS: "turn:t.example.com:3478", VOICE_TURN_USERNAME: "u" }), USER, 0).relayAvailable).toBe(false);
  });

  it("keeps the credential lifetime between 5 minutes and 24 hours", () => {
    expect(readVoiceIceConfig({ VOICE_TURN_TTL_SECONDS: 10 }).ttlSeconds).toBe(300);
    expect(readVoiceIceConfig({ VOICE_TURN_TTL_SECONDS: 999_999 }).ttlSeconds).toBe(86_400);
    expect(readVoiceIceConfig({}).ttlSeconds).toBe(3_600);
  });

  it("never puts the secret in what the browser receives", () => {
    const config = readVoiceIceConfig({ VOICE_TURN_URLS: "turn:t.example.com:3478", VOICE_TURN_SECRET: "example-shared-secret" });
    expect(JSON.stringify(buildIceServers(config, USER, 1_700_000_000_000))).not.toContain("example-shared-secret");
  });
});

describe("voice settings in the server environment", () => {
  it("are all optional (the app must start without them)", () => {
    expect(() => parseServerEnv({})).not.toThrow();
  });

  it("accepts the voice variables and treats blanks as not set", () => {
    const env = parseServerEnv({ VOICE_STUN_URLS: "stun:a.example.com", VOICE_TURN_TTL_SECONDS: "1800", VOICE_TURN_SECRET: "" });
    expect(env.VOICE_STUN_URLS).toBe("stun:a.example.com");
    expect(env.VOICE_TURN_TTL_SECONDS).toBe(1800);
    expect(env.VOICE_TURN_SECRET).toBeUndefined();
    expect(parseServerEnv({ VOICE_TURN_TTL_SECONDS: "" }).VOICE_TURN_TTL_SECONDS).toBeUndefined();
  });

  it("rejects a lifetime that is not a sensible number, naming the variable and not the value", () => {
    expect(() => parseServerEnv({ VOICE_TURN_TTL_SECONDS: "5" })).toThrow(/VOICE_TURN_TTL_SECONDS/);
    expect(() => parseServerEnv({ VOICE_TURN_TTL_SECONDS: "abc" })).toThrow(/VOICE_TURN_TTL_SECONDS/);
  });
});
