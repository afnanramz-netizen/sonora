import "server-only";

/**
 * What the dashboard shows. Every number comes from the database's own admin
 * functions (migration 24), asked as the signed-in administrator. When a number
 * cannot be had, the answer says so: nothing is ever invented, and "unknown"
 * is never shown as zero.
 */
import { logEvent } from "@/lib/observability/log";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type { Loaded } from "./overview/types";
import type { Loaded } from "./overview/types";

export async function ask<T>(name: string, args: Record<string, unknown> | undefined, shape: (value: unknown) => T | null): Promise<Loaded<T>> {
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc(name, args);
    if (error) {
      logEvent("warn", "admin_data_failed", { name, code: error.code ?? "unknown" });
      // PGRST202: the function is not in the database, so a migration has not been run.
      const reason =
        error.code === "42501"
          ? "Your role does not include this."
          : error.code === "PGRST202"
            ? "The database is missing a part this needs: the latest database migration has not been run yet."
            : "The database did not answer this. Try again in a moment.";
      return { ok: false, reason, code: error.code };
    }
    const value = shape(data);
    return value === null ? { ok: false, reason: "The database sent something unexpected." } : { ok: true, data: value };
  } catch {
    return { ok: false, reason: "The database could not be reached." };
  }
}
