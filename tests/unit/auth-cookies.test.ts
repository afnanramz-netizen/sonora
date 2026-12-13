import { describe, expect, it } from "vitest";

import {
  applyCookiePolicy,
  isSupabaseCookie,
  shouldUseSecureCookies,
  type CookieToWrite,
} from "@/lib/auth/cookie-policy";
import { csrfSafe } from "./helpers/csrf";

const session: CookieToWrite = {
  name: "sb-abc-auth-token",
  value: "base64-token",
  options: { maxAge: 34_560_000, sameSite: "strict", httpOnly: false, path: "/x" },
};
const removal: CookieToWrite = {
  name: "sb-abc-auth-token",
  value: "",
  options: { maxAge: 0 },
};

describe("applyCookiePolicy", () => {
  it("makes session cookies HttpOnly, SameSite=Lax, site-wide", () => {
    const [cookie] = applyCookiePolicy([session], { persistent: true, secure: false });
    expect(cookie?.options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", secure: false });
  });

  it("keeps the long lifetime when 'Remember me' is on", () => {
    const [cookie] = applyCookiePolicy([session], { persistent: true, secure: true });
    expect(cookie?.options.maxAge).toBe(34_560_000);
    expect(cookie?.options.secure).toBe(true);
  });

  it("turns them into browser-session cookies when 'Remember me' is off", () => {
    const [cookie] = applyCookiePolicy([{ ...session, options: { ...session.options, expires: new Date() } }], {
      persistent: false,
      secure: true,
    });
    expect(cookie?.options).not.toHaveProperty("maxAge");
    expect(cookie?.options).not.toHaveProperty("expires");
    expect(cookie?.options.httpOnly).toBe(true);
  });

  it("still lets a cookie be deleted when 'Remember me' is off", () => {
    const [cookie] = applyCookiePolicy([removal], { persistent: false, secure: false });
    expect(cookie?.options.maxAge).toBe(0);
  });

  it("does not modify its input", () => {
    const before = JSON.stringify(session);
    applyCookiePolicy([session], { persistent: false, secure: true });
    expect(JSON.stringify(session)).toBe(before);
  });
});

describe("shouldUseSecureCookies", () => {
  it("is on for https addresses", () => {
    expect(shouldUseSecureCookies("https://sonora.example")).toBe(true);
  });
  it("is off for plain-http localhost, even in a production build", () => {
    expect(shouldUseSecureCookies("http://localhost:3000", "production")).toBe(false);
    expect(shouldUseSecureCookies("http://127.0.0.1:3300", "production")).toBe(false);
  });
  it("is on for a non-local http address in production", () => {
    expect(shouldUseSecureCookies("http://sonora.example", "production")).toBe(true);
  });
  it("is off for http in development", () => {
    expect(shouldUseSecureCookies("http://sonora.example", "development")).toBe(false);
  });
});

describe("isSupabaseCookie", () => {
  it("recognises Supabase's own cookies and chunks", () => {
    expect(isSupabaseCookie("sb-abc-auth-token")).toBe(true);
    expect(isSupabaseCookie("sb-abc-auth-token.1")).toBe(true);
    expect(isSupabaseCookie("sb-abc-auth-token-code-verifier")).toBe(true);
    expect(isSupabaseCookie("sonora-session-only")).toBe(false);
    expect(isSupabaseCookie("sonora-theme")).toBe(false);
  });
});

describe("same-origin check for upload endpoints", () => {
  it("accepts a matching Origin and rejects others", () => {
    expect(csrfSafe({ origin: "http://localhost:3000" }, "localhost:3000")).toBe(true);
    expect(csrfSafe({ origin: "https://evil.example" }, "localhost:3000")).toBe(false);
    expect(csrfSafe({ origin: "null" }, "localhost:3000")).toBe(false);
    expect(csrfSafe({ origin: "not a url" }, "localhost:3000")).toBe(false);
  });
  it("without Origin, trusts only the browser's same-origin signal", () => {
    expect(csrfSafe({ "sec-fetch-site": "same-origin" }, "localhost:3000")).toBe(true);
    expect(csrfSafe({ "sec-fetch-site": "cross-site" }, "localhost:3000")).toBe(false);
    expect(csrfSafe({}, "localhost:3000")).toBe(false);
  });
});
