import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import environments from "../../config/environments.json";
import {
  assertBuildEnvironment,
  checkEnvironment,
  environmentMode,
  formatEnvironmentReport,
  warnDevelopmentEnvironment,
  type ProductionAddresses,
} from "../../config/environment-check";

// Placeholder addresses only: the test never needs the real ones, and a real-looking secret never appears here.
// The pretend secret keys below are built at run time, never written out whole, so a secret scanner (GitHub's push protection
// flagged the first version of this file) cannot mistake a test value for a real key.
const SECRET_KEY_PREFIX = ["sb", "secret", ""].join("_");
const PROD: ProductionAddresses = { appUrl: "https://sonora.example", supabaseUrl: "https://prodproject.supabase.co" };
const TEST_DB = "https://testproject.supabase.co";
const KEY = "sb_publishable_testtesttesttest";

const goodProduction = {
  VERCEL_ENV: "production",
  NEXT_PUBLIC_APP_URL: PROD.appUrl,
  NEXT_PUBLIC_SUPABASE_URL: PROD.supabaseUrl,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: KEY,
  YOUTUBE_API_KEY: "x",
  SONORA_COOKIE_SECRET: "a".repeat(64),
  VOICE_TURN_URLS: "turn:turn.example:3478",
  VOICE_TURN_SECRET: "s",
};

const problemsOf = (env: Record<string, string | undefined>) => checkEnvironment(env, PROD).problems;
const warningsOf = (env: Record<string, string | undefined>) => checkEnvironment(env, PROD).warnings;

function fakeJwt(role: string): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "HS256" })}.${part({ role })}.signature`;
}

describe("environmentMode", () => {
  it.each([
    ["production", "production"],
    ["preview", "preview"],
    ["development", "development"],
    [undefined, "local"],
    ["", "local"],
    ["something-else", "local"],
  ])("VERCEL_ENV %s is %s", (value, expected) => {
    expect(environmentMode({ VERCEL_ENV: value })).toBe(expected);
  });
});

describe("a production build", () => {
  it("passes with every setting right and says so", () => {
    const report = checkEnvironment(goodProduction, PROD);
    expect(report.mode).toBe("production");
    expect(report.problems).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(formatEnvironmentReport(report)).toContain("all settings look right");
  });

  it.each(["NEXT_PUBLIC_APP_URL", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"])("stops when %s is missing or blank", (name) => {
    for (const value of [undefined, "", "   "]) {
      const problems = problemsOf({ ...goodProduction, [name]: value });
      expect(problems.some((problem) => problem.startsWith(`${name} is missing`))).toBe(true);
    }
  });

  it("stops when the site address is not https, points at this computer, ends with a slash or is not the production address", () => {
    expect(problemsOf({ ...goodProduction, NEXT_PUBLIC_APP_URL: "http://sonora.example" }).join()).toContain("must start with https://");
    expect(problemsOf({ ...goodProduction, NEXT_PUBLIC_APP_URL: "https://localhost:3000" }).join()).toContain("localhost");
    expect(problemsOf({ ...goodProduction, NEXT_PUBLIC_APP_URL: "https://sonora.example/" }).join()).toContain("must not end with a slash");
    expect(problemsOf({ ...goodProduction, NEXT_PUBLIC_APP_URL: "https://other.example" }).join()).toContain("config/environments.json");
  });

  it("stops when it would use any database but the production one", () => {
    const problems = problemsOf({ ...goodProduction, NEXT_PUBLIC_SUPABASE_URL: TEST_DB });
    expect(problems.join()).toContain("not the production project");
    // A trailing slash on the right project is not a different project.
    expect(problemsOf({ ...goodProduction, NEXT_PUBLIC_SUPABASE_URL: `${PROD.supabaseUrl}/` })).toEqual([]);
    expect(problemsOf({ ...goodProduction, NEXT_PUBLIC_SUPABASE_URL: "http://prodproject.supabase.co" }).join()).toContain("https://");
  });

  it("stops when the 'publishable' key is really a secret key, however it is written", () => {
    expect(problemsOf({ ...goodProduction, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: `${SECRET_KEY_PREFIX}abcdefghijkl` }).join()).toContain("SECRET");
    expect(problemsOf({ ...goodProduction, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: fakeJwt("service_role") }).join()).toContain("SECRET");
    // The older public (anon) key format is not a secret.
    expect(problemsOf({ ...goodProduction, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: fakeJwt("anon") })).toEqual([]);
  });

  it("stops when a Supabase secret key exists on the host at all", () => {
    for (const name of ["SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SERVICE_ROLE_KEY"]) {
      expect(problemsOf({ ...goodProduction, [name]: "anything" }).join()).toContain(`${name} is set`);
    }
  });

  it("stops when a secret would be sent to every browser because of its name", () => {
    for (const name of ["NEXT_PUBLIC_COOKIE_SECRET", "NEXT_PUBLIC_GIPHY_TOKEN", "NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY", "NEXT_PUBLIC_ADMIN_PASSWORD"]) {
      expect(problemsOf({ ...goodProduction, [name]: "x" }).join()).toContain(name);
    }
    // ...but Vercel's own public system values are fine, and an empty one is nothing.
    expect(problemsOf({ ...goodProduction, NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA: "abc", NEXT_PUBLIC_VERCEL_URL: "x.vercel.app" })).toEqual([]);
    expect(problemsOf({ ...goodProduction, NEXT_PUBLIC_COOKIE_SECRET: "" })).toEqual([]);
  });

  it("checks the Spotify setup as a pair with the right return address", () => {
    const spotify = { ...goodProduction, SPOTIFY_CLIENT_ID: "client" };
    expect(problemsOf(spotify).join()).toContain("SPOTIFY_REDIRECT_URI is missing");
    expect(problemsOf({ ...spotify, SPOTIFY_REDIRECT_URI: "https://sonora.example/wrong" }).join()).toContain("/auth/spotify/callback");
    expect(problemsOf({ ...spotify, SPOTIFY_REDIRECT_URI: "https://sonora.example/auth/spotify/callback" })).toEqual([]);
    // No client id means Spotify is simply off.
    expect(problemsOf(goodProduction)).toEqual([]);
  });

  it("rejects a cookie secret that the running app would refuse, and only warns when there is none", () => {
    expect(problemsOf({ ...goodProduction, SONORA_COOKIE_SECRET: "short" }).join()).toContain("shorter than 32");
    expect(warningsOf({ ...goodProduction, SONORA_COOKIE_SECRET: undefined }).join()).toContain("SONORA_COOKIE_SECRET");
    expect(problemsOf({ ...goodProduction, SONORA_COOKIE_SECRET: undefined })).toEqual([]);
  });

  it("only warns about optional things: no YouTube key, no TURN relay, half a TURN login, indexing on a vercel.app address", () => {
    const base = { ...goodProduction, YOUTUBE_API_KEY: undefined, VOICE_TURN_URLS: undefined, VOICE_TURN_SECRET: undefined };
    const report = checkEnvironment(base, PROD);
    expect(report.problems).toEqual([]);
    expect(report.warnings.join()).toContain("YOUTUBE_API_KEY");
    expect(report.warnings.join()).toContain("No TURN relay");
    expect(warningsOf({ ...goodProduction, VOICE_TURN_SECRET: undefined }).join()).toContain("no TURN login");
    expect(warningsOf({ ...goodProduction, NEXT_PUBLIC_APP_URL: "https://sonora-x.vercel.app", SONORA_ALLOW_INDEXING: "true" }).join()).toContain("vercel.app");
  });

  it("never prints a value, only names", () => {
    const secret = `${SECRET_KEY_PREFIX}THIS_MUST_NOT_APPEAR_1234567890`;
    const report = checkEnvironment({ ...goodProduction, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: secret, SUPABASE_SECRET_KEY: secret, NEXT_PUBLIC_COOKIE_SECRET: secret, NEXT_PUBLIC_APP_URL: "https://wrong-address.example" }, PROD);
    expect(formatEnvironmentReport(report)).not.toContain("THIS_MUST_NOT_APPEAR");
    expect(formatEnvironmentReport(report)).not.toContain("wrong-address.example");
  });
});

describe("a preview build", () => {
  const preview = { VERCEL_ENV: "preview", NEXT_PUBLIC_APP_URL: "https://sonora-git-x.vercel.app", NEXT_PUBLIC_SUPABASE_URL: TEST_DB, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: KEY };

  it("passes with a test database, and with no database settings at all", () => {
    expect(problemsOf(preview)).toEqual([]);
    expect(problemsOf({ VERCEL_ENV: "preview" })).toEqual([]);
  });

  it("stops when it would use the PRODUCTION database", () => {
    expect(problemsOf({ ...preview, NEXT_PUBLIC_SUPABASE_URL: PROD.supabaseUrl }).join()).toContain("PREVIEW build");
    expect(problemsOf({ ...preview, NEXT_PUBLIC_SUPABASE_URL: `${PROD.supabaseUrl}/` }).join()).toContain("PREVIEW build");
  });

  it("stops when search engines would be let in", () => {
    expect(problemsOf({ ...preview, SONORA_ALLOW_INDEXING: "true" }).join()).toContain("SONORA_ALLOW_INDEXING");
  });
});

describe("local and development builds", () => {
  it("only warn about the production database, never stop for it", () => {
    for (const VERCEL_ENV of [undefined, "development"]) {
      const report = checkEnvironment({ VERCEL_ENV, NEXT_PUBLIC_SUPABASE_URL: PROD.supabaseUrl, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: KEY }, PROD);
      expect(report.problems).toEqual([]);
      expect(report.warnings.join()).toContain("PRODUCTION database");
    }
  });

  it("run with nothing set (a fresh checkout or GitHub's checks)", () => {
    const report = checkEnvironment({}, PROD);
    expect(report).toEqual({ mode: "local", problems: [], warnings: [] });
  });
});

describe("assertBuildEnvironment and warnDevelopmentEnvironment", () => {
  it("throws, after printing the reasons, for a bad production build", () => {
    const log = vi.fn();
    expect(() => assertBuildEnvironment({ VERCEL_ENV: "production" }, PROD, log)).toThrow(/environment check failed \(3 problems\)/);
    const printed = log.mock.calls.map((call) => String(call[0])).join("\n");
    expect(printed).toContain("production build");
    expect(printed).toContain("NEXT_PUBLIC_SUPABASE_URL is missing");
    expect(printed).toContain("The build stops here.");
  });

  it("throws for a bad preview build and for a browser-visible secret on a laptop", () => {
    expect(() => assertBuildEnvironment({ VERCEL_ENV: "preview", NEXT_PUBLIC_SUPABASE_URL: PROD.supabaseUrl }, PROD, vi.fn())).toThrow();
    expect(() => assertBuildEnvironment({ NEXT_PUBLIC_API_SECRET: "x" }, PROD, vi.fn())).toThrow();
  });

  it("returns the report for a good build and prints nothing for a quiet local build", () => {
    const log = vi.fn();
    expect(assertBuildEnvironment(goodProduction, PROD, log).problems).toEqual([]);
    expect(log).toHaveBeenCalledTimes(1); // the "all settings look right" line for a production build
    const quiet = vi.fn();
    assertBuildEnvironment({}, PROD, quiet);
    expect(quiet).not.toHaveBeenCalled();
  });

  it("only warns in development, even for a problem", () => {
    const log = vi.fn();
    const report = warnDevelopmentEnvironment({ NEXT_PUBLIC_COOKIE_SECRET: "x" }, PROD, log);
    expect(report.problems).toHaveLength(1);
    expect(log).toHaveBeenCalledTimes(1);
    expect(() => warnDevelopmentEnvironment({}, PROD, log)).not.toThrow();
  });
});

describe("config/environments.json", () => {
  it("holds two public https addresses in the right shape, and no secret", () => {
    const { production } = environments;
    expect(production.appUrl).toMatch(/^https:\/\/[^/\s]+$/);
    expect(production.supabaseUrl).toMatch(/^https:\/\/[a-z0-9]+\.supabase\.co$/);
    const raw = readFileSync(join(process.cwd(), "config/environments.json"), "utf8");
    expect(raw).not.toMatch(/sb_secret|service_role|eyJ/);
  });

  it("the check is build tooling only: nothing in the app imports it, so it never reaches a visitor's browser", () => {
    
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const full = join(dir, name);
        return statSync(full).isDirectory() ? walk(full) : /\.tsx?$/.test(name) ? [full] : [];
      });
    for (const file of walk(join(process.cwd(), "src"))) {
      expect(readFileSync(file, "utf8"), file).not.toMatch(/environment-check|environments\.json/);
    }
  });

  it("is what next.config.ts hands the check, so a build cannot skip it", () => {
    const config = readFileSync(join(process.cwd(), "next.config.ts"), "utf8");
    expect(config).toContain('import environments from "./config/environments.json"');
    expect(config).toContain("assertBuildEnvironment(process.env, environments.production)");
    expect(config).toContain("PHASE_PRODUCTION_BUILD");
  });
});
