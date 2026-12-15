/**
 * "Is SONORA actually ready to serve people?", as opposed to "is the process running?" (that is
 * /api/health). It makes two tiny requests to Supabase, with the public key only:
 *
 *   database  asks the data service for one row of a table that browsers are not allowed to read.
 *             The expected answer is "permission denied" (code 42501): that answer comes from the
 *             database itself, so it proves the data service reached the database and the tables
 *             exist, while no data is read or exposed. Anything else (a server error, a timeout, a
 *             missing table) is "not ready".
 *   auth      asks the sign-in service whether it is healthy.
 *
 * Live updates (Realtime) are NOT checked here: they need a socket. At most one real check runs
 * every 10 seconds per server, however often this is asked, so it cannot be used to hammer Supabase.
 */
export type ReadinessCheckName = "database" | "auth";

export interface ReadinessResult {
  readonly ready: boolean;
  readonly failed: readonly ReadinessCheckName[];
}

export interface ReadinessDeps {
  readonly supabaseUrl: string;
  readonly publishableKey: string;
  readonly fetch: typeof fetch;
  readonly now: () => number;
  readonly timeoutMs?: number;
  readonly cacheMs?: number;
}

async function withTimeout(deps: ReadinessDeps, path: string): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? 5_000);
  try {
    return await deps.fetch(`${deps.supabaseUrl}${path}`, {
      headers: { apikey: deps.publishableKey, Accept: "application/json" },
      cache: "no-store",
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function databaseReady(deps: ReadinessDeps): Promise<boolean> {
  try {
    const response = await withTimeout(deps, "/rest/v1/profiles?select=id&limit=1");
    if (response.status === 200) return true;
    if (response.status === 401 || response.status === 403) {
      const body = (await response.json().catch(() => null)) as { code?: unknown } | null;
      return body?.code === "42501";
    }
    return false;
  } catch {
    return false;
  }
}

async function authReady(deps: ReadinessDeps): Promise<boolean> {
  try {
    const response = await withTimeout(deps, "/auth/v1/health");
    return response.status === 200;
  } catch {
    return false;
  }
}

export async function checkReadiness(deps: ReadinessDeps): Promise<ReadinessResult> {
  const [database, auth] = await Promise.all([databaseReady(deps), authReady(deps)]);
  const failed: ReadinessCheckName[] = [];
  if (!database) failed.push("database");
  if (!auth) failed.push("auth");
  return { ready: failed.length === 0, failed };
}

/** The same check, remembered for `cacheMs` and shared by callers that arrive while it runs. */
export function createReadinessCache(deps: ReadinessDeps) {
  let last: { at: number; result: ReadinessResult } | null = null;
  let running: Promise<ReadinessResult> | null = null;
  const cacheMs = deps.cacheMs ?? 10_000;

  return async function ready(): Promise<ReadinessResult> {
    if (last && deps.now() - last.at < cacheMs) return last.result;
    running ??= checkReadiness(deps)
      .then((result) => {
        last = { at: deps.now(), result };
        return result;
      })
      .finally(() => {
        running = null;
      });
    return running;
  };
}
