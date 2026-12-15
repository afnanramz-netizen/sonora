import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { looksLikeSecretKey as environmentCheckRule } from "../../config/environment-check";
import environments from "../../config/environments.json";
import { serverEnvSchema } from "../../src/config/env.schema";
import { BLANKED, findHost, liveEnvironment, looksLikeSecretKey, parseEnvFile, projectRef, resolveLiveTarget, scanBuildForHost } from "../../scripts/lib/live-target.mjs";

// The pretend secret keys below are built at run time, never written out whole, so a secret scanner (GitHub's push protection
// flagged the first version of this file) cannot mistake a test value for a real key.
const SECRET_KEY_PREFIX = ["sb", "secret", ""].join("_");
const root = process.cwd();
const read = (file: string) => readFileSync(join(root, file), "utf8");
const PRODUCTION = environments.production;
const productionRef = projectRef(PRODUCTION.supabaseUrl)!;

const good = { E2E_SUPABASE_URL: "https://testprojectabc.supabase.co", E2E_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_testtesttest", E2E_CONFIRM_TEST_PROJECT: "yes" };
const problemsOf = (env: Record<string, string | undefined>) => {
  const result = resolveLiveTarget(env, PRODUCTION);
  return result.ok ? [] : result.problems;
};

function fakeJwt(role: string): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "HS256" })}.${part({ role })}.sig`;
}

describe("the live-test guard: what it accepts", () => {
  it("accepts a test project address, a publishable key and the word yes", () => {
    const result = resolveLiveTarget(good, PRODUCTION);
    expect(result).toEqual({ ok: true, target: { supabaseUrl: "https://testprojectabc.supabase.co", publishableKey: "sb_publishable_testtesttest", ref: "testprojectabc" } });
  });

  it("tolerates a trailing slash, spaces, upper case in the address, and the older public (anon) key format", () => {
    expect(problemsOf({ ...good, E2E_SUPABASE_URL: "  https://TestProjectAbc.supabase.co/  " })).toEqual([]);
    expect(problemsOf({ ...good, E2E_SUPABASE_PUBLISHABLE_KEY: fakeJwt("anon") })).toEqual([]);
    expect(problemsOf({ ...good, E2E_CONFIRM_TEST_PROJECT: " YES " })).toEqual([]);
  });
});

describe("the live-test guard: what it refuses", () => {
  it("refuses the PRODUCTION project however its address is written", () => {
    const url = PRODUCTION.supabaseUrl;
    for (const variant of [url, `${url}/`, url.toUpperCase(), ` ${url} `]) {
      expect(problemsOf({ ...good, E2E_SUPABASE_URL: variant }).join(), variant).toContain("PRODUCTION project");
    }
    // A mangled spelling is refused too, just for being malformed.
    expect(problemsOf({ ...good, E2E_SUPABASE_URL: url.replace("https://", "https://  ") }).length).toBeGreaterThan(0);
  });

  it("refuses anything missing, and says which setting", () => {
    for (const name of ["E2E_SUPABASE_URL", "E2E_SUPABASE_PUBLISHABLE_KEY", "E2E_CONFIRM_TEST_PROJECT"]) {
      for (const value of [undefined, "", "   "]) {
        expect(problemsOf({ ...good, [name]: value }).join(), `${name}=${value}`).toContain(`${name} is not set`);
      }
    }
  });

  it("refuses to go on unless the person typed exactly 'yes'", () => {
    for (const value of ["y", "true", "1", "no", "yes please"]) expect(problemsOf({ ...good, E2E_CONFIRM_TEST_PROJECT: value }).join(), value).toContain('exactly "yes"');
  });

  it("refuses an address that is not a bare Supabase project address", () => {
    for (const url of ["http://testprojectabc.supabase.co", "https://example.com", "https://testprojectabc.supabase.co/rest/v1", "https://localhost:54321", "testprojectabc.supabase.co", "https://evil.example/?x=.supabase.co"]) {
      expect(problemsOf({ ...good, E2E_SUPABASE_URL: url }).length, url).toBeGreaterThan(0);
    }
  });

  it("refuses a secret (service-role) key, in either format, and a key of the wrong kind", () => {
    expect(problemsOf({ ...good, E2E_SUPABASE_PUBLISHABLE_KEY: `${SECRET_KEY_PREFIX}abcdefghijkl` }).join()).toContain("SECRET");
    expect(problemsOf({ ...good, E2E_SUPABASE_PUBLISHABLE_KEY: fakeJwt("service_role") }).join()).toContain("SECRET");
    expect(problemsOf({ ...good, E2E_SUPABASE_PUBLISHABLE_KEY: "not-a-key" }).join()).toContain("does not look like a publishable key");
  });

  it("refuses to run in a production build environment, and when any E2E secret setting is present", () => {
    expect(problemsOf({ ...good, VERCEL_ENV: "production" }).join()).toContain("never run in a production");
    expect(problemsOf({ ...good, E2E_SERVICE_ROLE_KEY: "x" }).join()).toContain("E2E_SERVICE_ROLE_KEY is set");
  });

  it("never prints a key, in any message", () => {
    const secret = `${SECRET_KEY_PREFIX}THIS_MUST_NOT_APPEAR_123456`;
    const text = problemsOf({ ...good, E2E_SUPABASE_PUBLISHABLE_KEY: secret, E2E_SUPABASE_URL: PRODUCTION.supabaseUrl }).join("\n");
    expect(text).not.toContain("THIS_MUST_NOT_APPEAR");
    expect(text).not.toContain(productionRef);
  });
});

describe("the secret-key rule is the same one the build check uses", () => {
  it("agrees on a spread of keys", () => {
    for (const key of ["sb_secret_x", "sb_publishable_x", fakeJwt("service_role"), fakeJwt("anon"), "a.b.c", "", "plain", `${fakeJwt("service_role")}x`]) {
      expect(looksLikeSecretKey(key), key).toBe(environmentCheckRule(key));
    }
  });
});

describe("the environment the tests run in", () => {
  const target = { supabaseUrl: "https://testprojectabc.supabase.co", publishableKey: "sb_publishable_testtesttest", ref: "testprojectabc" };

  it("points at the test project and the local test address, with every provider key blanked", () => {
    const env = liveEnvironment(target, 3403, { YOUTUBE_API_KEY: "real", SPOTIFY_CLIENT_ID: "real", GIPHY_API_KEY: "real", VERCEL_ENV: "production", PATH: "/bin" });
    expect(env.NEXT_PUBLIC_SUPABASE_URL).toBe(target.supabaseUrl);
    expect(env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY).toBe(target.publishableKey);
    expect(env.NEXT_PUBLIC_APP_URL).toBe("http://127.0.0.1:3403");
    for (const name of ["YOUTUBE_API_KEY", "SPOTIFY_CLIENT_ID", "GIPHY_API_KEY"]) expect(env[name]).toBe("");
    expect("VERCEL_ENV" in env).toBe(false);
    expect(env.PATH).toBe("/bin");
    expect(JSON.stringify(env)).not.toContain(productionRef);
  });

  it("blanks every server setting that could reach a real service: a setting added later must be listed or excused here", () => {
    const harmless = new Set(["CHAT_MAX_UPLOAD_MB"]);
    for (const name of Object.keys(serverEnvSchema.shape)) {
      expect(BLANKED.includes(name) || harmless.has(name), `${name} is neither blanked for the live tests nor listed as harmless`).toBe(true);
    }
  });
});

describe("the env file reader", () => {
  it("reads KEY=value lines, ignores comments and blanks, removes quotes, and never throws", () => {
    expect(parseEnvFile('# note\n\nA=1\nB = "two"\nC=\'three\'\nbroken line\n=nokey\nD=a=b\n')).toEqual({ A: "1", B: "two", C: "three", D: "a=b" });
    expect(parseEnvFile("")).toEqual({});
  });
});

describe("the runner and the Playwright config cannot be talked into using production", () => {
  const run = (env: Record<string, string>) =>
    spawnSync(process.execPath, ["scripts/e2e-live.mjs"], { cwd: root, env: { PATH: process.env.PATH ?? "", ...env } as unknown as NodeJS.ProcessEnv, encoding: "utf8", timeout: 20_000 });

  it("with nothing set it stops at once, says what is missing, and builds nothing", () => {
    const result = run({});
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("will not run");
    expect(result.stderr).toContain("E2E_SUPABASE_URL is not set");
    expect(result.stdout).not.toContain("building");
  });

  it("with the PRODUCTION project's address it stops at once and builds nothing", () => {
    const result = run({ E2E_SUPABASE_URL: PRODUCTION.supabaseUrl, E2E_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_testtesttest", E2E_CONFIRM_TEST_PROJECT: "yes" });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("PRODUCTION project");
    expect(result.stdout).not.toContain("building");
    expect(result.stderr).not.toContain(productionRef);
  });

  it("checks the target BEFORE it builds, scans the build for the production address BEFORE it runs a test, and restores the normal build", () => {
    const source = read("scripts/e2e-live.mjs");
    const order = [source.indexOf("resolveLiveTarget("), source.indexOf('"build"'), source.indexOf("const leaks = scanBuildForHost(root, projectRef(production.supabaseUrl));"), source.indexOf('"playwright"')];
    expect(order.every((index) => index >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(source).toContain("finally");
    expect(source).toContain("restoring the normal build");
  });

  it("the Playwright config runs the same guard when it loads, so it cannot be started by hand against anything else", () => {
    const config = read("playwright.live.config.ts");
    expect(config).toContain("resolveLiveTarget(process.env, production.production)");
    expect(config).toContain("throw new Error");
  });

  it("the pre-flight check repeats the guard and refuses the production project a second time", () => {
    const setup = read("tests/live/support/global-setup.ts");
    expect(setup).toContain("resolveLiveTarget(process.env, production.production)");
    expect(setup).toContain("This is the production project. Refusing.");
  });
});

describe("the files around it", () => {
  it("the real settings file is ignored by Git, and only the template is kept", () => {
    const ignored = spawnSync("git", ["check-ignore", "-q", ".env.e2e.local"], { cwd: root });
    expect(ignored.status).toBe(0);
    const template = spawnSync("git", ["check-ignore", "-q", ".env.e2e.example"], { cwd: root });
    expect(template.status).toBe(1);
  });

  it("the template holds no value", () => {
    for (const line of read(".env.e2e.example").split("\n")) {
      if (/^[A-Z0-9_]+=/.test(line)) expect(line.split("=")[1], line).toBe("");
    }
  });

  it("the live tests can only be started through the runner", () => {
    const scripts = (JSON.parse(read("package.json")) as { scripts: Record<string, string> }).scripts;
    expect(scripts["e2e:live"]).toBe("node scripts/e2e-live.mjs");
    expect(scripts["e2e"]).toBe("playwright test");
    // The ordinary browser tests never look at the live folder.
    expect(read("playwright.config.ts")).toContain('testDir: "tests/e2e"');
  });

  it("every live spec cleans up through the app and names its accounts so they are recognisable", () => {
    const accounts = read("tests/live/support/accounts.ts");
    expect(accounts).toContain("@sonora-e2e.test");
    expect(accounts).toContain("deleteAccountThroughTheApp");
    expect(read("tests/live/02-people-together.spec.ts")).toContain("removeAll");
  });
});

describe("the search of a finished build for the production address", () => {
  function fixture(files: Record<string, string>) {
    const dir = mkdtempSync(join(tmpdir(), "sonora-build-"));
    for (const [name, text] of Object.entries(files)) {
      const full = join(dir, name);
      mkdirSync(join(full, ".."), { recursive: true });
      writeFileSync(full, text);
    }
    return dir;
  }

  it("finds the production project's address in server code, in browser code and in headers, however deep", () => {
    for (const where of [".next/server/app/page.js", ".next/static/chunks/a/b/c.js", ".next/server/app/x.html", ".next/server/manifest.json"]) {
      const dir = fixture({ [where]: `connect-src https://${productionRef}.supabase.co wss://x` });
      expect(scanBuildForHost(dir, productionRef), where).toHaveLength(1);
    }
  });

  it("finds nothing in a clean build, ignores the build cache, and does not mistake the test project for production", () => {
    const clean = fixture({ ".next/server/app/page.js": "https://testprojectabc.supabase.co", ".next/static/chunks/a.js": "nothing here" });
    expect(scanBuildForHost(clean, productionRef)).toEqual([]);
    const cached = fixture({ ".next/server/cache/old.js": `https://${productionRef}.supabase.co` });
    expect(scanBuildForHost(cached, productionRef)).toEqual([]);
    expect(findHost(join(clean, "does-not-exist"), "x")).toEqual([]);
  });

  it("is used by the runner as 'const leaks', and a leak stops the run with its own exit code", () => {
    const source = read("scripts/e2e-live.mjs");
    expect(source).toMatch(/const leaks = scanBuildForHost\(root, projectRef\(production\.supabaseUrl\)\);/);
    expect(source).toMatch(/if \(leaks\.length > 0\) \{[\s\S]*exitCode = 3;/);
  });
});
