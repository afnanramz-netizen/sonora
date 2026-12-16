/**
 * The environment check (Phase 12A): a build that refuses wrong settings, and says why in plain words.
 *
 * It runs when `next build` starts (next.config.ts) and when `next dev` starts. Which rules apply depends on
 * where the build runs:
 *
 *   production   Vercel's production build (VERCEL_ENV=production). Missing or wrong settings STOP the build.
 *   preview      a Vercel preview build. It must NEVER use the production database; indexing is never allowed.
 *   development  `vercel dev`, and `next dev` anywhere. Only a warning if it points at the production database.
 *   local        a build on a laptop or in CI (no VERCEL_ENV). Only the rules that are always wrong apply.
 *
 * The check prints names of settings and what is wrong, never a value. It reads the production addresses
 * (both public: they are in every browser) from config/environments.json.
 */
export type EnvironmentMode = "production" | "preview" | "development" | "local";

export interface ProductionAddresses {
  readonly appUrl: string;
  readonly supabaseUrl: string;
}

export interface EnvironmentReport {
  readonly mode: EnvironmentMode;
  /** Wrong: the build must stop (in production and preview) or the person must fix it. */
  readonly problems: string[];
  /** Worth knowing, does not stop anything. */
  readonly warnings: string[];
}

type Env = Readonly<Record<string, string | undefined>>;

const BROWSER_SECRET_NAME = /^NEXT_PUBLIC_.*(SECRET|SERVICE_ROLE|PRIVATE|PASSWORD|TOKEN)/i;
const SECRET_KEY_NAMES = ["SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SERVICE_ROLE_KEY"] as const;

const blank = (value: string | undefined) => value === undefined || value.trim() === "";
const clean = (value: string | undefined) => (value ?? "").trim();
const withoutSlash = (value: string) => value.replace(/\/+$/, "");

export function environmentMode(env: Env): EnvironmentMode {
  const vercel = clean(env.VERCEL_ENV);
  if (vercel === "production" || vercel === "preview" || vercel === "development") return vercel;
  return "local";
}

/** True when a Supabase key is, or decodes as, a service-role (secret) key. Never throws. */
export function looksLikeSecretKey(value: string): boolean {
  if (value.startsWith("sb_secret_")) return true;
  const parts = value.split(".");
  if (parts.length !== 3) return false;
  try {
    const json = Buffer.from(parts[1]!.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
    const payload = JSON.parse(json) as { role?: unknown };
    return payload.role === "service_role";
  } catch {
    return false;
  }
}

export function checkEnvironment(env: Env, production: ProductionAddresses, mode: EnvironmentMode = environmentMode(env)): EnvironmentReport {
  const problems: string[] = [];
  const warnings: string[] = [];
  const appUrl = clean(env.NEXT_PUBLIC_APP_URL);
  const supabaseUrl = clean(env.NEXT_PUBLIC_SUPABASE_URL);
  const publishableKey = clean(env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
  const prodSupabase = withoutSlash(production.supabaseUrl);

  // ---- Wrong everywhere: a secret that would be sent to every browser.
  for (const name of Object.keys(env)) {
    // Vercel's own NEXT_PUBLIC_VERCEL_* system values (commit id, address) are public by design.
    if (name.startsWith("NEXT_PUBLIC_VERCEL_")) continue;
    if (BROWSER_SECRET_NAME.test(name) && !blank(env[name])) {
      problems.push(`${name} starts with NEXT_PUBLIC_, so its value would be sent to every visitor's browser, but its name says it is a secret. Rename it (without NEXT_PUBLIC_) and keep it on the server.`);
    }
  }
  if (publishableKey && looksLikeSecretKey(publishableKey)) {
    problems.push("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY holds a SECRET (service-role) key, which would be sent to every browser. Use the publishable key (it starts with sb_publishable_) and rotate the secret key in Supabase.");
  }
  for (const name of SECRET_KEY_NAMES) {
    if (!blank(env[name])) {
      const message = `${name} is set. SONORA never uses a Supabase secret key (everything runs as the signed-in person), so it should not exist on a host. Remove it.`;
      (mode === "production" ? problems : warnings).push(message);
    }
  }

  // ---- Per environment.
  if (mode === "production") {
    for (const [name, value] of [
      ["NEXT_PUBLIC_APP_URL", appUrl],
      ["NEXT_PUBLIC_SUPABASE_URL", supabaseUrl],
      ["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", publishableKey],
    ] as const) {
      if (!value) problems.push(`${name} is missing. Set it in Vercel, Project Settings, Environment Variables, for Production. Without it nobody can sign in.`);
    }
    if (appUrl) {
      if (!appUrl.startsWith("https://")) problems.push("NEXT_PUBLIC_APP_URL must start with https:// in production (it is used in email links, sharing cards and the sign-in return address).");
      if (/localhost|127\.0\.0\.1/.test(appUrl)) problems.push("NEXT_PUBLIC_APP_URL points at this computer (localhost). In production it must be the site's real address.");
      if (appUrl.endsWith("/")) problems.push("NEXT_PUBLIC_APP_URL must not end with a slash.");
      else if (appUrl.startsWith("https://") && withoutSlash(appUrl) !== withoutSlash(production.appUrl)) {
        problems.push("NEXT_PUBLIC_APP_URL is not the production address listed in config/environments.json. If the site moved to a new domain, change that file in the same commit; if not, fix the setting.");
      }
    }
    if (supabaseUrl) {
      if (!supabaseUrl.startsWith("https://")) problems.push("NEXT_PUBLIC_SUPABASE_URL must start with https:// in production.");
      else if (withoutSlash(supabaseUrl) !== prodSupabase) {
        problems.push("NEXT_PUBLIC_SUPABASE_URL is not the production project listed in config/environments.json. A production build must use the production database, and only it.");
      }
    }
    if (publishableKey && !publishableKey.startsWith("sb_publishable_") && !looksLikeSecretKey(publishableKey)) {
      warnings.push("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY does not start with sb_publishable_ (an older key format, or the wrong value). Check it in Supabase, Project Settings, API Keys.");
    }
    if (!blank(env.SPOTIFY_CLIENT_ID)) {
      const redirect = clean(env.SPOTIFY_REDIRECT_URI);
      if (!redirect) problems.push("SPOTIFY_CLIENT_ID is set but SPOTIFY_REDIRECT_URI is missing. Spotify sign-in cannot work without it.");
      else if (appUrl && redirect !== `${withoutSlash(appUrl)}/auth/spotify/callback`) {
        problems.push("SPOTIFY_REDIRECT_URI must be NEXT_PUBLIC_APP_URL followed by /auth/spotify/callback, and the same address must be saved in the Spotify dashboard.");
      }
    }
    if (blank(env.YOUTUBE_API_KEY)) warnings.push("YOUTUBE_API_KEY is not set: YouTube search is switched off (pasted links still work).");
    if (blank(env.SONORA_COOKIE_SECRET)) warnings.push("SONORA_COOKIE_SECRET is not set: the Spotify connection cookie is stored as readable text (inside an HttpOnly cookie). Recommended: set 32 or more random characters.");
    else if (clean(env.SONORA_COOKIE_SECRET).length < 32) problems.push("SONORA_COOKIE_SECRET is shorter than 32 characters; the app would refuse it when running. Use 64 hex characters (openssl rand -hex 32).");
    const turn = !blank(env.VOICE_TURN_URLS);
    const turnLogin = !blank(env.VOICE_TURN_SECRET) || (!blank(env.VOICE_TURN_USERNAME) && !blank(env.VOICE_TURN_CREDENTIAL));
    if (turn && !turnLogin) warnings.push("VOICE_TURN_URLS is set but no TURN login is (VOICE_TURN_SECRET, or VOICE_TURN_USERNAME with VOICE_TURN_CREDENTIAL): the relay will not be used.");
    if (!turn) warnings.push("No TURN relay is configured (VOICE_TURN_URLS): voice and screen sharing may not connect on strict networks (some offices, schools and mobile carriers).");
    if (clean(env.SONORA_ALLOW_INDEXING) === "true" && /\.vercel\.app/.test(appUrl)) {
      warnings.push("SONORA_ALLOW_INDEXING is on while the address is a vercel.app one. Search engines would index a temporary address; use the real domain first.");
    }
  }

  if (mode === "preview") {
    if (supabaseUrl && withoutSlash(supabaseUrl) === prodSupabase) {
      problems.push("This is a PREVIEW build and NEXT_PUBLIC_SUPABASE_URL is the PRODUCTION project. A preview must never use the production database: give Preview its own (test) project in Vercel, or no Supabase settings at all.");
    }
    if (clean(env.SONORA_ALLOW_INDEXING) === "true") problems.push("SONORA_ALLOW_INDEXING is on in a PREVIEW build. Preview addresses must never be indexed: remove it from the Preview environment.");
  }

  if ((mode === "development" || mode === "local") && supabaseUrl && withoutSlash(supabaseUrl) === prodSupabase) {
    warnings.push("This copy is connected to the PRODUCTION database (your friends' real accounts). Create the test project and point your .env.local at it (docs/ENVIRONMENTS.md) before running tests or trying risky things.");
  }

  return { mode, problems, warnings };
}

/** The plain-text report: the heading, each problem and warning, and what the result means. Names only, never values. */
export function formatEnvironmentReport(report: EnvironmentReport): string {
  const lines: string[] = [`[SONORA environment check] ${report.mode} build`];
  for (const problem of report.problems) lines.push(`  PROBLEM  ${problem}`);
  for (const warning of report.warnings) lines.push(`  warning  ${warning}`);
  if (report.problems.length === 0 && report.warnings.length === 0) lines.push("  all settings look right.");
  if (report.problems.length > 0) lines.push(`  ${report.problems.length} problem(s). ${report.mode === "production" || report.mode === "preview" ? "The build stops here." : "Fix them before you deploy."}`);
  return lines.join("\n");
}

/** Called by next.config.ts at the start of `next build`. Stops the build for a production or preview build with problems. */
export function assertBuildEnvironment(env: Env, production: ProductionAddresses, log: (line: string) => void = console.log): EnvironmentReport {
  const report = checkEnvironment(env, production);
  if (report.problems.length > 0 || report.warnings.length > 0 || report.mode !== "local") log(formatEnvironmentReport(report));
  if (report.problems.length > 0 && (report.mode === "production" || report.mode === "preview" || report.mode === "local")) {
    throw new Error(`SONORA environment check failed (${report.problems.length} problem${report.problems.length === 1 ? "" : "s"}); see the lines above.`);
  }
  return report;
}

/** Called by next.config.ts at the start of `next dev`: only warns. */
export function warnDevelopmentEnvironment(env: Env, production: ProductionAddresses, log: (line: string) => void = console.warn): EnvironmentReport {
  const report = checkEnvironment(env, production, "development");
  if (report.problems.length > 0 || report.warnings.length > 0) log(formatEnvironmentReport(report));
  return report;
}
