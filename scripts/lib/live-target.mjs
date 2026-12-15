/**
 * The safety guard for the live browser tests (Phase 12C). Plain JavaScript so the runner script, the
 * Playwright config and the unit tests can all use it.
 *
 * The live tests CREATE ACCOUNTS and write data. They must only ever run against the separate TEST
 * Supabase project, never against production. This file decides, from environment variables only,
 * whether a target is acceptable, and says why not in plain words. It never prints a key.
 *
 * Settings (put them in .env.e2e.local, which Git ignores; see docs/TEST_PROJECT.md):
 *   E2E_SUPABASE_URL              the TEST project's address, https://<ref>.supabase.co
 *   E2E_SUPABASE_PUBLISHABLE_KEY  its publishable key (sb_publishable_...). Never a secret key.
 *   E2E_CONFIRM_TEST_PROJECT      the word "yes": you are saying this is the test project
 */

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

export const REQUIRED = ["E2E_SUPABASE_URL", "E2E_SUPABASE_PUBLISHABLE_KEY", "E2E_CONFIRM_TEST_PROJECT"];

/** Settings the build and the server must NOT inherit from .env.local while tests run (they would use real quotas or real keys). */
export const BLANKED = [
  "SPOTIFY_CLIENT_ID",
  "SPOTIFY_REDIRECT_URI",
  "YOUTUBE_API_KEY",
  "YOUTUBE_REGION_CODE",
  "GIPHY_API_KEY",
  "SONORA_COOKIE_SECRET",
  "VOICE_STUN_URLS",
  "VOICE_TURN_URLS",
  "VOICE_TURN_USERNAME",
  "VOICE_TURN_CREDENTIAL",
  "VOICE_TURN_SECRET",
  "VOICE_TURN_TTL_SECONDS",
  "SONORA_ALLOW_INDEXING",
  "SUPABASE_SECRET_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
];

const clean = (value) => (value ?? "").trim();
const withoutSlash = (value) => value.replace(/\/+$/, "");

/** KEY=value lines; blank lines and # comments ignored; surrounding quotes removed. Never throws. */
export function parseEnvFile(text) {
  const out = {};
  for (const line of String(text).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const index = trimmed.indexOf("=");
    if (index < 1) continue;
    const key = trimmed.slice(0, index).trim();
    let value = trimmed.slice(index + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    out[key] = value;
  }
  return out;
}

/** The project reference in a Supabase address, lower case, or null. */
export function projectRef(url) {
  try {
    const parsed = new URL(clean(url));
    const match = /^([a-z0-9]+)\.supabase\.co$/i.exec(parsed.hostname);
    return match ? match[1].toLowerCase() : null;
  } catch {
    return null;
  }
}

/** True when a Supabase key is, or decodes as, a service-role (secret) key. Same rule as config/environment-check.ts (a test keeps them equal). */
export function looksLikeSecretKey(value) {
  if (value.startsWith("sb_secret_")) return true;
  const parts = value.split(".");
  if (parts.length !== 3) return false;
  try {
    const json = Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
    return JSON.parse(json).role === "service_role";
  } catch {
    return false;
  }
}

/**
 * @param {Record<string, string | undefined>} env
 * @param {{ supabaseUrl: string, appUrl?: string }} production  the production addresses (config/environments.json)
 * @returns {{ ok: true, target: { supabaseUrl: string, publishableKey: string, ref: string } } | { ok: false, problems: string[] }}
 */
export function resolveLiveTarget(env, production) {
  const problems = [];
  for (const name of REQUIRED) {
    if (!clean(env[name])) problems.push(`${name} is not set. Put it in .env.e2e.local (see docs/TEST_PROJECT.md).`);
  }
  if (problems.length > 0) return { ok: false, problems };

  const url = withoutSlash(clean(env.E2E_SUPABASE_URL));
  const key = clean(env.E2E_SUPABASE_PUBLISHABLE_KEY);
  const ref = projectRef(url);
  const productionRef = projectRef(production.supabaseUrl);

  if (clean(env.E2E_CONFIRM_TEST_PROJECT).toLowerCase() !== "yes") {
    problems.push('E2E_CONFIRM_TEST_PROJECT must be exactly "yes": it is your statement that this is the TEST project and it is fine to create accounts in it.');
  }
  if (!url.startsWith("https://") || !ref) {
    problems.push("E2E_SUPABASE_URL must be a Supabase project address like https://<ref>.supabase.co (no path).");
  } else if (new URL(url).pathname !== "/" && new URL(url).pathname !== "") {
    problems.push("E2E_SUPABASE_URL must be the bare project address, without a path.");
  }
  if (ref && productionRef && ref === productionRef) {
    problems.push("E2E_SUPABASE_URL is the PRODUCTION project. The live tests create accounts and write data: they refuse to run against production. Use the separate test project.");
  }
  if (looksLikeSecretKey(key)) {
    problems.push("E2E_SUPABASE_PUBLISHABLE_KEY holds a SECRET (service-role) key. Use the publishable key (it starts with sb_publishable_) and rotate the secret one.");
  } else if (!key.startsWith("sb_publishable_") && key.split(".").length !== 3) {
    problems.push("E2E_SUPABASE_PUBLISHABLE_KEY does not look like a publishable key (it starts with sb_publishable_).");
  }
  // These would make a browser test act on the real site, whatever the other settings say.
  if (clean(env.VERCEL_ENV) === "production") problems.push("VERCEL_ENV is production: the live tests never run in a production build environment.");
  for (const name of Object.keys(env)) {
    if (/^E2E_.*(SECRET|SERVICE)/i.test(name) && clean(env[name])) problems.push(`${name} is set. The live tests use only the publishable key; remove it.`);
  }

  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, target: { supabaseUrl: url, publishableKey: key, ref } };
}

/** The environment the build and the server get: the test project, the local test address, and every provider key blanked. */
export function liveEnvironment(target, port, baseEnv = {}) {
  const env = { ...baseEnv };
  for (const name of BLANKED) env[name] = "";
  env.NEXT_PUBLIC_SUPABASE_URL = target.supabaseUrl;
  env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = target.publishableKey;
  env.NEXT_PUBLIC_APP_URL = `http://127.0.0.1:${port}`;
  env.NEXT_TELEMETRY_DISABLED = "1";
  delete env.VERCEL_ENV;
  return env;
}

/**
 * Text files under a folder that mention the host, skipping the build cache (it can hold old builds). Stops after three.
 * The runner uses it to make sure a finished TEST build holds no trace of the production project.
 */
export function findHost(dir, host, found = []) {
  if (!existsSync(dir)) return found;
  for (const name of readdirSync(dir)) {
    if (name === "cache") continue;
    const full = join(dir, name);
    const stat = statSync(full);
    if (stat.isDirectory()) findHost(full, host, found);
    else if (/\.(js|mjs|json|html|rsc|txt|css)$/.test(name) && stat.size < 20_000_000 && readFileSync(full, "utf8").includes(host)) found.push(full);
    if (found.length >= 3) return found;
  }
  return found;
}

/** The files of a finished build (under <root>/.next) that name the production project. Empty means clean. */
export function scanBuildForHost(root, productionRef) {
  const host = `${productionRef}.supabase.co`;
  return [...findHost(join(root, ".next/server"), host), ...findHost(join(root, ".next/static"), host)];
}
