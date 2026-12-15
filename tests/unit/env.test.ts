import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  InvalidEnvError,
  MissingEnvError,
  parsePublicEnv,
  parseServerEnv,
  publicEnvSchema,
  requireEnv,
  serverEnvSchema,
} from "@/config/env.schema";

describe("parsePublicEnv", () => {
  it("accepts an empty environment: the app must start without credentials", () => {
    expect(parsePublicEnv({})).toEqual({});
  });

  it("treats blank values (the .env.example placeholders) as not set", () => {
    const env = parsePublicEnv({
      NEXT_PUBLIC_APP_URL: "",
      NEXT_PUBLIC_SUPABASE_URL: "   ",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
    });
    expect(env.NEXT_PUBLIC_APP_URL).toBeUndefined();
    expect(env.NEXT_PUBLIC_SUPABASE_URL).toBeUndefined();
    expect(env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY).toBeUndefined();
  });

  it("removes trailing slashes from the app URL", () => {
    expect(
      parsePublicEnv({ NEXT_PUBLIC_APP_URL: "https://sonora.example///" })
        .NEXT_PUBLIC_APP_URL,
    ).toBe("https://sonora.example");
  });

  it("accepts a local development URL", () => {
    expect(
      parsePublicEnv({ NEXT_PUBLIC_APP_URL: "http://localhost:3000" })
        .NEXT_PUBLIC_APP_URL,
    ).toBe("http://localhost:3000");
  });

  it("rejects a malformed URL and names the variable, not the value", () => {
    const bad = "not-a-url-hunter2";
    let error: unknown;
    try {
      parsePublicEnv({ NEXT_PUBLIC_APP_URL: bad });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(InvalidEnvError);
    const message = (error as Error).message;
    expect(message).toContain("NEXT_PUBLIC_APP_URL");
    expect(message).not.toContain("hunter2");
  });

  it("rejects non-http URL schemes for the app URL", () => {
    expect(() => parsePublicEnv({ NEXT_PUBLIC_APP_URL: "ftp://x.example" })).toThrow(
      InvalidEnvError,
    );
  });
});

describe("parseServerEnv", () => {
  it("accepts an empty environment", () => {
    expect(parseServerEnv({})).toEqual({});
  });

  it("reads the cookie secret only when it is long enough, and treats blank as not set", () => {
    const secret = "a".repeat(32);
    expect(parseServerEnv({ SONORA_COOKIE_SECRET: secret }).SONORA_COOKIE_SECRET).toBe(secret);
    expect(parseServerEnv({ SONORA_COOKIE_SECRET: "" }).SONORA_COOKIE_SECRET).toBeUndefined();
    expect(() => parseServerEnv({ SONORA_COOKIE_SECRET: "too-short" })).toThrow(InvalidEnvError);
  });

  it("no longer knows the Supabase secret key, LiveKit or music-provider settings (the app uses none of them)", () => {
    const env = parseServerEnv({ SUPABASE_SECRET_KEY: "x", LIVEKIT_API_SECRET: "x", MUSIC_PROVIDER_CLIENT_SECRET: "x" });
    expect(env).toEqual({});
  });

  it("reads the chat upload limit as whole megabytes from 1 to 50, and treats blank as not set", () => {
    expect(parseServerEnv({ CHAT_MAX_UPLOAD_MB: "10" }).CHAT_MAX_UPLOAD_MB).toBe(10);
    expect(parseServerEnv({ CHAT_MAX_UPLOAD_MB: "50" }).CHAT_MAX_UPLOAD_MB).toBe(50);
    expect(parseServerEnv({ CHAT_MAX_UPLOAD_MB: "" }).CHAT_MAX_UPLOAD_MB).toBeUndefined();
    for (const bad of ["0", "51", "-5", "abc", "2.5"]) {
      expect(() => parseServerEnv({ CHAT_MAX_UPLOAD_MB: bad }), bad).toThrow(InvalidEnvError);
    }
  });

  it("ignores variables it does not know, so nothing unexpected is passed on", () => {
    const env = parseServerEnv({ SOMETHING_ELSE: "x", PATH: "/usr/bin" });
    expect(env).toEqual({});
  });
});

describe("requireEnv", () => {
  it("returns the values when all are present", () => {
    expect(requireEnv("Test", { A: "1", B: "2" })).toEqual({ A: "1", B: "2" });
  });

  it("lists every missing variable by name", () => {
    let error: unknown;
    try {
      requireEnv("Example", { EXAMPLE_URL: "wss://x", EXAMPLE_KEY: undefined, EXAMPLE_SECRET: undefined });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(MissingEnvError);
    expect((error as MissingEnvError).missing).toEqual([
      "EXAMPLE_KEY",
      "EXAMPLE_SECRET",
    ]);
    expect((error as Error).message).toContain("Example is not configured");
  });
});

describe(".env.example", () => {
  const lines = readFileSync(join(process.cwd(), ".env.example"), "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "" && !line.trim().startsWith("#"));
  const assignments = lines.map((line) => {
    const index = line.indexOf("=");
    return { name: line.slice(0, index), value: line.slice(index + 1) };
  });
  const names = assignments.map((entry) => entry.name);

  it("contains placeholders only: every value is empty", () => {
    const filled = assignments.filter((entry) => entry.value.trim() !== "");
    expect(filled).toEqual([]);
  });

  it("lists every variable the code reads, and nothing else", () => {
    const known = [
      ...Object.keys(publicEnvSchema.shape),
      ...Object.keys(serverEnvSchema.shape),
    ];
    expect([...names].sort()).toEqual([...known].sort());
  });

  it("never marks a secret as browser-visible", () => {
    const publicNames = names.filter((name) => name.startsWith("NEXT_PUBLIC_"));
    expect(publicNames.sort()).toEqual(Object.keys(publicEnvSchema.shape).sort());
    for (const name of names) {
      if (/(SECRET|API_KEY|CLIENT_ID)/.test(name)) {
        expect(name.startsWith("NEXT_PUBLIC_")).toBe(false);
      }
    }
  });
});
