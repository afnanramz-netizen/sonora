import { describe, expect, it } from "vitest";

import { buildLogLine } from "@/lib/observability/log";
import { describeError, safeFields, scrubPath, scrubText } from "@/lib/observability/redact";

const JWT = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk";

describe("scrubText: free text with the secrets and personal data taken out", () => {
  it("removes sign-in tokens, keys and bearer headers", () => {
    expect(scrubText(`token ${JWT} was rejected`)).toBe("token [jwt] was rejected");
    expect(scrubText("key sb_secret_AbCdEf123456789 leaked")).toBe("key [key] leaked");
    expect(scrubText("key sb_publishable_AbCdEf123456789 shown")).toBe("key [key] shown");
    expect(scrubText("sent Authorization: Bearer abc.def.ghi to the server")).toContain("Bearer [token]");
    expect(scrubText("sent Authorization: Bearer abc.def.ghi to the server")).not.toContain("abc.def.ghi");
  });

  it("removes email addresses, ids and network addresses", () => {
    expect(scrubText("no account for sam.o+test@example.co.uk")).toBe("no account for [email]");
    expect(scrubText("room 11111111-1111-4111-8111-111111111111 not found")).toBe("room <id> not found");
    expect(scrubText("from 203.0.113.7 and 2001:db8:85a3:0:0:8a2e:370:7334")).toBe("from [ip] and [ip]");
  });

  it("keeps an address's origin and path but never its query or fragment", () => {
    expect(scrubText("GET https://api.example.co/rest/v1/profiles?select=email&email=eq.sam%40x.co#top failed")).toBe("GET https://api.example.co/rest/v1/profiles failed");
  });

  it("removes the values a database error quotes", () => {
    expect(scrubText('duplicate key value violates unique constraint "profiles_username_key" Key (username)=(samuel) already exists.')).toBe(
      'duplicate key value violates unique constraint "profiles_username_key" Key (username)=(…) already exists.',
    );
    expect(scrubText('invalid input syntax for type uuid: "hello there friend"')).toBe('invalid input syntax for type uuid: "…"');
  });

  it("removes long opaque strings (hashes, tokens) and cuts the length", () => {
    expect(scrubText(`digest ${"a1b2c3d4".repeat(6)} seen`)).toBe("digest [opaque] seen");
    const cut = scrubText("word ".repeat(100), 50);
    expect(cut.length).toBeLessThanOrEqual(50);
    expect(cut.endsWith("…")).toBe(true);
  });

  it("leaves a plain technical message alone", () => {
    expect(scrubText("Could not find the function public.get_chat_summary in the schema cache")).toBe("Could not find the function public.get_chat_summary in the schema cache");
  });
});

describe("safeFields: what may sit beside a log line", () => {
  it("keeps numbers, booleans and short identifier-like words", () => {
    expect(safeFields({ count: 3, ok: true, phase: "joining", op: "your_rooms_could_not_be_loaded", code: "PGRST202", page: "/rooms/<id>" })).toEqual({
      count: 3,
      ok: true,
      phase: "joining",
      op: "your_rooms_could_not_be_loaded",
      code: "PGRST202",
      page: "/rooms/<id>",
    });
  });

  it("replaces anything that reads like a sentence a person wrote", () => {
    expect(safeFields({ note: "hey are you free tonight?", hint: "word ".repeat(40), short: "are you free", spaced: "free  text" })).toEqual({ note: "[text]", hint: "[text]", short: "[text]", spaced: "[text]" });
  });

  it("keeps an error's message as text, but scrubbed (the one field that may be a sentence)", () => {
    expect(safeFields({ error_message: `could not reach https://x.co/a?token=1 for sam@example.com in room 72811d55-9721-42c6-94a8-1227ad552ab8 with ${JWT}` })).toEqual({
      error_message: "could not reach https://x.co/a for [email] in room <id> with [jwt]",
    });
    // Any other field with a sentence is still replaced.
    expect(safeFields({ error_note: "could not reach it" })).toEqual({ error_note: "[text]" });
  });

  it("replaces a long identifier-like value (it is no short code)", () => {
    expect(safeFields({ trail: "segment.".repeat(15), fine: "segment.".repeat(5) })).toEqual({ trail: "[text]", fine: "segment.".repeat(5) });
  });

  it("recognises short tokens too, not only long ones", () => {
    expect(safeFields({ a: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.abcdef", b: "Bearer abc123", c: "sb_secret_AbCdEf123456789", d: "sam@x.co" })).toEqual({ a: "[redacted]", b: "[redacted]", c: "[redacted]", d: "[redacted]" });
  });

  it("replaces a secret-looking value whatever its name", () => {
    expect(safeFields({ thing: JWT, other: "sb_secret_AbCdEf123456789", who: "sam@example.com", blob: "a1b2c3d4".repeat(6) })).toEqual({
      thing: "[redacted]",
      other: "[redacted]",
      who: "[redacted]",
      blob: "[redacted]",
    });
  });

  it("replaces the value of any field whose NAME says secret or content, even a harmless-looking one", () => {
    const fields = safeFields({
      password: "x",
      accessToken: "x",
      refresh_token: "x",
      apiKey: "x",
      authorization: "x",
      cookie: "x",
      sessionId: "x",
      email: "x",
      message: "x",
      body: "x",
      text: "x",
      content: "x",
      query: "x",
      username: "x",
      url: "x",
      fileName: "x",
      ip: "x",
      secret: "x",
      credential: "x",
    });
    expect(Object.keys(fields)).toHaveLength(19);
    for (const value of Object.values(fields)) expect(value).toBe("[redacted]");
  });

  it("does not mistake normal words for secrets (code, count, key-free names)", () => {
    expect(safeFields({ code: "42501", status: 500, where: "voice.connect", keyboard: "open", monkey: "no" })).toEqual({ code: "42501", status: 500, where: "voice.connect", keyboard: "open", monkey: "no" });
  });

  it("drops objects, arrays, nulls, odd names and non-finite numbers, and caps the count", () => {
    expect(safeFields({ nested: { a: 1 }, list: [1, 2], nothing: null, undef: undefined, "bad name": 1, "1st": 2, inf: Infinity, nan: Number.NaN })).toEqual({});
    const many = Object.fromEntries(Array.from({ length: 60 }, (_, index) => [`field${index}`, index]));
    expect(Object.keys(safeFields(many))).toHaveLength(30);
    expect(safeFields(undefined)).toEqual({});
  });

  it("turns a bare id into <id>", () => {
    expect(safeFields({ room: "11111111-1111-4111-8111-111111111111" })).toEqual({ room: "<id>" });
  });
});

describe("describeError: the parts of an error that are safe to keep", () => {
  it("keeps the kind, the codes and a scrubbed message", () => {
    const error = Object.assign(new TypeError("could not reach https://x.co/a?token=abc for sam@example.com"), { code: "ECONNRESET", status: 502, digest: "1234567890" });
    expect(describeError(error)).toEqual({ name: "TypeError", code: "ECONNRESET", status: 502, digest: "1234567890", message: "could not reach https://x.co/a for [email]" });
  });

  it("drops a code or name that is not a short plain token", () => {
    expect(describeError({ code: "a code with spaces and sam@example.com", name: "Err" })).toEqual({ name: "Err" });
    expect(describeError({ code: "x".repeat(60) })).toEqual({ name: "Error" });
  });

  it("handles database error objects that are not Error instances", () => {
    expect(describeError({ code: "23505", message: "Key (email)=(sam@x.co) already exists" })).toEqual({ name: "Error", code: "23505", message: "Key (email)=(…) already exists" });
  });

  it("handles strings, numbers, null and odd shapes without throwing", () => {
    expect(describeError("boom at sam@example.com")).toEqual({ name: "NonError", message: "boom at [email]" });
    expect(describeError(42)).toEqual({ name: "NonError" });
    expect(describeError(null)).toEqual({ name: "NonError" });
    expect(describeError(undefined)).toEqual({ name: "NonError" });
    expect(describeError({ name: "a very odd name with spaces", code: { x: 1 }, status: "500", digest: JWT })).toEqual({ name: "Error" });
  });
});

describe("scrubPath", () => {
  it("keeps the shape of a page address and drops ids, names and queries", () => {
    expect(scrubPath("/rooms/72811d55-9721-42c6-94a8-1227ad552ab8?invite=abc#x")).toBe("/rooms/<id>");
    expect(scrubPath("/u/samuel.o")).toBe("/u/<name>");
    expect(scrubPath("/feed")).toBe("/feed");
    expect(scrubPath("/")).toBe("/");
    expect(scrubPath("/a/b/c/d/e/f/g/h")).toBe("/a/b/c/d/e/f");
    expect(scrubPath("/Some Person's Page")).toBe("/<x>");
  });
});

describe("buildLogLine: one structured line", () => {
  const now = () => new Date("2026-12-15T12:00:00.000Z");

  it("is valid JSON with time, level and event, plus only the safe fields", () => {
    const line = JSON.parse(buildLogLine("warn", "auth_email_failed", { op: "password_reset", code: "over_email_send_rate_limit", email: "sam@example.com", note: "hello there" }, now)) as Record<string, unknown>;
    expect(line).toEqual({ ts: "2026-12-15T12:00:00.000Z", level: "warn", event: "auth_email_failed", op: "password_reset", code: "over_email_send_rate_limit", email: "[redacted]", note: "[text]" });
  });

  it("describes an error field instead of printing the object", () => {
    const line = JSON.parse(buildLogLine("error", "x", { error: Object.assign(new Error(`bad token ${JWT}`), { code: "42501" }) }, now)) as Record<string, unknown>;
    expect(line).toMatchObject({ error_name: "Error", error_code: "42501", error_message: "bad token [jwt]" });
    expect(JSON.stringify(line)).not.toContain("eyJ");
  });

  it("refuses an event name that is not a plain lowercase word", () => {
    expect(JSON.parse(buildLogLine("info", "Something Happened: sam@x.co", {}, now))).toMatchObject({ event: "invalid_event" });
  });

  it("never lets a field overwrite the time, level or event", () => {
    const line = JSON.parse(buildLogLine("info", "real_event", { ts: "yesterday", level: "debug", event: "fake" }, now)) as Record<string, unknown>;
    expect(line).toMatchObject({ ts: "2026-12-15T12:00:00.000Z", level: "info", event: "real_event" });
  });
});
