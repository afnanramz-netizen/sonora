import production from "../../../config/environments.json";
import { projectRef, resolveLiveTarget } from "../../../scripts/lib/live-target.mjs";

/**
 * Before the first live test: look at the TEST project (read-only, public questions only) and stop with a plain
 * message if it is not ready. Nothing is created here.
 *
 *   1. the guard again (this file can be reached without the runner);
 *   2. sign-ups return a session straight away (email confirmation is OFF), otherwise every test would wait for an email;
 *   3. the tables exist (the migrations were run);
 *   4. migration 21 (account trust) is there: its functions answer "permission denied" to a stranger, not "not found";
 *   5. the app being tested says it is ready.
 */
async function ask(url: string, key: string, path: string, init: RequestInit = {}) {
  let response: Response;
  try {
    response = await fetch(`${url}${path}`, { ...init, headers: { apikey: key, "content-type": "application/json", ...(init.headers ?? {}) } });
  } catch {
    return { status: 0, body: null as unknown };
  }
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: response.status, body };
}

const code = (body: unknown) => (body && typeof body === "object" && "code" in body ? String((body as { code: unknown }).code) : "");

export default async function globalSetup() {
  const resolved = resolveLiveTarget(process.env, production.production);
  if (!resolved.ok) throw new Error(`The live tests will not run:\n  - ${resolved.problems.join("\n  - ")}`);
  const { supabaseUrl, publishableKey, ref } = resolved.target;
  if (ref === projectRef(production.production.supabaseUrl)) throw new Error("This is the production project. Refusing.");

  const problems: string[] = [];

  const settings = await ask(supabaseUrl, publishableKey, "/auth/v1/settings");
  if (settings.status !== 200) {
    problems.push(`The test project did not give its settings (answer: ${settings.status === 0 ? "none" : settings.status}). Is E2E_SUPABASE_URL right, is the project awake (a Free project pauses after a week of no use), and is this the project you made?`);
  } else {
    const s = settings.body as { mailer_autoconfirm?: boolean; disable_signup?: boolean };
    if (s.disable_signup) problems.push("Sign-ups are switched off on the test project (Authentication, Providers, Email, allow new users to sign up).");
    if (!s.mailer_autoconfirm) problems.push('"Confirm email" is ON in the test project. Turn it off (Authentication, Providers, Email) so test accounts do not need an inbox.');
  }

  const table = await ask(supabaseUrl, publishableKey, "/rest/v1/profiles?select=id&limit=1");
  if (table.status === 404 || code(table.body) === "PGRST205") problems.push("The tables are missing: run the 21 migrations on the test project, in file-name order (docs/TEST_PROJECT.md).");

  for (const name of ["export_my_data", "delete_my_account", "report_user"]) {
    const rpc = await ask(supabaseUrl, publishableKey, `/rest/v1/rpc/${name}`, { method: "POST", body: name === "delete_my_account" ? '{"p_username":"x"}' : name === "report_user" ? '{"p_user":"00000000-0000-0000-0000-000000000000","p_reason":"spam"}' : "{}" });
    if (code(rpc.body) === "PGRST202" || rpc.status === 404) {
      problems.push(`Migration 21 is not on the test project (${name} was not found). Run supabase/migrations/20261215100000_account_trust.sql there.`);
      break;
    }
  }

  const base = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3403";
  try {
    const ready = await fetch(`${base}/api/health/ready`);
    const body = (await ready.json()) as { status?: string };
    if (body.status !== "ready") problems.push("The app under test says it is not ready: it cannot reach the test project.");
  } catch {
    problems.push("The app under test did not answer.");
  }

  if (problems.length > 0) throw new Error(`The test project is not ready:\n  - ${problems.join("\n  - ")}\nSee docs/TEST_PROJECT.md. No test was run and nothing was created.`);
}
