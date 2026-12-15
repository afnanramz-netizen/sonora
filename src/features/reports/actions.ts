"use server";

import { requireMember } from "@/features/library/require-member";
import { reportFailure } from "@/lib/account/failures";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ok } from "@/lib/utils/result";
import { parseInput } from "@/lib/validation/parse";
import { reportMessageSchema, reportPersonSchema } from "@/lib/validation/reports";
import type { ActionResult } from "@/types/result";

/**
 * Reporting a person or a message (Phase 12B; reporting a room already existed). Each action: (1) who is asking
 * (checked here, never trusted from the browser), (2) the input checked again, (3) a database function called with the
 * person's OWN login. The functions (supabase/migrations/20261215100000_account_trust.sql) decide whether the person
 * could see what they report, and keep the reporter's name away from everyone but the owner.
 */

export async function reportPersonAction(input: unknown): Promise<ActionResult> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(reportPersonSchema, input);
  if (!parsed.ok) return parsed;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("report_user", {
    p_user: parsed.data.userId,
    p_reason: parsed.data.reason,
    p_details: parsed.data.details ?? null,
  });
  if (error) return reportFailure(error, "person");
  return ok();
}

export async function reportMessageAction(input: unknown): Promise<ActionResult> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(reportMessageSchema, input);
  if (!parsed.ok) return parsed;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("report_message", {
    p_message: parsed.data.messageId,
    p_reason: parsed.data.reason,
    p_details: parsed.data.details ?? null,
  });
  if (error) return reportFailure(error, "message");
  return ok();
}
