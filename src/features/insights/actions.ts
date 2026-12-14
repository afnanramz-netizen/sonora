"use server";

import { requireMember } from "@/features/library/require-member";
import { timeZoneSchema } from "@/lib/insights/schemas";
import { socialFailure } from "@/lib/social/failures";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, ok } from "@/lib/utils/result";
import { parseInput } from "@/lib/validation/parse";
import type { ActionResult } from "@/types/result";

/**
 * Settings of the listening record. Each action: (1) who is asking (checked here),
 * (2) the input checked again, (3) a database function called with the person's
 * OWN login. Listening itself is never recorded here: only the heartbeat function
 * can do that, and it takes no minutes or totals from anyone.
 */

export async function setTimeZoneAction(input: unknown): Promise<ActionResult<{ zone: string }>> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(timeZoneSchema, input);
  if (!parsed.ok) return parsed;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("set_my_time_zone", { p_zone: parsed.data.zone });
  if (error) {
    if ((error.message ?? "").includes("invalid_time_zone")) return fail("validation_failed", "That time zone is not one SONORA knows.");
    return socialFailure(error, "Your time zone could not be saved. Try again in a moment.");
  }
  return ok({ zone: typeof data === "string" ? data : parsed.data.zone });
}

/** Erases the person's own listening record. Nobody else's is touched, and it cannot be undone. */
export async function clearListeningHistoryAction(): Promise<ActionResult> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("clear_my_listening_history");
  if (error) return socialFailure(error, "Your listening history could not be cleared. Try again in a moment.");
  return ok();
}
